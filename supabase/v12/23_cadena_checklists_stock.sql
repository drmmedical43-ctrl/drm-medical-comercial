-- =====================================================================
-- DRM Medical v12 · Script 23 · Cadena de checklists, reasignar clientes y producto apartado
--   Aprobado por el usuario (2026-12-09, «ok a todo»):
--   · Clientes de un vendedor dado de baja: aviso en la checklist de director y gerente y «Pasar todos sus clientes a…».
--   · Stock mínimo (lo pone almacén por producto): punto en la checklist de almacén y del director.
--   · Producto apartado: al aceptarse o autorizarse un pedido se aparta (apartado); la existencia baja al surtir.
--     Disponible = existencia − apartado. Si el pedido se cancela, se libera solo.
--   · Más puntos automáticos conectados: lo que termina un puesto genera el pendiente del siguiente
--     (cotización → pedido → cobranza/dirección → almacén → entrega → consumo → A8 → CONTPAQi → cobranza).
--     Los automáticos se actualizan al abrir la checklist y se marcan solos cuando ya no hay pendiente
--     (lo que la persona marcó se respeta).
-- Correr después del 22. Se puede volver a correr sin error.
-- =====================================================================

-- 1) Reasignar todos los clientes de un vendedor --------------------------------
alter table public.bitacora drop constraint if exists bitacora_accion_check;
alter table public.bitacora add constraint bitacora_accion_check check (accion in (
  'decision_credito', 'autorizacion_especial', 'reutilizar', 'restructura', 'cambio_precio',
  'alta_usuario', 'baja_usuario', 'cambio_usuario', 'regreso_incompleto_renta',
  'cubrir_monto_menor', 'saldo_a_favor', 'uso_saldo_favor', 'equipo_liberado', 'renta_cancelada',
  'tarifa_renta', 'renta_importe_distinto', 'eliminar_cliente', 'reasignar_clientes'));

create or replace function public.reasignar_clientes(p_de uuid, p_a uuid, p_motivo text)
returns integer language plpgsql security definer set search_path = '' as $$
declare n integer; n_cot integer;
begin
  if not public.es_direccion() then raise exception 'Solo director o gerente_comercial reasignan clientes.'; end if;
  if coalesce(trim(p_motivo), '') = '' then raise exception 'Escribe el motivo.'; end if;
  if p_de = p_a then raise exception 'Elige otro vendedor.'; end if;
  if not exists (select 1 from public.perfiles where id = p_a and rol = 'vendedor' and activo) then
    raise exception 'Los clientes solo se pasan a un vendedor activo.';
  end if;
  update public.clientes set vendedor_id = p_a where vendedor_id = p_de;
  get diagnostics n = row_count;
  update public.cotizaciones set vendedor_id = p_a where vendedor_id = p_de and estado = 'en_espera';
  get diagnostics n_cot = row_count;
  perform public._bitacora('reasignar_clientes', 'perfiles', p_de::text, trim(p_motivo),
    jsonb_build_object('de', p_de, 'a', p_a, 'clientes', n, 'cotizaciones_en_espera', n_cot));
  return n;
end $$;
revoke all on function public.reasignar_clientes(uuid, uuid, text) from public, anon;
grant execute on function public.reasignar_clientes(uuid, uuid, text) to authenticated;

-- 2) Producto apartado y disponible ------------------------------------------------
create or replace function public.stock_disponible()
returns table (codigo integer, stock integer, apartado integer, disponible integer)
language sql stable security definer set search_path = '' as $$
  select p.codigo, p.stock, coalesce(a.apartado, 0)::integer, (p.stock - coalesce(a.apartado, 0))::integer
    from public.productos p
    left join (select si.producto_codigo, sum(si.cantidad) as apartado
                 from public.solicitud_items si join public.solicitudes s on s.id = si.solicitud_id
                where s.estado = 'autorizada' group by si.producto_codigo) a on a.producto_codigo = p.codigo;
$$;
revoke all on function public.stock_disponible() from public, anon;
grant execute on function public.stock_disponible() to authenticated;

-- Alerta: productos con mínimo puesto cuyo disponible ya está en o bajo el mínimo.
drop view if exists public.v_alertas_stock;
create view public.v_alertas_stock with (security_invoker = true) as
  select p.codigo, p.nombre, p.stock, d.apartado, d.disponible, p.stock_minimo
    from public.productos p join public.stock_disponible() d on d.codigo = p.codigo
   where p.activo and p.stock_minimo > 0 and d.disponible <= p.stock_minimo;
grant select on public.v_alertas_stock to authenticated;

-- 3) Puntos automáticos (cadena completa) -------------------------------------------
create or replace function public._puntos_auto(p_usuario uuid, p_rol public.rol_usuario, p_fecha date)
returns table (clave text, texto text, orden integer)
language plpgsql stable security definer set search_path = '' as $$
declare n int; x record; v_meta numeric; v_vendido numeric; v_esperado numeric; v_mes date := date_trunc('month', p_fecha)::date;
        v_dias int; v_ant numeric; v_txt text;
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
    -- Cotización confirmada → generar el pedido (pasa a Cobranza)
    select count(*) into n from public.cotizaciones c where c.vendedor_id = p_usuario and c.estado = 'confirmada'
       and not exists (select 1 from public.solicitudes s where s.cotizacion_id = c.id and s.estado <> 'cancelada');
    if n > 0 then clave := 'generar_pedido'; texto := format('Generar el pedido de %s cotización(es) confirmada(s)', n); orden := 1005; return next; end if;
    -- Pedido de contado a 2 días o menos de vencer → recordar el pago al cliente
    for x in select s.id, s.folio, cl.nombre, (s.creado_en + interval '7 days') as vence from public.solicitudes s join public.clientes cl on cl.id = s.cliente_id
              where s.vendedor_id = p_usuario and s.estado = 'pendiente' and public.es_contado(s.id)
                and s.creado_en + interval '5 days' <= now() order by s.creado_en loop
      clave := 'cobrar:' || x.id; orden := 1006;
      texto := format('Recordar el pago de %s a %s (vence %s)', x.folio, x.nombre, to_char(x.vence at time zone 'America/Mazatlan', 'DD/MM'));
      return next;
    end loop;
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
    select count(*) into n from public.solicitudes s where s.estado = 'pendiente' and public.es_contado(s.id);
    if n > 0 then clave := 'aceptar'; texto := format('Aceptar %s pedido(s) de contado al recibir el pago', n); orden := 1000; return next; end if;
    select count(*) into n from public.solicitudes s where s.estado = 'consumo_registrado'
       and not exists (select 1 from public.documentos_venta d where d.solicitud_id = s.id);
    if n > 0 then clave := 'a8'; texto := format('Generar la factura A8 de %s cirugía(s) con consumo registrado', n); orden := 1004; return next; end if;
    select count(*) into n from public.v_cobranza_cuentas where alerta_por_vencer;
    if n > 0 then clave := 'por_vencer'; texto := format('Recordar a %s cliente(s) que su cuenta vence en 3 días o menos', n); orden := 1005; return next; end if;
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
      select count(*) into n from public.solicitudes where estado = 'entregada' and flujo = 'cirugia_programada';
      if n > 0 then clave := 'consumo'; texto := format('Registrar consumo y devolución de %s cirugía(s) entregada(s)', n); orden := 1004; return next; end if;
      select count(*), string_agg(codigo::text, ', ' order by codigo) into n, v_txt from public.v_alertas_stock;
      if n > 0 then clave := 'stock'; texto := format('Revisar %s producto(s) en o bajo el mínimo: %s', n, left(v_txt, 120)); orden := 1005; return next; end if;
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
    select count(*) into n from public.solicitudes s join public.creditos c on c.solicitud_id = s.id
     where s.estado = 'pendiente' and (c.estado = 'aceptado' or (c.estado = 'aceptado_monto_menor' and c.ajuste_en is not null));
    if n > 0 then clave := 'autorizar'; texto := format('Autorizar %s pedido(s) financiado(s) con crédito aceptado', n); orden := 1000; return next; end if;
    if p_rol = 'director' then
      select count(*) into n from public.creditos c join public.solicitudes s on s.id = c.solicitud_id
       where c.estado = 'en_revision' and c.requiere_autorizacion_especial and c.autorizacion_especial_por is null and s.estado <> 'cancelada';
      if n > 0 then clave := 'especial'; texto := format('Dar o negar la autorización especial de %s crédito(s) (cliente con saldo abierto)', n); orden := 1000; return next; end if;
    end if;
    select count(*) into n from public.documentos_venta where not cancelado and contpaqi_folio is null;
    if n > 0 then clave := 'contpaqi'; texto := format('Capturar en CONTPAQi %s factura(s)/remisión(es)', n); orden := 1004; return next; end if;
    for x in select p.id, coalesce(nullif(p.nombre, ''), p.usuario) as nombre, count(*) as n from public.perfiles p join public.clientes c on c.vendedor_id = p.id
              where p.rol = 'vendedor' and not p.activo group by p.id, p.nombre, p.usuario loop
      clave := 'reasignar:' || x.id; texto := format('Reasignar %s cliente(s) de %s (dado de baja) en Clientes', x.n, x.nombre); orden := 1005; return next;
    end loop;
    select count(*) into n from public.v_alertas_stock;
    if n > 0 then clave := 'stock'; texto := format('%s producto(s) en o bajo el mínimo: revisar compra con almacén', n); orden := 1006; return next; end if;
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

-- 4) Los automáticos se mantienen al día ------------------------------------------
create or replace function public.trg_checklist_marca() returns trigger
language plpgsql security definer set search_path = '' as $$
declare v_auto boolean := current_setting('drm.checklist_auto', true) = 'si';
begin
  if (new.checklist_id, new.punto_id, new.orden, new.origen, new.clave)
     is distinct from (old.checklist_id, old.punto_id, old.orden, old.origen, old.clave)
     or (new.texto is distinct from old.texto and not v_auto) then
    raise exception 'Solo se marca hecho / no hecho.';
  end if;
  if new.hecho is distinct from old.hecho then
    new.marcado_por := case when v_auto then null else auth.uid() end;   -- null = lo marcó la app
    new.marcado_en := now();
  end if;
  return new;
end $$;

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
  -- Cadena viva: cuando el puesto anterior termina, el punto aparece; cuando se resuelve, la app lo marca
  -- hecho sola; si cambia el número, se actualiza el texto; si vuelve a haber pendiente, se reabre.
  if p_fecha >= public.hoy_mx() then
    perform set_config('drm.checklist_auto', 'si', true);
    create temp table if not exists _auto (clave text primary key, texto text, orden int) on commit drop;
    delete from _auto;
    insert into _auto select a.clave, a.texto, a.orden from public._puntos_auto(p_usuario, v_rol, p_fecha) a on conflict do nothing;
    insert into public.checklist_marcas (checklist_id, texto, orden, origen, clave)
      select v_id, a.texto, a.orden, 'auto', a.clave from _auto a
      on conflict (checklist_id, clave) where clave is not null do nothing;
    -- (si la persona lo marcó, se respeta; si lo había cerrado la app y el pendiente volvió, se reabre)
    update public.checklist_marcas m set texto = a.texto,
           hecho = case when m.hecho and m.marcado_por is null then null else m.hecho end
      from _auto a where m.checklist_id = v_id and m.origen = 'auto' and m.clave = a.clave
       and (m.texto is distinct from a.texto or (m.hecho and m.marcado_por is null));
    update public.checklist_marcas m set hecho = true
     where m.checklist_id = v_id and m.origen = 'auto' and m.hecho is not true
       and not exists (select 1 from _auto a where a.clave = m.clave);
    perform set_config('drm.checklist_auto', '', true);
  end if;
  return v_id;
end $$;
revoke all on function public._puntos_auto(uuid, public.rol_usuario, date), public._generar_checklist_usuario(date, uuid) from public, anon, authenticated;
