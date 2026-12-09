-- El director elimina solicitudes canceladas (script 28). Correr después de 22_casos_papeleria_pago15.sql.
\set QUIET on
\pset footer off
\echo '================ Eliminar solicitudes canceladas ================'
-- Una factura de prueba: se autoriza (nace la factura) y luego se cancela.
set role authenticated; select pruebas.como('vendedor1') \g /dev/null
select (public.crear_solicitud('factura', 'venta_directa', pruebas.cn('Hospital Antiguo'), null, '[{"codigo":620,"cantidad":1}]', 'PUE', 'G03', '03 Transferencia', false, false, 0)).folio \g /dev/null
reset role;
select max(id) as e1 from public.solicitudes \gset
set role authenticated; select pruebas.como('cobranza') \g /dev/null
select public.aceptar_pedido(:e1) \g /dev/null
reset role;
set role authenticated; select pruebas.como('director') \g /dev/null
select pruebas.rechazo(format('select public.eliminar_solicitud(%s, %L)', :e1, 'prueba'), 'ES1 No se elimina una solicitud que no está cancelada');
select public.cancelar_solicitud(:e1, 'Prueba') \g /dev/null
select pruebas.rechazo(format('select public.eliminar_solicitud(%s, %L)', :e1, ' '), 'ES2 Sin nota no se elimina');
reset role;
set role authenticated; select pruebas.como('gerente') \g /dev/null
select pruebas.rechazo(format('select public.eliminar_solicitud(%s, %L)', :e1, 'prueba'), 'ES3 El gerente no elimina');
reset role;
set role authenticated; select pruebas.como('director') \g /dev/null
select pruebas.ok(public.eliminar_solicitud(:e1, 'Era de prueba') like 'FACT%', 'ES4 El director elimina la solicitud cancelada');
reset role;
select pruebas.ok(not exists (select 1 from public.solicitudes where id = :e1) and not exists (select 1 from public.documentos_venta where solicitud_id = :e1)
  and not exists (select 1 from public.solicitud_items where solicitud_id = :e1), 'ES5 Se borran la solicitud, sus renglones y su factura cancelada');
select pruebas.ok((select count(*) = 1 from public.bitacora where accion = 'eliminar_solicitud' and entidad_id = :e1::text and motivo = 'Era de prueba' and datos ? 'renglones'),
  'ES6 Bitácora guarda la nota y una copia de lo eliminado');
-- Una cancelada con crédito (financiada) también se elimina, con su crédito
set role authenticated; select pruebas.como('vendedor1') \g /dev/null
select (public.crear_solicitud('factura', 'venta_directa', pruebas.cn('Clínica Nueva PM'), null, '[{"codigo":620,"cantidad":30}]', 'PPD', 'G03', '99 Por definir', true, false, 0)).folio \g /dev/null
reset role;
select max(id) as e2 from public.solicitudes \gset
set role authenticated; select pruebas.como('director') \g /dev/null
select public.cancelar_solicitud(:e2, 'Prueba de crédito') \g /dev/null
select pruebas.ok(public.eliminar_solicitud(:e2, 'Prueba') like 'FACT%', 'ES7 Una financiada cancelada se elimina con su crédito');
reset role;
select pruebas.ok(not exists (select 1 from public.creditos where solicitud_id = :e2), 'ES8 Su crédito ya no existe');
