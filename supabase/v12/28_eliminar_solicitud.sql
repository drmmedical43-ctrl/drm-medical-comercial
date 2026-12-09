-- =====================================================================
-- DRM Medical v12 · Script 28 · El director elimina solicitudes CANCELADAS (con nota en bitácora)
--   Pedido del usuario (2026-12-09): borrar solicitudes y facturas/remisiones de prueba, no solo cancelarlas.
--   Regla: solo el director, solo solicitudes en estado «cancelada» y con una nota del motivo.
--   Se borran con ella sus renglones, su factura o remisión (ya cancelada), su crédito y su cuenta.
--   Si tuvo pagos, envío o saldo a favor, la base lo impide (se perdería el historial de cobranza).
--   Si venía de una cotización confirmada, esa cotización vuelve a «por facturar».
--   La bitácora guarda una copia (folio, cliente, total, renglones).
-- Correr después del 27. Se puede volver a correr sin error.
-- =====================================================================
alter table public.bitacora drop constraint if exists bitacora_accion_check;
alter table public.bitacora add constraint bitacora_accion_check check (accion in (
  'decision_credito', 'autorizacion_especial', 'reutilizar', 'restructura', 'cambio_precio',
  'alta_usuario', 'baja_usuario', 'cambio_usuario', 'regreso_incompleto_renta',
  'cubrir_monto_menor', 'saldo_a_favor', 'uso_saldo_favor', 'equipo_liberado', 'renta_cancelada',
  'tarifa_renta', 'renta_importe_distinto', 'eliminar_cliente', 'reasignar_clientes',
  'envio_correo_cotizacion', 'pago_15_dias', 'eliminar_solicitud'));

create or replace function public.eliminar_solicitud(p_id bigint, p_motivo text)
returns text language plpgsql security definer set search_path = '' as $$
declare s public.solicitudes; v_cli text; v_items jsonb; v_uso text;
begin
  if public.mi_rol() is distinct from 'director' then raise exception 'Solo el director elimina solicitudes.'; end if;
  if coalesce(trim(p_motivo), '') = '' then raise exception 'Escribe la nota de por qué se elimina.'; end if;
  select * into s from public.solicitudes where id = p_id for update;
  if not found then raise exception 'Solicitud no encontrada.'; end if;
  if s.estado <> 'cancelada' then
    raise exception '% está %: primero cancélala; solo se eliminan solicitudes canceladas.', s.folio, s.estado;
  end if;

  v_uso := concat_ws(', ',
    case when exists (select 1 from public.envios where solicitud_id = p_id) then 'envío' end,
    case when exists (select 1 from public.cobranza_pagos pg join public.cobranza_cuentas c on c.id = pg.cuenta_id where c.solicitud_id = p_id) then 'pagos' end,
    case when exists (select 1 from public.saldos_favor where solicitud_id = p_id) then 'saldo a favor' end,
    case when exists (select 1 from public.reutilizaciones where solicitud_id = p_id) then 're-utilización' end);
  if v_uso <> '' then
    raise exception 'No se puede eliminar %: tiene % registrado y se perdería el historial.', s.folio, v_uso;
  end if;

  select nombre into v_cli from public.clientes where id = s.cliente_id;
  select coalesce(jsonb_agg(jsonb_build_object('codigo', producto_codigo, 'cantidad', cantidad, 'precio', precio_unitario) order by id), '[]')
    into v_items from public.solicitud_items where solicitud_id = p_id;

  delete from public.cobranza_restructuras where cuenta_id in (select id from public.cobranza_cuentas where solicitud_id = p_id);
  delete from public.saldo_favor_movimientos where cuenta_id in (select id from public.cobranza_cuentas where solicitud_id = p_id);
  delete from public.cobranza_cuentas where solicitud_id = p_id;
  delete from public.documento_venta_items where documento_id in (select id from public.documentos_venta where solicitud_id = p_id);
  delete from public.documentos_venta where solicitud_id = p_id;
  delete from public.creditos where solicitud_id = p_id;
  delete from public.solicitud_items where solicitud_id = p_id;
  delete from public.solicitudes where id = p_id;

  perform public._bitacora('eliminar_solicitud', 'solicitudes', p_id::text, trim(p_motivo),
    jsonb_build_object('folio', s.folio, 'tipo', s.tipo, 'cliente', v_cli, 'total', s.total,
                       'cancelada_motivo', s.cancelada_motivo, 'renglones', v_items));
  return s.folio;
end $$;
revoke all on function public.eliminar_solicitud(bigint, text) from public, anon;
grant execute on function public.eliminar_solicitud(bigint, text) to authenticated;
