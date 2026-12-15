-- =====================================================================
-- DRM Medical v12 · Script 30 · Importar cartera (adeudos de financiamiento) y clientes desde Excel
--   Pedido del usuario (2026-12-14):
--   · Cobranza sube su Excel (CRM manual) de clientes con adeudo de financiamiento y la app lo acomoda:
--     cada adeudo es una cuenta «importada» en Cobranza, con su plazo, vencimiento y estado (vigente,
--     por vencer, vencida, liquidada) calculados igual que las cuentas nacidas en la app.
--   · Los clientes que ya se tenían (cartera de hace un año) entran como clientes «en base de datos»,
--     no como prospectos: uno por uno («Ya era cliente») o en bloque desde Excel.
-- Correr después del 29. Se puede volver a correr sin error.
-- =====================================================================

-- 1) Cuentas importadas -------------------------------------------------------
alter table public.cobranza_cuentas add column if not exists folio_externo text;
alter table public.cobranza_cuentas add column if not exists vendedor_importado uuid references public.perfiles(id);
alter table public.cobranza_cuentas drop constraint if exists cobranza_cuentas_origen_check;
alter table public.cobranza_cuentas add constraint cobranza_cuentas_origen_check check (origen in ('venta', 'renta', 'importada'));
alter table public.cobranza_cuentas drop constraint if exists cuenta_origen;
alter table public.cobranza_cuentas add constraint cuenta_origen check (
     (origen = 'venta' and solicitud_id is not null and renta_id is null)
  or (origen = 'renta' and renta_id is not null and solicitud_id is null)
  or (origen = 'importada' and solicitud_id is null and renta_id is null and folio_externo is not null));
create unique index if not exists cuentas_folio_externo_unico on public.cobranza_cuentas (upper(folio_externo)) where origen = 'importada';

-- La vista de Cobranza toma el folio y la vendedora de la cuenta importada (mismas columnas que el script 12).
create or replace view public.v_cobranza_cuentas with (security_invoker = true) as
with p as (
  select cuenta_id, sum(monto) as pagado, count(*) as num_pagos, max(fecha) as ultimo_pago,
         max(fecha) filter (where tipo = 'liquidacion') as fecha_liquidacion
    from public.cobranza_pagos group by cuenta_id
), b as (
  select c.*,
         coalesce(d.folio, r.folio, c.folio_externo)         as folio,
         cl.nombre                                          as cliente,
         coalesce(s.vendedor_id, r.vendedor_id, c.vendedor_importado, cl.vendedor_id) as vendedor_id,
         coalesce(p.pagado, 0)                              as pagado,
         c.total - c.anticipo - coalesce(p.pagado, 0)       as saldo,
         coalesce(p.num_pagos, 0) + (c.anticipo > 0)::int   as pagos_registrados,
         c.fecha_inicio + c.plazo_dias                      as fecha_vencimiento,
         p.ultimo_pago, p.fecha_liquidacion,
         public.hoy_mx()                                    as hoy
    from public.cobranza_cuentas c
    join public.clientes cl on cl.id = c.cliente_id
    left join public.solicitudes s on s.id = c.solicitud_id
    left join public.documentos_venta d on d.id = c.documento_id
    left join public.rentas r on r.id = c.renta_id
    left join p on p.cuenta_id = c.id
)
select b.id, b.origen, b.folio, b.solicitud_id, b.documento_id, b.renta_id,
       b.cliente_id, b.cliente, b.vendedor_id,
       b.total, b.anticipo, b.pagado, b.saldo, b.pagos_registrados,
       b.plazo_dias,
       case when b.plazo_dias in (30, 60, 90) then b.plazo_dias::text else 'otros' end as seccion,
       b.fecha_inicio, b.fecha_vencimiento,
       case when b.saldo = 0 then coalesce(b.fecha_liquidacion, b.ultimo_pago, b.fecha_inicio) end as liquidada_en,
       case
         when b.provisional then 'provisional'
         when b.saldo = 0 then 'liquidada'
         when b.fecha_inicio is null then 'sin_entrega'
         when b.hoy > b.fecha_vencimiento then 'vencida'
         when b.fecha_vencimiento - b.hoy <= 3 then 'por_vencer'
         else 'vigente' end                                                          as estado,
       (not b.provisional and b.saldo > 0 and b.fecha_inicio is not null
         and b.hoy between b.fecha_vencimiento - 3 and b.fecha_vencimiento)          as alerta_por_vencer,
       (not b.provisional and b.saldo > 0 and b.fecha_inicio is not null
         and b.hoy > b.fecha_vencimiento)                                            as alerta_vencida,
       (not b.provisional and b.saldo > 0 and b.fecha_inicio is not null
         and b.hoy >= b.fecha_vencimiento + 1 and b.pagos_registrados = 0)           as alerta_extrema,
       case when b.fecha_inicio is not null and b.hoy > b.fecha_vencimiento
            then b.hoy - b.fecha_vencimiento else 0 end                              as dias_vencida,
       b.provisional, b.creado_en,
       (select pf.nombre from public.perfiles pf where pf.id = b.vendedor_id)       as vendedor
  from b;
grant select on public.v_cobranza_cuentas to authenticated;

-- Vendedora por nombre, usuario o correo (vacío = null).
create or replace function public._perfil_por_texto(p_txt text) returns uuid
language sql stable security definer set search_path = '' as $$
  select p.id from public.perfiles p left join auth.users u on u.id = p.id
   where nullif(trim(p_txt), '') is not null
     and (lower(p.nombre) = lower(trim(p_txt)) or lower(p.usuario) = lower(trim(p_txt)) or lower(u.email) = lower(trim(p_txt)))
   order by p.activo desc limit 1;
$$;
revoke all on function public._perfil_por_texto(text) from public, anon, authenticated;

-- Busca el cliente por RFC o por nombre; si no existe, lo crea como cliente «en base de datos».
create or replace function public._cliente_importado(f jsonb, p_vendedor uuid, out v_id bigint, out v_nuevo boolean)
language plpgsql security definer set search_path = '' as $$
declare v_rfc text := nullif(upper(trim(f->>'rfc')), ''); v_nombre text := trim(coalesce(f->>'nombre', f->>'cliente', ''));
begin
  v_nuevo := false;
  if length(v_nombre) < 2 then raise exception 'falta el nombre del cliente'; end if;
  if v_rfc is not null then select id into v_id from public.clientes where upper(rfc) = v_rfc; end if;
  if v_id is null then select id into v_id from public.clientes where lower(nombre) = lower(v_nombre) order by id limit 1; end if;
  if v_id is not null then return; end if;
  if length(regexp_replace(coalesce(f->>'celular', ''), '\D', '', 'g')) not between 10 and 13 then
    raise exception 'cliente nuevo «%»: falta su celular (10 dígitos)', v_nombre;
  end if;
  insert into public.clientes (nombre, tipo_persona, telefono, correo, direccion, rfc, direccion_fiscal, vendedor_id, prospecto)
  values (v_nombre, nullif(upper(trim(f->>'tipo_persona')), ''), trim(f->>'celular'), nullif(trim(f->>'correo'), ''),
          coalesce(nullif(trim(f->>'direccion'), ''), 'Sin dirección (importado)'), v_rfc,
          nullif(trim(f->>'direccion_fiscal'), ''), p_vendedor, false)
  returning id into v_id;
  v_nuevo := true;
end $$;
revoke all on function public._cliente_importado(jsonb, uuid) from public, anon, authenticated;

-- 2) Importar cartera (Cobranza o director) --------------------------------------
-- p_filas: [{fila, cliente, rfc, celular, correo, folio, fecha, total, pagado, saldo, plazo, vendedor}]
--   fecha = desde cuándo corre el plazo (fecha de entrega o de factura). pagado o saldo: uno de los dos.
--   plazo: 30, 60, 90 u otro número de días; vacío = según el monto (R4: ≤$25,000 30, ≤$50,000 60, más 90).
create or replace function public.importar_cartera(p_filas jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare f jsonb; v_cli bigint; v_nuevo boolean; v_vend uuid; v_total numeric; v_pagado numeric; v_plazo integer; v_fecha date;
        v_cuenta bigint; v_folio text; n_ok integer := 0; n_cli integer := 0; v_omit jsonb := '[]'; v_err jsonb := '[]';
begin
  if not public.tiene_rol('cobranza', 'director') then raise exception 'Solo Cobranza (o el director) importa la cartera.'; end if;
  for f in select * from jsonb_array_elements(coalesce(p_filas, '[]')) loop
    begin
      v_folio := nullif(trim(f->>'folio'), '');
      if v_folio is null then raise exception 'falta el folio de la factura'; end if;
      if exists (select 1 from public.cobranza_cuentas where origen = 'importada' and upper(folio_externo) = upper(v_folio)) then
        v_omit := v_omit || jsonb_build_object('fila', f->'fila', 'folio', v_folio, 'motivo', 'ya estaba importado');
        continue;
      end if;
      v_total := round((f->>'total')::numeric, 2);
      if v_total is null or v_total <= 0 then raise exception 'el total debe ser mayor que 0'; end if;
      v_pagado := case when nullif(f->>'pagado', '') is not null then round((f->>'pagado')::numeric, 2)
                       when nullif(f->>'saldo', '') is not null then v_total - round((f->>'saldo')::numeric, 2)
                       else 0 end;
      if v_pagado < 0 or v_pagado > v_total then raise exception 'lo pagado (o el saldo) no cuadra con el total'; end if;
      v_fecha := (f->>'fecha')::date;
      if v_fecha is null then raise exception 'falta la fecha desde la que corre el plazo'; end if;
      v_plazo := coalesce(nullif(regexp_replace(coalesce(f->>'plazo', ''), '\D', '', 'g'), '')::integer,
                          case when v_total <= 25000 then 30 when v_total <= 50000 then 60 else 90 end);
      if v_plazo <= 0 then raise exception 'plazo inválido'; end if;
      v_vend := public._perfil_por_texto(f->>'vendedor');
      select * into v_cli, v_nuevo from public._cliente_importado(f, v_vend);
      if v_nuevo then n_cli := n_cli + 1; end if;
      insert into public.cobranza_cuentas (origen, cliente_id, total, anticipo, plazo_dias, fecha_inicio, folio_externo, vendedor_importado)
      values ('importada', v_cli, v_total, 0, v_plazo, v_fecha, v_folio, v_vend) returning id into v_cuenta;
      if v_pagado > 0 then
        insert into public.cobranza_pagos (cuenta_id, tipo, monto, fecha, origen)
        values (v_cuenta,
                case when v_pagado = v_total then 'liquidacion' else 'abono' end, v_pagado, v_fecha, 'importado');
      end if;
      n_ok := n_ok + 1;
    exception when others then
      v_err := v_err || jsonb_build_object('fila', f->'fila', 'folio', f->>'folio', 'error', sqlerrm);
    end;
  end loop;
  perform public._bitacora('importar_cartera', 'cobranza_cuentas', null, 'Importación de cartera desde Excel',
    jsonb_build_object('importadas', n_ok, 'clientes_nuevos', n_cli, 'omitidas', jsonb_array_length(v_omit), 'errores', jsonb_array_length(v_err)));
  return jsonb_build_object('importadas', n_ok, 'clientes_nuevos', n_cli, 'omitidas', v_omit, 'errores', v_err);
end $$;
revoke all on function public.importar_cartera(jsonb) from public, anon;
grant execute on function public.importar_cartera(jsonb) to authenticated;

-- Lo pagado antes de importar queda como pago con origen «importado» (no cuenta como cobranza del periodo).
alter table public.cobranza_pagos drop constraint if exists pago_origen;
alter table public.cobranza_pagos add constraint pago_origen check (origen in ('pago', 'saldo_favor', 'importado'));

-- 3) Clientes que ya se tenían ----------------------------------------------------
-- Uno por uno: al darlo de alta, «Ya era cliente» lo pasa de prospecto a cliente (solo su vendedora o dirección,
-- y solo si aún no tiene ventas: es para la cartera que ya se tenía).
create or replace function public.marcar_cliente_existente(p_id bigint)
returns public.clientes language plpgsql security definer set search_path = '' as $$
declare c public.clientes;
begin
  select * into c from public.clientes where id = p_id for update;
  if not found then raise exception 'Cliente no encontrado.'; end if;
  if c.vendedor_id is distinct from auth.uid() and not public.es_direccion() then raise exception 'Solo su vendedora (o dirección) lo marca.'; end if;
  if c.creado_en < now() - interval '1 day' then raise exception 'Solo al darlo de alta se marca como cliente que ya se tenía.'; end if;
  update public.clientes set prospecto = false where id = p_id returning * into c;
  return c;
end $$;
revoke all on function public.marcar_cliente_existente(bigint) from public, anon;
grant execute on function public.marcar_cliente_existente(bigint) to authenticated;

-- En bloque desde Excel. La vendedora importa a su nombre; dirección puede indicar la vendedora en la columna.
-- p_filas: [{fila, nombre, celular, correo, direccion, tipo_persona, rfc, direccion_fiscal, vendedor}]
create or replace function public.importar_clientes(p_filas jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare f jsonb; v_vend uuid; v_rfc text; n_ok integer := 0; v_omit jsonb := '[]'; v_err jsonb := '[]'; v_ya text;
begin
  if not public.tiene_rol('vendedor', 'director', 'gerente_comercial') then raise exception 'Tu puesto no da de alta clientes.'; end if;
  for f in select * from jsonb_array_elements(coalesce(p_filas, '[]')) loop
    begin
      v_vend := case when public.es_direccion() then coalesce(public._perfil_por_texto(f->>'vendedor'), auth.uid()) else auth.uid() end;
      v_rfc := nullif(upper(trim(f->>'rfc')), '');
      v_ya := null;
      if v_rfc is not null then select nombre into v_ya from public.clientes where upper(rfc) = v_rfc; end if;
      if v_ya is null then
        select nombre into v_ya from public.clientes
         where lower(nombre) = lower(trim(f->>'nombre'))
           and regexp_replace(telefono, '\D', '', 'g') = regexp_replace(coalesce(f->>'celular', ''), '\D', '', 'g');
      end if;
      if v_ya is not null then
        v_omit := v_omit || jsonb_build_object('fila', f->'fila', 'nombre', f->>'nombre', 'motivo', 'ya existe como «' || v_ya || '»');
        continue;
      end if;
      if v_rfc is not null and not public.valida_rfc(v_rfc) then raise exception 'RFC inválido (%)', v_rfc; end if;
      if length(trim(coalesce(f->>'direccion', ''))) < 5 then raise exception 'falta la dirección de entrega'; end if;
      insert into public.clientes (nombre, tipo_persona, telefono, correo, direccion, rfc, direccion_fiscal, vendedor_id, prospecto)
      values (trim(f->>'nombre'), nullif(upper(trim(f->>'tipo_persona')), ''), trim(coalesce(f->>'celular', '')),
              nullif(trim(f->>'correo'), ''), trim(f->>'direccion'), v_rfc, nullif(trim(f->>'direccion_fiscal'), ''), v_vend, false);
      n_ok := n_ok + 1;
    exception when others then
      v_err := v_err || jsonb_build_object('fila', f->'fila', 'nombre', f->>'nombre', 'error', sqlerrm);
    end;
  end loop;
  return jsonb_build_object('importados', n_ok, 'omitidos', v_omit, 'errores', v_err);
end $$;
revoke all on function public.importar_clientes(jsonb) from public, anon;
grant execute on function public.importar_clientes(jsonb) to authenticated;

alter table public.bitacora drop constraint if exists bitacora_accion_check;
alter table public.bitacora add constraint bitacora_accion_check check (accion in (
  'decision_credito', 'autorizacion_especial', 'reutilizar', 'restructura', 'cambio_precio',
  'alta_usuario', 'baja_usuario', 'cambio_usuario', 'regreso_incompleto_renta',
  'cubrir_monto_menor', 'saldo_a_favor', 'uso_saldo_favor', 'equipo_liberado', 'renta_cancelada',
  'tarifa_renta', 'renta_importe_distinto', 'eliminar_cliente', 'reasignar_clientes',
  'envio_correo_cotizacion', 'pago_15_dias', 'eliminar_solicitud', 'eliminar_cotizacion', 'importar_cartera'));
