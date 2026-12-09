-- El director elimina cotizaciones (script 29). Correr después de 23_casos_eliminar_solicitud.sql.
\set QUIET on
\pset footer off
\echo '================ Eliminar cotizaciones ================'
set role authenticated; select pruebas.como('vendedor1') \g /dev/null
select (public.guardar_cotizacion(null, pruebas.cn('Hospital Antiguo'), true, '[{"codigo":620,"cantidad":3,"precio_aplicado":400}]', 'confirmada')).folio \g /dev/null
reset role;
select max(id) as c1 from public.cotizaciones \gset
set role authenticated; select pruebas.como('vendedor1') \g /dev/null
select pruebas.rechazo(format('select public.eliminar_cotizacion(%s, %L)', :c1, 'prueba'), 'EC-1 La vendedora no elimina');
reset role;
set role authenticated; select pruebas.como('director') \g /dev/null
select pruebas.rechazo(format('select public.eliminar_cotizacion(%s, %L)', :c1, ''), 'EC-2 Sin nota no se elimina');
select pruebas.ok(public.eliminar_cotizacion(:c1, 'Prueba') like 'COT%', 'EC-3 El director elimina una cotización confirmada');
reset role;
select pruebas.ok(not exists (select 1 from public.cotizaciones where id = :c1) and not exists (select 1 from public.cotizacion_items where cotizacion_id = :c1)
  and exists (select 1 from public.bitacora where accion = 'eliminar_cotizacion' and entidad_id = :c1::text and datos ? 'renglones'),
  'EC-4 Se borran sus renglones y queda copia en bitácora');
-- Con solicitud: primero hay que eliminar la solicitud
set role authenticated; select pruebas.como('vendedor1') \g /dev/null
select (public.guardar_cotizacion(null, pruebas.cn('Hospital Antiguo'), true, '[{"codigo":620,"cantidad":1,"precio_aplicado":400}]', 'confirmada')).folio \g /dev/null
reset role;
select max(id) as c2 from public.cotizaciones \gset
set role authenticated; select pruebas.como('vendedor1') \g /dev/null
select (public.crear_solicitud('factura', 'venta_directa', pruebas.cn('Hospital Antiguo'), :c2, '[{"codigo":620,"cantidad":1}]', 'PUE', 'G03', '03 Transferencia', false, false, 0)).folio \g /dev/null
reset role;
select max(id) as s2 from public.solicitudes \gset
set role authenticated; select pruebas.como('director') \g /dev/null
select pruebas.rechazo(format('select public.eliminar_cotizacion(%s, %L)', :c2, 'prueba'), 'EC-5 Con solicitud no se elimina (primero la solicitud)');
select public.cancelar_solicitud(:s2, 'Prueba') \g /dev/null
select public.eliminar_solicitud(:s2, 'Prueba') \g /dev/null
select pruebas.ok(public.eliminar_cotizacion(:c2, 'Prueba') like 'COT%', 'EC-6 Eliminada la solicitud, ya se elimina la cotización');
reset role;
