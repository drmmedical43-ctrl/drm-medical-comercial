-- =====================================================================
-- DRM Medical v12 · Script 17 · Ajustes de la Fase 6 (respuestas de DRM del 2026-12-09)
--   1) Tarifa de renta: el importe se sigue capturando en cada renta; el DIRECTOR pone una tarifa
--      fija por equipo (le sale como tarea en su checklist mientras falte). La renta puede llevar
--      otro importe (descuento u otra cotización) anotando el motivo.
--   2) IVA de la renta: lo decide el cliente en cada renta (con IVA o sin IVA).
--   4) Checklists: además de los puntos que captura dirección, la app agrega puntos automáticos
--      (flujo de trabajo, información pendiente, ventas bajas → buscar prospectos, etc.).
--   5) Checklist personal Y por puesto: cada persona tiene la suya, con los puntos de su puesto,
--      los suyos personales y los automáticos.
-- Correr después del 16. Se puede volver a correr completo sin error.
-- Si algún día vuelves a correr el 16, corre después otra vez este 17.
-- =====================================================================

-- ---------------------------------------------------------------------
-- 1) Tablas
-- ---------------------------------------------------------------------
alter table public.equipos add column if not exists tarifa numeric(12,2);
alter table public.equipos drop constraint if exists equipo_tarifa_positiva;
alter table public.equipos add constraint equipo_tarifa_positiva check (tarifa is null or tarifa > 0);

alter table public.rentas
  add column if not exists con_iva     boolean not null default false,
  add column if not exists tarifa_base numeric(12,2);
alter table public.rentas add column if not exists iva numeric(12,2)
  generated always as (case when con_iva then round(importe * 0.16, 2) else 0 end) stored;
alter table public.rentas add column if not exists total numeric(12,2)
  generated always as (importe + case when con_iva then round(importe * 0.16, 2) else 0 end) stored;

-- Checklist por persona (las de puesto de días anteriores quedan como historial)
alter table public.checklist_dia add column if not exists usuario_id uuid references public.perfiles(id);
alter table public.checklist_dia drop constraint if exists checklist_dia_fecha_rol_key;
create unique index if not exists checklist_dia_puesto_uq on public.checklist_dia (fecha, rol) where usuario_id is null;
create unique index if not exists checklist_dia_usuario_uq on public.checklist_dia (fecha, usuario_id) where usuario_id is not null;

-- Puntos personales: los captura dirección para una persona en particular
alter table public.checklist_puntos add column if not exists usuario_id uuid references public.perfiles(id);

-- Origen de cada punto del día: del puesto, personal o automático (la app)
alter table public.checklist_marcas
  add column if not exists origen text not null default 'puesto',
  add column if not exists clave  text;
alter table public.checklist_marcas drop constraint if exists checklist_marca_origen;
alter table public.checklist_marcas add constraint checklist_marca_origen check (origen in ('puesto', 'personal', 'auto'));
create unique index if not exists checklist_marcas_auto_uq on public.checklist_marcas (checklist_id, clave) where clave is not null;

alter table public.bitacora drop constraint if exists bitacora_accion_check;
alter table public.bitacora add constraint bitacora_accion_check check (accion in (
  'decision_credito', 'autorizacion_especial', 'reutilizar', 'restructura', 'cambio_precio',
  'alta_usuario', 'baja_usuario', 'cambio_usuario', 'regreso_incompleto_renta',
  'cubrir_monto_menor', 'saldo_a_favor', 'uso_saldo_favor', 'equipo_liberado', 'renta_cancelada',
  'tarifa_renta', 'renta_importe_distinto'));

-- ---------------------------------------------------------------------
-- 2) Tarifa fija por equipo (solo director)
-- ---------------------------------------------------------------------
create or replace function public.fijar_tarifa_equipo(p_equipo bigint, p_tarifa numeric)
returns public.equipos language plpgsql security definer set search_path = '' as $$
declare e public.equipos; v_ant numeric;
begin
  if not public.tiene_rol('director') then raise exception 'La tarifa fija la pone el director.'; end if;
  if coalesce(p_tarifa, 0) <= 0 then raise exception 'La tarifa debe ser mayor a 0.'; end if;
  select tarifa into v_ant from public.equipos where id = p_equipo;
  update public.equipos set tarifa = round(p_tarifa, 2) where id = p_equipo returning * into e;
  if not found then raise exception 'Equipo no encontrado.'; end if;
  perform public._bitacora('tarifa_renta', 'equipos', e.id::text, 'Tarifa fija de renta',
    jsonb_build_object('equipo', e.nombre, 'anterior', v_ant, 'nueva', e.tarifa));
  return e;
end $$;

-- ---------------------------------------------------------------------
-- 3) Alta de renta: importe (por omisión la tarifa), IVA si el cliente lo pide
-- ---------------------------------------------------------------------
drop function if exists public.crear_renta(bigint, bigint, date, date, numeric, boolean, numeric, text);
create or replace function public.crear_renta(p_equipo bigint, p_cliente bigint, p_inicio date, p_fin date,
                                              p_importe numeric, p_con_credito boolean, p_anticipo numeric, p_notas text,
                                              p_con_iva boolean default false)
returns public.rentas language plpgsql security definer set search_path = '' as $$
declare v public.rentas; v_pap record; v_tarifa numeric; v_importe numeric; v_total numeric;
begin
  if not public.tiene_rol('vendedor', 'director', 'gerente_comercial') then raise exception 'Tu puesto no registra rentas.'; end if;
  if not exists (select 1 from public.clientes c where c.id = p_cliente and (c.vendedor_id = auth.uid() or public.es_direccion())) then
    raise exception 'Sin acceso a este cliente.';
  end if;
  select tarifa into v_tarifa from public.equipos where id = p_equipo;
  v_importe := round(coalesce(p_importe, v_tarifa, 0), 2);
  if v_importe <= 0 then raise exception 'Captura el importe de la renta (el director aún no pone la tarifa fija).'; end if;
  if v_tarifa is not null and v_importe <> v_tarifa and coalesce(trim(p_notas), '') = '' then
    raise exception 'El importe es distinto a la tarifa (%): anota el motivo (descuento u otra cotización).', v_tarifa;
  end if;
  v_total := v_importe + case when coalesce(p_con_iva, false) then round(v_importe * 0.16, 2) else 0 end;
  if coalesce(p_anticipo, 0) < 0 or coalesce(p_anticipo, 0) >= v_total then raise exception 'El anticipo debe ser menor al total.'; end if;
  if coalesce(p_anticipo, 0) > 0 and not coalesce(p_con_credito, false) then raise exception 'El anticipo solo aplica a una renta a crédito.'; end if;
  if coalesce(p_con_credito, false) then
    select * into v_pap from public.papeleria_estado(p_cliente);
    if not v_pap.completa then raise exception 'Renta a crédito: papelería incompleta (falta %).', array_to_string(v_pap.faltantes, ', '); end if;
  end if;
  begin
    insert into public.rentas (equipo_id, cliente_id, vendedor_id, fecha_inicio, fecha_fin, importe, con_iva, tarifa_base, con_credito, anticipo, notas)
    values (p_equipo, p_cliente, auth.uid(), p_inicio, p_fin, v_importe, coalesce(p_con_iva, false), v_tarifa,
            coalesce(p_con_credito, false), round(coalesce(p_anticipo, 0), 2), p_notas)
    returning * into v;
  exception when exclusion_violation then
    raise exception 'El equipo ya está rentado en esas fechas: elige otras.';
  end;
  if v_tarifa is not null and v_importe <> v_tarifa then
    perform public._bitacora('renta_importe_distinto', 'rentas', v.id::text, p_notas,
      jsonb_build_object('folio', v.folio, 'tarifa', v_tarifa, 'importe', v_importe));
  end if;
  return v;
end $$;

-- La cuenta de una renta a crédito es por el TOTAL (con IVA si el cliente lo pidió)
create or replace function public.registrar_salida_renta(p_renta bigint, p_foto text, p_revision jsonb, p_notas text default null)
returns public.renta_movimientos language plpgsql security definer set search_path = '' as $$
declare m public.renta_movimientos; v public.rentas; v_nivel text;
begin
  m := public._movimiento_renta(p_renta, 'salida', p_foto, p_revision, p_notas);
  if not m.completo then raise exception 'El equipo no sale incompleto: revisa los componentes.'; end if;
  update public.rentas set estado = 'en_curso' where id = p_renta returning * into v;
  if v.con_credito then
    v_nivel := public.nivel_credito(v.total - v.anticipo);
    if v_nivel = 'contado' then v_nivel := 'C'; end if;
    insert into public.cobranza_cuentas (origen, renta_id, cliente_id, total, anticipo, plazo_dias, fecha_inicio)
    values ('renta', v.id, v.cliente_id, v.total, v.anticipo, public.plazo_nivel(v_nivel), public.hoy_mx())
    on conflict (renta_id) do nothing;
  end if;
  return m;
end $$;

create or replace view public.v_calendario_rentas with (security_invoker = true) as
select r.id, r.folio, r.equipo_id, e.nombre as equipo, r.cliente_id, c.nombre as cliente, r.vendedor_id,
       r.fecha_inicio, r.fecha_fin, r.estado, r.importe, r.con_credito, r.anticipo,
       r.con_iva, r.iva, r.total, r.tarifa_base, r.notas
  from public.rentas r join public.equipos e on e.id = r.equipo_id join public.clientes c on c.id = r.cliente_id
 where r.estado <> 'cancelada';

-- ---------------------------------------------------------------------
-- 4) Puntos automáticos de la checklist (la app los agrega según lo pendiente de cada persona)
--    Criterios propuestos por Claude (ajustables):
--      · cotizaciones «en espera» con 3 días o más → dar seguimiento
--      · ventas bajas: menos del 80% de lo esperado a la fecha según la meta mensual
--        (sin meta: menos del 80% de lo vendido el mes pasado al mismo día) → buscar prospectos
-- ---------------------------------------------------------------------
create or replace function public._puntos_auto(p_usuario uuid, p_rol public.rol_usuario, p_fecha date)
returns table (clave text, texto text, orden integer)
language plpgsql stable security definer set search_path = '' as $$
declare n int; x record; v_meta numeric; v_vendido numeric; v_esperado numeric; v_mes date := date_trunc('month', p_fecha)::date;
        v_dias int; v_ant numeric;
begin
  if p_rol = 'vendedor' then
    -- Flujo de trabajo: respuestas de Cobranza que necesitan algo del vendedor
    select count(*) into n from public.creditos c join public.solicitudes s on s.id = c.solicitud_id
     where s.vendedor_id = p_usuario and s.estado <> 'cancelada'
       and ((c.estado = 'aceptado_monto_menor' and c.ajuste_en is null)
            or (c.vendedor_visto_en is null and (c.estado = 'no_aceptado' or c.aviso_importante)));
    if n > 0 then clave := 'flujo'; texto := format('Atender %s pendiente(s) de tu Flujo de trabajo', n); orden := 1001; return next; end if;
    -- Información pendiente: papelería incompleta de clientes con crédito en revisión
    for x in
      select distinct cl.id, cl.nombre, cl.tipo_persona from public.creditos c
        join public.solicitudes s on s.id = c.solicitud_id join public.clientes cl on cl.id = c.cliente_id
       where s.vendedor_id = p_usuario and c.estado = 'en_revision' and s.estado <> 'cancelada'
    loop
      if x.tipo_persona is null or exists (
           select 1 from unnest(case x.tipo_persona
               when 'PF' then array['ine_frente', 'ine_reverso', 'constancia_fiscal', 'comprobante_domicilio']
               else array['ine_frente', 'ine_reverso', 'constancia_fiscal', 'comprobante_domicilio', 'acta_constitutiva'] end) req
            where req not in (select d.tipo::text from public.cliente_documentos d where d.cliente_id = x.id and d.vigente)) then
        clave := 'papeleria:' || x.id; texto := format('Completar la papelería de %s (crédito en revisión)', x.nombre); orden := 1002; return next;
      end if;
    end loop;
    -- Seguimiento de cotizaciones
    select count(*) into n from public.cotizaciones where vendedor_id = p_usuario and estado = 'en_espera' and fecha <= p_fecha - 3;
    if n > 0 then clave := 'cotizaciones'; texto := format('Dar seguimiento a %s cotización(es) en espera de 3 días o más', n); orden := 1003; return next; end if;
    -- KPI bajos → buscar prospectos
    v_dias := extract(day from (v_mes + interval '1 month - 1 day'))::int;
    v_vendido := public._ventas_vendedor(p_usuario, v_mes, p_fecha);
    select monto into v_meta from public.metas_vendedor where vendedor_id = p_usuario and tipo = 'mensual' and inicio = v_mes;
    if v_meta is not null then
      v_esperado := v_meta * extract(day from p_fecha) / v_dias;
      if v_vendido < 0.8 * v_esperado then
        clave := 'prospectos'; orden := 1004;
        texto := format('Tus ventas van bajas (%s%% de lo esperado a hoy para tu meta): busca prospectos nuevos', round(100 * v_vendido / nullif(v_esperado, 0)));
        return next;
      end if;
    else
      v_ant := public._ventas_vendedor(p_usuario, (v_mes - interval '1 month')::date,
                 least((v_mes - interval '1 month')::date + (extract(day from p_fecha)::int - 1), v_mes - 1));
      if v_ant > 0 and v_vendido < 0.8 * v_ant then
        clave := 'prospectos'; orden := 1004;
        texto := format('Tus ventas van bajas (%s%% de lo del mes pasado a esta fecha): busca prospectos nuevos', round(100 * v_vendido / v_ant));
        return next;
      end if;
    end if;
  elsif p_rol = 'cobranza' then
    select count(*) into n from public.creditos c join public.solicitudes s on s.id = c.solicitud_id where c.estado = 'en_revision' and s.estado <> 'cancelada';
    if n > 0 then clave := 'creditos'; texto := format('Decidir %s crédito(s) en revisión', n); orden := 1001; return next; end if;
    select count(*) into n from public.v_cobranza_cuentas where alerta_vencida;
    if n > 0 then clave := 'vencidas'; texto := format('Dar seguimiento a %s cuenta(s) vencida(s)', n); orden := 1002; return next; end if;
    select count(*) into n from public.v_saldos_favor where disponible > 0;
    if n > 0 then clave := 'saldos_favor'; texto := format('Resolver con el cliente %s saldo(s) a favor', n); orden := 1003; return next; end if;
  elsif p_rol in ('almacen', 'entrega') then
    if p_rol = 'almacen' then
      select count(*) into n from public.solicitudes where estado = 'autorizada';
      if n > 0 then clave := 'surtir'; texto := format('Surtir %s solicitud(es) autorizada(s)', n); orden := 1001; return next; end if;
    else
      select count(*) into n from public.envios where estado = 'en_transito';
      if n > 0 then clave := 'entregar'; texto := format('Entregar %s envío(s) en tránsito', n); orden := 1001; return next; end if;
    end if;
    for x in select r.id, r.folio, e.nombre, r.fecha_inicio from public.rentas r join public.equipos e on e.id = r.equipo_id
              where r.estado = 'reservada' and r.fecha_inicio <= p_fecha + 1 order by r.fecha_inicio loop
      clave := 'salida:' || x.id; texto := format('Preparar la salida de %s (%s, %s)', x.nombre, x.folio, to_char(x.fecha_inicio, 'DD/MM')); orden := 1002; return next;
    end loop;
    for x in select r.id, r.folio, e.nombre from public.rentas r join public.equipos e on e.id = r.equipo_id
              where r.estado = 'en_curso' and r.fecha_fin <= p_fecha loop
      clave := 'regreso:' || x.id; texto := format('Recibir y revisar el regreso de %s (%s)', x.nombre, x.folio); orden := 1003; return next;
    end loop;
  elsif p_rol in ('director', 'gerente_comercial') then
    if p_rol = 'director' then
      for x in select id, nombre from public.equipos where tarifa is null and estado <> 'baja' loop
        clave := 'tarifa:' || x.id; texto := format('Poner la tarifa fija de renta de %s', x.nombre); orden := 1001; return next;
      end loop;
    end if;
    for x in select id, nombre from public.equipos where estado = 'en_revision' loop
      clave := 'revision:' || x.id; texto := format('Revisar %s (regresó incompleto) y liberarlo', x.nombre); orden := 1002; return next;
    end loop;
    if p_rol = 'gerente_comercial' then
      select count(*) into n from public.perfiles p where p.activo and p.rol = 'vendedor'
         and not exists (select 1 from public.metas_vendedor m where m.vendedor_id = p.id and m.tipo = 'mensual' and m.inicio = v_mes);
      if n > 0 then clave := 'metas'; texto := format('Poner la meta mensual a %s vendedor(es)', n); orden := 1003; return next; end if;
    end if;
  end if;
end $$;

-- ---------------------------------------------------------------------
-- 5) Generación: una checklist por persona activa (puesto + personales + automáticos)
-- ---------------------------------------------------------------------
create or replace function public._generar_checklist_usuario(p_fecha date, p_usuario uuid)
returns bigint language plpgsql security definer set search_path = '' as $$
declare v_rol public.rol_usuario; v_id bigint;
begin
  select rol into v_rol from public.perfiles where id = p_usuario and activo and rol is not null;
  if v_rol is null then return null; end if;
  insert into public.checklist_dia (fecha, rol, usuario_id) values (p_fecha, v_rol, p_usuario)
    on conflict (fecha, usuario_id) where usuario_id is not null do nothing returning id into v_id;
  if v_id is null then select id into v_id from public.checklist_dia where fecha = p_fecha and usuario_id = p_usuario; end if;
  -- Puntos del puesto y personales (los nuevos de hoy se agregan sin perder las marcas)
  insert into public.checklist_marcas (checklist_id, punto_id, texto, orden, origen)
    select v_id, p.id, p.texto, p.orden, case when p.usuario_id is null then 'puesto' else 'personal' end
      from public.checklist_puntos p
     where p.activo and ((p.usuario_id is null and p.rol = v_rol) or p.usuario_id = p_usuario)
       and not exists (select 1 from public.checklist_marcas m where m.checklist_id = v_id and m.punto_id = p.id);
  -- Automáticos (solo si es la de hoy o futura; no se reescriben los de días pasados)
  if p_fecha >= public.hoy_mx() then
    insert into public.checklist_marcas (checklist_id, texto, orden, origen, clave)
      select v_id, a.texto, a.orden, 'auto', a.clave from public._puntos_auto(p_usuario, v_rol, p_fecha) a
      on conflict (checklist_id, clave) where clave is not null do nothing;
  end if;
  return v_id;
end $$;

create or replace function public.generar_checklists(p_fecha date default public.hoy_mx())
returns integer language plpgsql security definer set search_path = '' as $$
declare u uuid; n integer := 0;
begin
  for u in select id from public.perfiles where activo and rol is not null loop
    perform public._generar_checklist_usuario(p_fecha, u); n := n + 1;
  end loop;
  return n;
end $$;

drop function if exists public.mi_checklist_hoy();
create or replace function public.mi_checklist_hoy()
returns table (marca_id bigint, texto text, orden integer, hecho boolean, marcado_por text, marcado_en timestamptz, origen text)
language plpgsql security definer set search_path = '' as $$
declare v_id bigint;
begin
  if public.mi_rol() is null then raise exception 'Usuario sin puesto activo.'; end if;
  v_id := public._generar_checklist_usuario(public.hoy_mx(), auth.uid());
  return query
    select m.id, m.texto, m.orden, m.hecho, (select coalesce(nullif(p.nombre, ''), p.usuario) from public.perfiles p where p.id = m.marcado_por),
           m.marcado_en, m.origen
      from public.checklist_marcas m where m.checklist_id = v_id
     order by m.orden, m.id;
end $$;

create or replace function public.marcar_checklist(p_marca bigint, p_hecho boolean)
returns void language plpgsql security definer set search_path = '' as $$
begin
  update public.checklist_marcas m set hecho = p_hecho
   where m.id = p_marca and exists (select 1 from public.checklist_dia d where d.id = m.checklist_id
                                     and d.usuario_id = auth.uid() and d.fecha = public.hoy_mx());
  if not found then raise exception 'Solo marcas tu checklist de hoy.'; end if;
end $$;

-- El trigger de marcas no deja cambiar texto/origen/clave
create or replace function public.trg_checklist_marca() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if (new.checklist_id, new.punto_id, new.texto, new.orden, new.origen, new.clave)
     is distinct from (old.checklist_id, old.punto_id, old.texto, old.orden, old.origen, old.clave) then
    raise exception 'Solo se marca hecho / no hecho.';
  end if;
  if new.hecho is distinct from old.hecho then
    new.marcado_por := auth.uid();
    new.marcado_en := now();
  end if;
  return new;
end $$;

-- Pendientes del día por persona (director y gerente_comercial)
drop function if exists public.checklists_pendientes(date);
create or replace function public.checklists_pendientes(p_fecha date default null)
returns table (rol public.rol_usuario, usuario_id uuid, nombre text, total integer, hechos integer, no_hechos integer, sin_marcar integer, pendientes jsonb)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.es_direccion() then raise exception 'Solo director y gerente_comercial ven los pendientes de todos.'; end if;
  return query
    select d.rol, d.usuario_id, coalesce(nullif(p.nombre, ''), p.usuario, 'Puesto'), count(m.id)::int,
           (count(*) filter (where m.hecho))::int, (count(*) filter (where m.hecho = false))::int,
           (count(*) filter (where m.id is not null and m.hecho is null))::int,
           coalesce(jsonb_agg(jsonb_build_object('texto', m.texto, 'origen', m.origen,
                      'estado', case when m.hecho = false then 'no_hecho' else 'sin_marcar' end) order by m.orden, m.id)
                    filter (where m.id is not null and m.hecho is not true), '[]'::jsonb)
      from public.checklist_dia d
      left join public.perfiles p on p.id = d.usuario_id
      left join public.checklist_marcas m on m.checklist_id = d.id
     where d.fecha = coalesce(p_fecha, public.hoy_mx()) and d.usuario_id is not null
     group by d.rol, d.usuario_id, p.nombre, p.usuario order by d.rol, 3;
end $$;

-- Generación automática cada mañana (6:00 Mazatlán) con pg_cron, si está activo
do $$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.unschedule(jobid) from cron.job where jobname = 'drm-checklists-diarias';
    perform cron.schedule('drm-checklists-diarias', '0 13 * * *', 'select public.generar_checklists(public.hoy_mx())');
  end if;
end $$;

-- ---------------------------------------------------------------------
-- 6) Permisos
-- ---------------------------------------------------------------------
drop policy if exists chd_sel on public.checklist_dia;
create policy chd_sel on public.checklist_dia for select to authenticated
  using (usuario_id = auth.uid() or public.es_direccion());
drop policy if exists chm_sel on public.checklist_marcas;
create policy chm_sel on public.checklist_marcas for select to authenticated
  using (exists (select 1 from public.checklist_dia d where d.id = checklist_id and (d.usuario_id = auth.uid() or public.es_direccion())));
drop policy if exists chm_upd on public.checklist_marcas;

revoke all on function public._puntos_auto(uuid, public.rol_usuario, date), public._generar_checklist_usuario(date, uuid) from public, anon, authenticated;
grant execute on function
  public.fijar_tarifa_equipo(bigint, numeric),
  public.crear_renta(bigint, bigint, date, date, numeric, boolean, numeric, text, boolean),
  public.mi_checklist_hoy(), public.checklists_pendientes(date), public.generar_checklists(date)
to authenticated;
grant select on public.v_calendario_rentas to authenticated;
