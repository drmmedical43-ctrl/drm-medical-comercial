-- =====================================================================
-- DRM Medical v12 · Script 16 · Fase 6: renta de equipo y checklists diarias
--   Renta: alta con folio REN- (la base rechaza traslapes), salida y regreso con foto obligatoria
--   y revisión componente por componente; regreso incompleto → equipo en revisión, aviso a
--   gerente_comercial y director (banner) y bitácora; cada renta genera su cargo y, si es a
--   crédito, su cuenta en Cobranza.
--   Checklists: la del día se genera sola (pg_cron, 6:00 de Mazatlán) y al abrir la app;
--   cada puesto marca hecho / no hecho con hora y quién; dirección ve los pendientes al cierre.
-- PENDIENTES (no se inventan): tarifa de renta (el importe se captura en cada renta), si la renta
--   lleva IVA, y los puntos de cada checklist (los captura dirección en la app).
-- Correr después del 15. Se puede volver a correr completo sin error.
-- =====================================================================

-- ---------------------------------------------------------------------
-- 1) Ajustes de tablas
-- ---------------------------------------------------------------------
alter table public.rentas
  add column if not exists notas            text,
  add column if not exists cancelada_motivo text;

alter table public.bitacora drop constraint if exists bitacora_accion_check;
alter table public.bitacora add constraint bitacora_accion_check check (accion in (
  'decision_credito', 'autorizacion_especial', 'reutilizar', 'restructura', 'cambio_precio',
  'alta_usuario', 'baja_usuario', 'cambio_usuario', 'regreso_incompleto_renta',
  'cubrir_monto_menor', 'saldo_a_favor', 'uso_saldo_favor', 'equipo_liberado', 'renta_cancelada'));

-- Los movimientos de renta y su revisión solo se escriben con las funciones de abajo.
revoke insert on public.renta_movimientos, public.renta_revision from authenticated;
revoke insert on public.rentas from authenticated;
-- Equipos y componentes: los da de alta dirección (RLS del script 07); el estado lo mueve la base.
revoke update on public.equipos from authenticated;
grant update (nombre, numero_serie, descripcion) on public.equipos to authenticated;

-- ---------------------------------------------------------------------
-- 2) Alta de renta (vendedor para sus clientes, o dirección).
--    El importe es el cargo de la renta y se captura en cada una (tarifa PENDIENTE de definir).
--    A crédito: RFC y papelería completa; plazo con R4 sobre importe − anticipo, mínimo C.
-- ---------------------------------------------------------------------
create or replace function public.crear_renta(p_equipo bigint, p_cliente bigint, p_inicio date, p_fin date,
                                              p_importe numeric, p_con_credito boolean, p_anticipo numeric, p_notas text)
returns public.rentas language plpgsql security definer set search_path = '' as $$
declare v public.rentas; v_pap record;
begin
  if not public.tiene_rol('vendedor', 'director', 'gerente_comercial') then raise exception 'Tu puesto no registra rentas.'; end if;
  if not exists (select 1 from public.clientes c where c.id = p_cliente and (c.vendedor_id = auth.uid() or public.es_direccion())) then
    raise exception 'Sin acceso a este cliente.';
  end if;
  if coalesce(p_importe, 0) <= 0 then raise exception 'Captura el importe de la renta.'; end if;
  if coalesce(p_anticipo, 0) < 0 or coalesce(p_anticipo, 0) >= p_importe then raise exception 'El anticipo debe ser menor al importe.'; end if;
  if coalesce(p_anticipo, 0) > 0 and not coalesce(p_con_credito, false) then raise exception 'El anticipo solo aplica a una renta a crédito.'; end if;
  if coalesce(p_con_credito, false) then
    select * into v_pap from public.papeleria_estado(p_cliente);
    if not v_pap.completa then raise exception 'Renta a crédito: papelería incompleta (falta %).', array_to_string(v_pap.faltantes, ', '); end if;
  end if;
  begin
    insert into public.rentas (equipo_id, cliente_id, vendedor_id, fecha_inicio, fecha_fin, importe, con_credito, anticipo, notas)
    values (p_equipo, p_cliente, auth.uid(), p_inicio, p_fin, round(p_importe, 2), coalesce(p_con_credito, false), round(coalesce(p_anticipo, 0), 2), p_notas)
    returning * into v;
  exception when exclusion_violation then
    raise exception 'El equipo ya está rentado en esas fechas: elige otras.';
  end;
  return v;
end $$;

create or replace function public.cancelar_renta(p_renta bigint, p_motivo text)
returns public.rentas language plpgsql security definer set search_path = '' as $$
declare v public.rentas;
begin
  select * into v from public.rentas where id = p_renta for update;
  if not found then raise exception 'Renta no encontrada.'; end if;
  if not (public.es_direccion() or v.vendedor_id = auth.uid()) then raise exception 'Solo dirección o quien la registró la cancela.'; end if;
  if v.estado <> 'reservada' then raise exception 'Solo se cancela una renta reservada (está %).', v.estado; end if;
  if coalesce(trim(p_motivo), '') = '' then raise exception 'El motivo es obligatorio.'; end if;
  update public.rentas set estado = 'cancelada', cancelada_motivo = p_motivo where id = p_renta returning * into v;
  perform public._bitacora('renta_cancelada', 'rentas', v.id::text, p_motivo, jsonb_build_object('folio', v.folio));
  return v;
end $$;

-- ---------------------------------------------------------------------
-- 3) Salida y regreso con foto obligatoria y revisión de TODOS los componentes activos.
--    p_revision: [{componente_id, cantidad_presente, notas?}]
--    Foto en el bucket privado 'evidencias', carpeta rentas/<id>/salida|regreso/.
-- ---------------------------------------------------------------------
create or replace function public._movimiento_renta(p_renta bigint, p_tipo text, p_foto text, p_revision jsonb, p_notas text)
returns public.renta_movimientos language plpgsql security definer set search_path = '' as $$
declare v public.rentas; m public.renta_movimientos; c public.equipo_componentes; x jsonb; v_pres int; v_completo boolean := true;
begin
  if not public.tiene_rol('almacen', 'entrega', 'director') then raise exception 'Salida y regreso los registra almacén, entrega o director.'; end if;
  select * into v from public.rentas where id = p_renta for update;
  if not found then raise exception 'Renta no encontrada.'; end if;
  if p_tipo = 'salida' and v.estado <> 'reservada' then raise exception 'La salida es de una renta reservada (está %).', v.estado; end if;
  if p_tipo = 'regreso' and v.estado <> 'en_curso' then raise exception 'El regreso es de una renta en curso (está %).', v.estado; end if;
  if coalesce(trim(p_foto), '') = '' then raise exception 'La foto es obligatoria.'; end if;
  if p_foto not like 'rentas/' || p_renta || '/' || p_tipo || '/%'
     or not exists (select 1 from storage.objects o where o.bucket_id = 'evidencias' and o.name = p_foto) then
    raise exception 'La foto no se subió: tómala de nuevo.';
  end if;
  insert into public.renta_movimientos (renta_id, tipo, foto_path, notas) values (p_renta, p_tipo, p_foto, p_notas) returning * into m;
  for c in select * from public.equipo_componentes where equipo_id = v.equipo_id and activo order by id loop
    select r into x from jsonb_array_elements(coalesce(p_revision, '[]'::jsonb)) r where (r ->> 'componente_id')::bigint = c.id;
    if x is null then raise exception 'Falta revisar el componente «%».', c.nombre; end if;
    v_pres := (x ->> 'cantidad_presente')::int;
    if v_pres is null or v_pres < 0 or v_pres > c.cantidad then raise exception 'Cantidad inválida en «%» (0 a %).', c.nombre, c.cantidad; end if;
    insert into public.renta_revision (movimiento_id, componente_id, cantidad_esperada, cantidad_presente, notas)
    values (m.id, c.id, c.cantidad, v_pres, nullif(trim(x ->> 'notas'), ''));
    if v_pres < c.cantidad then v_completo := false; end if;
  end loop;
  update public.renta_movimientos set completo = v_completo where id = m.id returning * into m;
  return m;
end $$;

create or replace function public.registrar_salida_renta(p_renta bigint, p_foto text, p_revision jsonb, p_notas text default null)
returns public.renta_movimientos language plpgsql security definer set search_path = '' as $$
declare m public.renta_movimientos; v public.rentas; v_nivel text;
begin
  m := public._movimiento_renta(p_renta, 'salida', p_foto, p_revision, p_notas);
  if not m.completo then raise exception 'El equipo no sale incompleto: revisa los componentes.'; end if;
  update public.rentas set estado = 'en_curso' where id = p_renta returning * into v;
  -- El cargo de la renta: a crédito nace su cuenta en Cobranza (plazo desde la salida)
  if v.con_credito then
    v_nivel := public.nivel_credito(v.importe - v.anticipo);
    if v_nivel = 'contado' then v_nivel := 'C'; end if;
    insert into public.cobranza_cuentas (origen, renta_id, cliente_id, total, anticipo, plazo_dias, fecha_inicio)
    values ('renta', v.id, v.cliente_id, v.importe, v.anticipo, public.plazo_nivel(v_nivel), public.hoy_mx())
    on conflict (renta_id) do nothing;
  end if;
  return m;
end $$;

create or replace function public.registrar_regreso_renta(p_renta bigint, p_foto text, p_revision jsonb, p_notas text default null)
returns public.renta_movimientos language plpgsql security definer set search_path = '' as $$
declare m public.renta_movimientos; v public.rentas; e public.equipos; v_falt text; r public.rol_usuario;
begin
  m := public._movimiento_renta(p_renta, 'regreso', p_foto, p_revision, p_notas);
  update public.rentas set estado = 'regresada' where id = p_renta returning * into v;
  if not m.completo then
    update public.equipos set estado = 'en_revision' where id = v.equipo_id returning * into e;
    select string_agg(c.nombre || ' (' || rv.cantidad_presente || ' de ' || rv.cantidad_esperada || ')', ', ') into v_falt
      from public.renta_revision rv join public.equipo_componentes c on c.id = rv.componente_id
     where rv.movimiento_id = m.id and rv.cantidad_presente < rv.cantidad_esperada;
    foreach r in array array['gerente_comercial', 'director']::public.rol_usuario[] loop
      insert into public.avisos (para_rol, tipo, titulo, mensaje, entidad, entidad_id)
      values (r, 'regreso_incompleto_renta', e.nombre || ' regresó incompleta · ' || v.folio,
              'Falta: ' || v_falt || '. El equipo quedó en revisión.', 'rentas', v.id::text);
    end loop;
    perform public._bitacora('regreso_incompleto_renta', 'rentas', v.id::text, coalesce(p_notas, 'Regreso incompleto'),
      jsonb_build_object('folio', v.folio, 'equipo', e.nombre, 'faltantes', v_falt));
  end if;
  return m;
end $$;

-- Tras revisar o reponer lo faltante, dirección regresa el equipo a «disponible».
create or replace function public.liberar_equipo(p_equipo bigint, p_motivo text)
returns public.equipos language plpgsql security definer set search_path = '' as $$
declare e public.equipos;
begin
  if not public.es_direccion() then raise exception 'Solo dirección libera un equipo en revisión.'; end if;
  if coalesce(trim(p_motivo), '') = '' then raise exception 'El motivo es obligatorio.'; end if;
  update public.equipos set estado = 'disponible' where id = p_equipo and estado = 'en_revision' returning * into e;
  if not found then raise exception 'El equipo no está en revisión.'; end if;
  update public.avisos set atendido_por = auth.uid(), atendido_en = now()
   where entidad = 'rentas' and tipo = 'regreso_incompleto_renta' and atendido_en is null
     and entidad_id in (select id::text from public.rentas where equipo_id = p_equipo);
  perform public._bitacora('equipo_liberado', 'equipos', e.id::text, p_motivo, jsonb_build_object('equipo', e.nombre));
  return e;
end $$;

-- Fechas ocupadas de un equipo (sin datos del cliente): la usa el vendedor para elegir fechas libres
create or replace function public.ocupacion_equipo(p_equipo bigint)
returns table (fecha_inicio date, fecha_fin date, estado text) language sql stable security definer set search_path = '' as $$
  select r.fecha_inicio, r.fecha_fin, r.estado from public.rentas r
   where r.equipo_id = p_equipo and r.estado <> 'cancelada' and r.fecha_fin >= public.hoy_mx() - 30
     and public.mi_rol() is not null order by r.fecha_inicio $$;

-- Calendario: rentas vigentes de un equipo (para pintar las fechas ocupadas)
create or replace view public.v_calendario_rentas with (security_invoker = true) as
select r.id, r.folio, r.equipo_id, e.nombre as equipo, r.cliente_id, c.nombre as cliente, r.vendedor_id,
       r.fecha_inicio, r.fecha_fin, r.estado, r.importe, r.con_credito, r.anticipo
  from public.rentas r join public.equipos e on e.id = r.equipo_id join public.clientes c on c.id = r.cliente_id
 where r.estado <> 'cancelada';

-- ---------------------------------------------------------------------
-- 4) Checklists: «mi checklist de hoy» (la genera si falta) y pendientes al cierre
-- ---------------------------------------------------------------------
create or replace function public.mi_checklist_hoy()
returns table (marca_id bigint, texto text, orden integer, hecho boolean, marcado_por text, marcado_en timestamptz)
language plpgsql security definer set search_path = '' as $$
begin
  if public.mi_rol() is null then raise exception 'Usuario sin puesto activo.'; end if;
  perform public.generar_checklists(public.hoy_mx());
  return query
    select m.id, m.texto, m.orden, m.hecho, (select coalesce(nullif(p.nombre, ''), p.usuario) from public.perfiles p where p.id = m.marcado_por), m.marcado_en
      from public.checklist_marcas m join public.checklist_dia d on d.id = m.checklist_id
     where d.fecha = public.hoy_mx() and d.rol = public.mi_rol()
     order by m.orden, m.id;
end $$;

-- Genera la del día para cada puesto y agrega los puntos nuevos que dirección haya capturado hoy
create or replace function public.generar_checklists(p_fecha date default public.hoy_mx())
returns integer language plpgsql security definer set search_path = '' as $$
declare r public.rol_usuario; v_id bigint; n integer := 0;
begin
  foreach r in array array['almacen', 'entrega', 'cobranza', 'vendedor', 'gerente_comercial', 'director']::public.rol_usuario[] loop
    insert into public.checklist_dia (fecha, rol) values (p_fecha, r) on conflict (fecha, rol) do nothing returning id into v_id;
    if v_id is not null then n := n + 1; else select id into v_id from public.checklist_dia where fecha = p_fecha and rol = r; end if;
    insert into public.checklist_marcas (checklist_id, punto_id, texto, orden)
      select v_id, p.id, p.texto, p.orden from public.checklist_puntos p
       where p.rol = r and p.activo and not exists (select 1 from public.checklist_marcas m where m.checklist_id = v_id and m.punto_id = p.id);
  end loop;
  return n;
end $$;

-- Marcar hecho / no hecho (solo la del día y de mi puesto; quién y cuándo los pone el trigger)
create or replace function public.marcar_checklist(p_marca bigint, p_hecho boolean)
returns void language plpgsql security definer set search_path = '' as $$
begin
  update public.checklist_marcas m set hecho = p_hecho
   where m.id = p_marca and exists (select 1 from public.checklist_dia d where d.id = m.checklist_id
                                     and d.rol = public.mi_rol() and d.fecha = public.hoy_mx());
  if not found then raise exception 'Solo marcas la checklist de hoy de tu puesto.'; end if;
end $$;

-- Pendientes del día por puesto (sin marcar o marcados «no hecho»): director y gerente_comercial
create or replace function public.checklists_pendientes(p_fecha date default null)
returns table (rol public.rol_usuario, total integer, hechos integer, no_hechos integer, sin_marcar integer, pendientes jsonb)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.es_direccion() then raise exception 'Solo director y gerente_comercial ven los pendientes de todos.'; end if;
  return query
    select d.rol, count(m.id)::int, (count(*) filter (where m.hecho))::int, (count(*) filter (where m.hecho = false))::int,
           (count(*) filter (where m.id is not null and m.hecho is null))::int,
           coalesce(jsonb_agg(jsonb_build_object('texto', m.texto, 'estado', case when m.hecho = false then 'no_hecho' else 'sin_marcar' end) order by m.orden)
                    filter (where m.id is not null and m.hecho is not true), '[]'::jsonb)
      from public.checklist_dia d left join public.checklist_marcas m on m.checklist_id = d.id
     where d.fecha = coalesce(p_fecha, public.hoy_mx())
     group by d.rol order by d.rol;
end $$;

-- Generación automática cada mañana (6:00 Mazatlán = 13:00 UTC). Si pg_cron no está activo,
-- la checklist se genera igual la primera vez que alguien abre la app ese día.
do $$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.unschedule(jobid) from cron.job where jobname = 'drm-checklists-diarias';
    perform cron.schedule('drm-checklists-diarias', '0 13 * * *', 'select public.generar_checklists(public.hoy_mx())');
  else
    raise notice 'pg_cron no está activo: actívalo en Database → Extensions para generar las checklists a las 6:00 (opcional).';
  end if;
end $$;

-- ---------------------------------------------------------------------
-- 5) Permisos
-- ---------------------------------------------------------------------
revoke update (hecho) on public.checklist_marcas from authenticated;
revoke all on function public._movimiento_renta(bigint, text, text, jsonb, text) from public, anon, authenticated;
grant select on public.v_calendario_rentas to authenticated;
grant execute on function
  public.crear_renta(bigint, bigint, date, date, numeric, boolean, numeric, text), public.cancelar_renta(bigint, text),
  public.registrar_salida_renta(bigint, text, jsonb, text), public.registrar_regreso_renta(bigint, text, jsonb, text),
  public.liberar_equipo(bigint, text), public.mi_checklist_hoy(), public.marcar_checklist(bigint, boolean),
  public.checklists_pendientes(date), public.ocupacion_equipo(bigint), public.generar_checklists(date)
to authenticated;
