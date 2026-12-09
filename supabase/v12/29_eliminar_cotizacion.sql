-- =====================================================================
-- DRM Medical v12 · Script 29 · El director elimina cotizaciones (con nota en bitácora)
--   Pedido del usuario (2026-12-09): una cotización confirmada ya no se corrige; para pruebas o errores,
--   el director la puede eliminar (en cualquier estado) y volver a hacerla.
--   Si ya tiene una solicitud, la base lo impide: primero se cancela y elimina la solicitud (script 28).
--   La bitácora guarda la nota y una copia (folio, cliente, estado, total, renglones).
-- Correr después del 28. Se puede volver a correr sin error.
-- =====================================================================
alter table public.bitacora drop constraint if exists bitacora_accion_check;
alter table public.bitacora add constraint bitacora_accion_check check (accion in (
  'decision_credito', 'autorizacion_especial', 'reutilizar', 'restructura', 'cambio_precio',
  'alta_usuario', 'baja_usuario', 'cambio_usuario', 'regreso_incompleto_renta',
  'cubrir_monto_menor', 'saldo_a_favor', 'uso_saldo_favor', 'equipo_liberado', 'renta_cancelada',
  'tarifa_renta', 'renta_importe_distinto', 'eliminar_cliente', 'reasignar_clientes',
  'envio_correo_cotizacion', 'pago_15_dias', 'eliminar_solicitud', 'eliminar_cotizacion'));

create or replace function public.eliminar_cotizacion(p_id bigint, p_motivo text)
returns text language plpgsql security definer set search_path = '' as $$
declare c public.cotizaciones; v_cli text; v_items jsonb; v_sol text;
begin
  if public.mi_rol() is distinct from 'director' then raise exception 'Solo el director elimina cotizaciones.'; end if;
  if coalesce(trim(p_motivo), '') = '' then raise exception 'Escribe la nota de por qué se elimina.'; end if;
  select * into c from public.cotizaciones where id = p_id for update;
  if not found then raise exception 'Cotización no encontrada.'; end if;
  select string_agg(folio || ' (' || estado || ')', ', ') into v_sol from public.solicitudes where cotizacion_id = p_id;
  if v_sol is not null then
    raise exception 'No se puede eliminar %: ya tiene la solicitud %. Primero cancela y elimina la solicitud.', c.folio, v_sol;
  end if;
  select nombre into v_cli from public.clientes where id = c.cliente_id;
  select coalesce(jsonb_agg(jsonb_build_object('codigo', producto_codigo, 'cantidad', cantidad, 'precio', precio_aplicado) order by id), '[]')
    into v_items from public.cotizacion_items where cotizacion_id = p_id;
  delete from public.cotizaciones where id = p_id;      -- sus renglones se borran en cascada
  perform public._bitacora('eliminar_cotizacion', 'cotizaciones', p_id::text, trim(p_motivo),
    jsonb_build_object('folio', c.folio, 'cliente', v_cli, 'estado', c.estado, 'total', c.total, 'renglones', v_items));
  return c.folio;
end $$;
revoke all on function public.eliminar_cotizacion(bigint, text) from public, anon;
grant execute on function public.eliminar_cotizacion(bigint, text) to authenticated;
