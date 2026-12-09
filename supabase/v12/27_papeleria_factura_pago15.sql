-- =====================================================================
-- 27 · Papelería al facturar a un cliente nuevo y «Pago a 15 días» sin financiamiento
-- Correr después del 26. Se puede correr dos veces.
--   · Factura para un cliente NUEVO (prospecto): pide la papelería completa según el tipo de persona
--       PF: INE frente y reverso, constancia fiscal, comprobante de domicilio.
--       PM: lo mismo + acta constitutiva.
--     Un cliente que ya está en la base no vuelve a subir nada: se usa lo que tenga en su expediente.
--   · Pago a 15 días: la vendedora lo pide en un pedido de contado (sin financiamiento). Cobranza
--     (o el director) lo acepta SIN recibir el pago: el pedido pasa a almacén y se abre una cuenta
--     a 15 días en Cobranza para darle seguimiento (corre desde la entrega, como las demás cuentas).
-- =====================================================================

-- 1) Papelería para factura de cliente nuevo ---------------------------------
create or replace function public._papeleria_faltantes(p_cliente bigint) returns text[]
language plpgsql stable security definer set search_path = '' as $$
declare v_tp text; v_req text[]; v_tiene text[];
begin
  select tipo_persona into v_tp from public.clientes where id = p_cliente;
  v_req := case v_tp
    when 'PF' then array['ine_frente', 'ine_reverso', 'constancia_fiscal', 'comprobante_domicilio']
    when 'PM' then array['ine_frente', 'ine_reverso', 'constancia_fiscal', 'comprobante_domicilio', 'acta_constitutiva']
    else null end;
  if v_req is null then return array['tipo_persona']; end if;
  select coalesce(array_agg(distinct d.tipo::text), '{}') into v_tiene
    from public.cliente_documentos d where d.cliente_id = p_cliente and d.vigente;
  return array(select x from unnest(v_req) x where x <> all(v_tiene));
end $$;
revoke all on function public._papeleria_faltantes(bigint) from public, anon, authenticated;

create or replace function public._papeleria_texto(p_faltan text[]) returns text
language sql immutable set search_path = '' as $$
  select string_agg(case x
    when 'tipo_persona' then 'tipo de persona (física o moral)'
    when 'ine_frente' then 'INE (frente)' when 'ine_reverso' then 'INE (reverso)'
    when 'constancia_fiscal' then 'constancia de situación fiscal'
    when 'comprobante_domicilio' then 'comprobante de domicilio'
    when 'acta_constitutiva' then 'acta constitutiva' else x end, ', ')
  from unnest(p_faltan) x;
$$;

-- Igual que el script 04, más la papelería del cliente nuevo para factura.
create or replace function public.trg_solicitud_antes_insert() returns trigger
language plpgsql security definer set search_path = '' as $$
declare v_falta text[];
begin
  if (new.tipo = 'factura' or new.con_credito) and not public.cliente_tiene_datos_fiscales(new.cliente_id) then
    raise exception 'Para factura o financiamiento el cliente necesita RFC válido y dirección fiscal.';
  end if;
  if new.tipo = 'factura' and exists (select 1 from public.clientes where id = new.cliente_id and prospecto) then
    v_falta := public._papeleria_faltantes(new.cliente_id);
    if cardinality(v_falta) > 0 then
      raise exception 'Cliente nuevo: para factura falta su papelería: %.', public._papeleria_texto(v_falta);
    end if;
  end if;
  if new.cotizacion_id is not null and not exists (
       select 1 from public.cotizaciones c
        where c.id = new.cotizacion_id and c.estado = 'confirmada' and c.cliente_id = new.cliente_id) then
    raise exception 'La cotización debe estar confirmada y ser del mismo cliente.';
  end if;
  new.subtotal := 0; new.iva := 0; new.total := 0;   -- los totales los calcula la base con los renglones
  new.folio := public._siguiente_folio(case new.tipo when 'factura' then 'FACT' else 'REM' end);
  return new;
end $$;

-- 2) Pago a 15 días ------------------------------------------------------------
alter table public.solicitudes add column if not exists pago_15_dias boolean not null default false;

alter table public.bitacora drop constraint if exists bitacora_accion_check;
alter table public.bitacora add constraint bitacora_accion_check check (accion in (
  'decision_credito', 'autorizacion_especial', 'reutilizar', 'restructura', 'cambio_precio',
  'alta_usuario', 'baja_usuario', 'cambio_usuario', 'regreso_incompleto_renta',
  'cubrir_monto_menor', 'saldo_a_favor', 'uso_saldo_favor', 'equipo_liberado', 'renta_cancelada',
  'tarifa_renta', 'renta_importe_distinto', 'eliminar_cliente', 'reasignar_clientes',
  'envio_correo_cotizacion', 'pago_15_dias'));

-- La vendedora lo pide (o lo quita) en su pedido de contado pendiente.
create or replace function public.pedir_pago_15_dias(p_id bigint, p_si boolean)
returns public.solicitudes language plpgsql security definer set search_path = '' as $$
declare s public.solicitudes;
begin
  select * into s from public.solicitudes where id = p_id for update;
  if not found then raise exception 'Solicitud no encontrada.'; end if;
  if s.vendedor_id is distinct from auth.uid() and not public.es_direccion() then
    raise exception 'Solo la vendedora del pedido (o dirección) pide el pago a 15 días.';
  end if;
  if s.estado <> 'pendiente' then raise exception 'El pedido ya está %.', s.estado; end if;
  if not public.es_contado(p_id) then raise exception '% es financiado: el plazo lo da el crédito.', s.folio; end if;
  update public.solicitudes set pago_15_dias = coalesce(p_si, false) where id = p_id returning * into s;
  return s;
end $$;
revoke all on function public.pedir_pago_15_dias(bigint, boolean) from public, anon;
grant execute on function public.pedir_pago_15_dias(bigint, boolean) to authenticated;

-- Cobranza (o el director) lo acepta sin el pago: pasa a almacén y abre la cuenta a 15 días.
create or replace function public.aceptar_pago_15_dias(p_id bigint, p_nota text default null)
returns public.solicitudes language plpgsql security definer set search_path = '' as $$
declare s public.solicitudes; v_doc bigint;
begin
  if not public.tiene_rol('cobranza', 'director') then raise exception 'Solo Cobranza (o el director) autoriza el pago a 15 días.'; end if;
  select * into s from public.solicitudes where id = p_id for update;
  if not found then raise exception 'Solicitud no encontrada.'; end if;
  if not public.es_contado(p_id) then raise exception '% es financiado: se decide el crédito en Cobranza.', s.folio; end if;
  if not s.pago_15_dias then raise exception 'La vendedora no pidió pago a 15 días en %.', s.folio; end if;
  if s.estado <> 'pendiente' then raise exception 'El pedido ya está %.', s.estado; end if;
  if s.creado_en + interval '7 days' < now() then
    perform public.cancelar_pedidos_vencidos();
    raise exception 'Pasó la semana: % se canceló y hay que volver a subir la cotización.', s.folio;
  end if;
  update public.solicitudes set pedido_nota = coalesce(nullif(trim(p_nota), ''), 'Pago a 15 días') where id = p_id;
  s := public._autorizar_solicitud(p_id);
  if s.flujo = 'venta_directa' then
    select id into v_doc from public.documentos_venta where solicitud_id = s.id;
    insert into public.cobranza_cuentas (origen, solicitud_id, documento_id, cliente_id, total, anticipo, plazo_dias)
    select 'venta', s.id, d.id, s.cliente_id, d.total, 0, 15 from public.documentos_venta d where d.id = v_doc;
  else
    insert into public.cobranza_cuentas (origen, solicitud_id, cliente_id, total, anticipo, plazo_dias, provisional)
    values ('venta', s.id, s.cliente_id, s.total, 0, 15, true);
  end if;
  perform public._bitacora('pago_15_dias', 'solicitudes', s.id::text, coalesce(nullif(trim(p_nota), ''), 'Pago a 15 días'),
    jsonb_build_object('folio', s.folio, 'total', s.total));
  return s;
end $$;
revoke all on function public.aceptar_pago_15_dias(bigint, text) from public, anon;
grant execute on function public.aceptar_pago_15_dias(bigint, text) to authenticated;
