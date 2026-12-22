-- Remisión de contado con pago a 15 días, sin datos fiscales (no lleva script nuevo: usa el 27). Correr después de 28_casos_historial_previo.sql.
\set QUIET on
\pset footer off
\echo '================ Remisión a 15 días sin datos fiscales ================'
reset role;
set role authenticated; select pruebas.como('vendedor1') \g /dev/null
insert into public.clientes (nombre, telefono, direccion) values ('Consultorio Sin RFC', '6692000051', 'Calle Quince 15, Mazatlán');
select pruebas.ok((public.crear_solicitud('remision', 'venta_directa', pruebas.cn('Consultorio Sin RFC'), null, '[{"codigo":620,"cantidad":1}]', 'Contado', null, '99 Por definir', false, false, 0)).folio like 'REM%',
  'R15-1 Cliente sin RFC ni dirección fiscal: la remisión se guarda');
select pruebas.ok((public.pedir_pago_15_dias(pruebas.ult(), true)).pago_15_dias, 'R15-2 La vendedora pide pago a 15 días en la remisión');
reset role;
select max(id) as r15 from public.solicitudes \gset
set role authenticated; select pruebas.como('cobranza') \g /dev/null
select pruebas.ok((public.aceptar_pago_15_dias(:r15, null)).estado = 'autorizada', 'R15-3 Cobranza la acepta sin el pago: pasa a almacén');
reset role;
select pruebas.ok((select c.plazo_dias = 15 and c.total = s.total and s.iva = 0 and d.tipo = 'remision' from public.cobranza_cuentas c
  join public.solicitudes s on s.id = c.solicitud_id join public.documentos_venta d on d.id = c.documento_id where s.id = :r15),
  'R15-4 Nace la cuenta a 15 días ligada a la remisión, sin IVA');
select pruebas.ok((select rfc is null and direccion_fiscal is null and not prospecto from public.clientes where nombre = 'Consultorio Sin RFC'), 'R15-5 Nunca se pidieron datos fiscales y ya es cliente');
set role authenticated; select pruebas.como('almacen') \g /dev/null
select pruebas.ok((public.surtir_solicitud(:r15, null)).estado = 'en_transito', 'R15-6 Almacén la surte');
reset role;
set role authenticated; select pruebas.como('vendedor1') \g /dev/null
select pruebas.rechazo($$select public.crear_solicitud('factura', 'venta_directa', (select id from public.clientes where nombre = 'Prospecto Nuevo HP'), null, '[{"codigo":620,"cantidad":1}]', 'PUE', 'G03', '03 Transferencia', false, false, 0)$$, 'R15-7 La factura sigue pidiendo RFC y dirección fiscal');
reset role;
