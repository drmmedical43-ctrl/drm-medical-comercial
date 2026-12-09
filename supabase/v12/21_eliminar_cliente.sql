-- =====================================================================
-- DRM Medical v12 · Script 21 · El director elimina clientes (con nota en bitácora)
--   Pedido del usuario (2026-12-09): poder borrar clientes de prueba o capturados por error, dejando el motivo.
--   Solo se borra un cliente SIN operación: si tiene solicitudes, facturas/remisiones, créditos, cuentas, saldos a favor
--   o rentas, la base lo impide (se perdería el historial de ventas y cobranza).
--   Se borran con él sus cotizaciones y su expediente. La bitácora guarda una copia de los datos del cliente.
-- Correr después del 20. Se puede volver a correr sin error.
-- =====================================================================
alter table public.bitacora drop constraint if exists bitacora_accion_check;
alter table public.bitacora add constraint bitacora_accion_check check (accion in (
  'decision_credito', 'autorizacion_especial', 'reutilizar', 'restructura', 'cambio_precio',
  'alta_usuario', 'baja_usuario', 'cambio_usuario', 'regreso_incompleto_renta',
  'cubrir_monto_menor', 'saldo_a_favor', 'uso_saldo_favor', 'equipo_liberado', 'renta_cancelada',
  'tarifa_renta', 'renta_importe_distinto', 'eliminar_cliente'));

-- Devuelve las rutas del expediente para que la app borre los archivos del bucket.
create or replace function public.eliminar_cliente(p_id bigint, p_motivo text)
returns text[] language plpgsql security definer set search_path = '' as $$
declare c public.clientes; v_rutas text[]; v_cots jsonb; v_uso text;
begin
  if public.mi_rol() is distinct from 'director' then raise exception 'Solo el director elimina clientes.'; end if;
  if coalesce(trim(p_motivo), '') = '' then raise exception 'Escribe la nota de por qué se elimina el cliente.'; end if;
  select * into c from public.clientes where id = p_id for update;
  if not found then raise exception 'Cliente no encontrado.'; end if;

  v_uso := concat_ws(', ',
    case when exists (select 1 from public.solicitudes where cliente_id = p_id) then 'solicitudes' end,
    case when exists (select 1 from public.documentos_venta where cliente_id = p_id) then 'facturas o remisiones' end,
    case when exists (select 1 from public.creditos where cliente_id = p_id) then 'créditos' end,
    case when exists (select 1 from public.cobranza_cuentas where cliente_id = p_id) then 'cuentas por cobrar' end,
    case when exists (select 1 from public.saldos_favor where cliente_id = p_id) then 'saldo a favor' end,
    case when exists (select 1 from public.rentas where cliente_id = p_id) then 'rentas' end);
  if v_uso <> '' then
    raise exception 'No se puede eliminar: % tiene % registradas y se perdería el historial de ventas y cobranza.', c.nombre, v_uso;
  end if;

  select coalesce(array_agg(storage_path), '{}') into v_rutas from public.cliente_documentos where cliente_id = p_id;
  select coalesce(jsonb_agg(jsonb_build_object('folio', folio, 'estado', estado, 'total', total)), '[]') into v_cots
    from public.cotizaciones where cliente_id = p_id;

  perform public._bitacora('eliminar_cliente', 'clientes', p_id::text, trim(p_motivo),
    jsonb_build_object('cliente', to_jsonb(c), 'cotizaciones', v_cots, 'documentos', to_jsonb(v_rutas)));
  delete from public.cliente_documentos where cliente_id = p_id;
  delete from public.cotizaciones where cliente_id = p_id;      -- sus renglones se borran en cascada
  delete from public.clientes where id = p_id;
  return v_rutas;
end $$;
revoke all on function public.eliminar_cliente(bigint, text) from public, anon;
grant execute on function public.eliminar_cliente(bigint, text) to authenticated;

-- El director puede borrar del bucket los archivos de un cliente que ya no existe (los que devolvió eliminar_cliente).
drop policy if exists expediente_del on storage.objects;
create policy expediente_del on storage.objects for delete to authenticated
  using (bucket_id = 'expediente' and public.mi_rol() = 'director'
         and not exists (select 1 from public.clientes c where c.id::text = (storage.foldername(name))[1]));
