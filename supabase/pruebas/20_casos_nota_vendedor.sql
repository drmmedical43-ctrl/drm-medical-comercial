-- Nota de la vendedora (script 25). Correr después de 19_casos_importar_stock.sql.
\set QUIET on
\pset footer off
\echo '================ Nota de la vendedora para cobranza ================'
set role authenticated; select pruebas.como('vendedor1') \g /dev/null
select (public.crear_solicitud('remision', 'venta_directa', pruebas.cn('Prospecto Contado'), null, '[{"codigo":620,"cantidad":1}]', 'Contado', null, 'Efectivo', false, false, 0)).folio \g /dev/null
select pruebas.ok((public.guardar_nota_solicitud(pruebas.ult(), '  Pide 15 días para pagar  ')).nota_vendedor = 'Pide 15 días para pagar', 'NV1 La vendedora deja una nota en su pedido');
reset role;
set role authenticated; select pruebas.como('vendedor2') \g /dev/null
select pruebas.rechazo($$select public.guardar_nota_solicitud(pruebas.ult(), 'otra')$$, 'NV2 Otra vendedora escribe en un pedido ajeno');
reset role;
set role authenticated; select pruebas.como('cobranza') \g /dev/null
select pruebas.ok((select nota_vendedor = 'Pide 15 días para pagar' from public.solicitudes where id = pruebas.ult()), 'NV3 Cobranza ve la nota');
select pruebas.rechazo($$select public.guardar_nota_solicitud(pruebas.ult(), 'cambio')$$, 'NV4 Cobranza cambia la nota de la vendedora');
reset role;
