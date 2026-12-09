-- Envío de cotización por correo (script 26). Correr después de 20_casos_nota_vendedor.sql.
\set QUIET on
\pset footer off
\echo '================ Envío de cotización por correo ================'
create or replace function pruebas.cot_de(p_usuario text) returns bigint language sql security definer as $$
  select max(c.id) from public.cotizaciones c where c.vendedor_id = pruebas.uid(p_usuario) and c.estado <> 'cancelada' $$;
grant usage on schema pruebas to service_role;
grant execute on all functions in schema pruebas to authenticated, service_role;
update public.clientes set correo = 'compras@hospital.mx' where id = (select cliente_id from public.cotizaciones where id = pruebas.cot_de('vendedor1'));

set role service_role;
select pruebas.ok((public.datos_envio_cotizacion(pruebas.uid('vendedor1'), pruebas.cot_de('vendedor1')))->>'correo' = 'compras@hospital.mx'
  and jsonb_array_length(public.datos_envio_cotizacion(pruebas.uid('vendedor1'), pruebas.cot_de('vendedor1'))->'productos') > 0,
  'EC1 La función lee folio, correo y productos de la cotización guardada');
select pruebas.rechazo($$select public.datos_envio_cotizacion(pruebas.uid('vendedor2'), pruebas.cot_de('vendedor1'))$$, 'EC2 Otra vendedora envía una cotización ajena');
select pruebas.ok((public.datos_envio_cotizacion(pruebas.uid('director'), pruebas.cot_de('vendedor1'))) is not null, 'EC3 El director puede enviarla');
select public.registrar_envio_cotizacion(pruebas.uid('vendedor1'), pruebas.cot_de('vendedor1'), 'Compras@Hospital.mx', false, 'Modo prueba: solo se puede enviar a yo@gmail.com.', '{"modo":"prueba"}');
select public.registrar_envio_cotizacion(pruebas.uid('vendedor1'), pruebas.cot_de('vendedor1'), 'yo@gmail.com', true, 'Resend id abc', '{"modo":"prueba","resend_id":"abc"}');
reset role;
select pruebas.ok((select count(*) = 2 and bool_and(usuario_id = pruebas.uid('vendedor1')) and bool_and(fecha is not null)
  and count(*) filter (where datos->>'resultado' = 'exito') = 1 and count(*) filter (where datos->>'resultado' = 'error') = 1
  and bool_or(datos->>'correo' = 'compras@hospital.mx')
  from public.bitacora where accion = 'envio_correo_cotizacion' and entidad_id = pruebas.cot_de('vendedor1')::text),
  'EC4 Bitácora guarda quién, a qué correo, fecha y hora, y éxito o error');

set role authenticated; select pruebas.como('vendedor1') \g /dev/null
select pruebas.rechazo($$select public.registrar_envio_cotizacion(pruebas.uid('vendedor1'), pruebas.cot_de('vendedor1'), 'x@x.mx', true, 'falso')$$, 'EC5 La app no puede escribir envíos falsos en bitácora');
select pruebas.rechazo($$select public.datos_envio_cotizacion(pruebas.uid('vendedor1'), pruebas.cot_de('vendedor1'))$$, 'EC6 La app no llama la función del servidor');
select pruebas.ok((select count(*) = 2 from public.envios_cotizacion(pruebas.cot_de('vendedor1'))), 'EC7 La vendedora ve el historial de envíos de su cotización');
reset role;
set role authenticated; select pruebas.como('vendedor2') \g /dev/null
select pruebas.ok((select count(*) = 0 from public.envios_cotizacion(pruebas.cot_de('vendedor1'))), 'EC8 Otra vendedora no ve los envíos ajenos');
reset role;
