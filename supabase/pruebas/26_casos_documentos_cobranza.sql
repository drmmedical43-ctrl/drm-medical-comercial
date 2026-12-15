-- Factura con papelería incompleta y Cobranza pide documentos (script 31). Correr después de 25_casos_importar_cartera_clientes.sql.
\set QUIET on
\pset footer off
\echo '================ Cobranza pide documentos a la vendedora ================'
set role authenticated; select pruebas.como('vendedor1') \g /dev/null
insert into public.clientes (nombre, tipo_persona, telefono, direccion, rfc, direccion_fiscal) values
  ('Consultorio Docs PF', 'PF', '6692000031', 'Calle Docs 1, Mazatlán', 'CODP800101AB1', 'Calle Docs 1, Mazatlán');
reset role;
-- La vendedora solo subió 2 documentos
insert into public.cliente_documentos (cliente_id, tipo, storage_path) select pruebas.cn('Consultorio Docs PF'), t::public.tipo_documento, pruebas.cn('Consultorio Docs PF') || '/' || t || '.jpg'
  from unnest(array['ine_frente','ine_reverso']) t;
set role authenticated; select pruebas.como('vendedor1') \g /dev/null
select pruebas.ok((public.crear_solicitud('factura', 'venta_directa', pruebas.cn('Consultorio Docs PF'), null, '[{"codigo":620,"cantidad":1}]', 'PUE', 'G03', '03 Transferencia', false, false, 0)).folio like 'FACT%',
  'DC1 Factura de cliente nuevo con solo 2 documentos: se envía a Cobranza');
reset role;
select max(id) as d1 from public.solicitudes \gset
set role authenticated; select pruebas.como('cobranza') \g /dev/null
select pruebas.ok(public.papeleria_faltante_solicitud(:d1) = 'constancia de situación fiscal, comprobante de domicilio', 'DC2 Cobranza ve qué falta');
select pruebas.rechazo(format('select public.pedir_documentos(%s, %L)', :d1, '  '), 'DC3 Sin nota no se piden documentos');
select pruebas.ok((public.pedir_documentos(:d1, 'La INE no se lee; falta constancia y comprobante')).docs_pedidos_en is not null, 'DC4 Cobranza pide documentos con nota');
reset role;
set role authenticated; select pruebas.como('vendedor1') \g /dev/null
select pruebas.rechazo(format('select public.pedir_documentos(%s, %L)', :d1, 'x'), 'DC5 La vendedora no pide documentos');
select pruebas.ok((select docs_pedidos_nota = 'La INE no se lee; falta constancia y comprobante' and docs_listos_en is null from public.solicitudes where id = :d1),
  'DC6 La vendedora ve la nota de Cobranza en su solicitud');
reset role;
set role authenticated; select pruebas.como('vendedor2') \g /dev/null
select pruebas.rechazo(format('select public.documentos_listos(%s)', :d1), 'DC7 Otra vendedora no marca «Ya los subí»');
reset role;
set role authenticated; select pruebas.como('vendedor1') \g /dev/null
select pruebas.ok((public.documentos_listos(:d1)).docs_listos_en is not null, 'DC8 La vendedora marca «Ya los subí»');
select pruebas.rechazo(format('select public.documentos_listos(%s)', :d1), 'DC9 No se marca dos veces si Cobranza no volvió a pedir');
reset role;
set role authenticated; select pruebas.como('cobranza') \g /dev/null
select pruebas.ok((public.pedir_documentos(:d1, 'Falta el comprobante de domicilio')).docs_listos_en is null, 'DC10 Cobranza puede volver a pedir (se reinicia el aviso)');
reset role;
set role authenticated; select pruebas.como('vendedor1') \g /dev/null
select public.documentos_listos(:d1) \g /dev/null
select pruebas.rechazo(format('select public.documentos_revisados(%s)', :d1), 'DC10b La vendedora no da por buenos sus documentos');
reset role;
set role authenticated; select pruebas.como('cobranza') \g /dev/null
select pruebas.ok((public.documentos_revisados(:d1)).docs_revisados_en is not null, 'DC10c Cobranza marca «Documentos correctos»');
select pruebas.rechazo(format('select public.documentos_revisados(%s)', :d1), 'DC10d No se marca dos veces');
select pruebas.ok((public.aceptar_pedido(:d1)).estado = 'autorizada', 'DC11 Cobranza puede aceptar el pedido aunque haya documentos pendientes');
reset role;
select pruebas.ok((select count(*) = 2 from public.bitacora where accion = 'pedir_documentos' and entidad_id = :d1::text), 'DC12 Cada pedido de documentos queda en bitácora');
set role authenticated; select pruebas.como('director') \g /dev/null
select public.cancelar_solicitud(:d1, 'Prueba') \g /dev/null
reset role;
set role authenticated; select pruebas.como('cobranza') \g /dev/null
select pruebas.rechazo(format('select public.pedir_documentos(%s, %L)', :d1, 'x'), 'DC13 A una solicitud cancelada no se le piden documentos');
reset role;
