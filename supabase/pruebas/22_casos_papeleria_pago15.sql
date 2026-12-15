-- Papelería al facturar a un cliente nuevo y pago a 15 días (script 27). Correr después de 21_casos_envio_correo.sql.
\set QUIET on
\pset footer off
\echo '================ Papelería al facturar y pago a 15 días ================'
set role authenticated; select pruebas.como('vendedor1') \g /dev/null
insert into public.clientes (nombre, tipo_persona, telefono, direccion, rfc, direccion_fiscal) values
  ('Clínica Nueva PM', 'PM', '6692000001', 'Av. Nueva 1, Mazatlán', 'CNP800101AB1', 'Av. Nueva 1, Mazatlán');
select pruebas.ok((public.crear_solicitud('factura', 'venta_directa', pruebas.cn('Clínica Nueva PM'), null, '[{"codigo":620,"cantidad":1}]', 'PUE', 'G03', '03 Transferencia', false, false, 0)).folio like 'FACT%',
  'PP1 Cliente nuevo sin papelería: la factura igual se envía a Cobranza (script 31)');
select pruebas.ok(public.papeleria_faltante_solicitud(pruebas.ult()) = 'INE (frente), INE (reverso), constancia de situación fiscal, comprobante de domicilio, acta constitutiva',
  'PP1b Cobranza ve qué papelería falta (persona moral: INE, constancia, comprobante y acta)');
select pruebas.ok((public.crear_solicitud('remision', 'venta_directa', pruebas.cn('Clínica Nueva PM'), null, '[{"codigo":620,"cantidad":1}]', null, null, '01 Efectivo', false, false, 0)).folio like 'REM%',
  'PP2 La remisión de contado no pide papelería');
reset role;
insert into public.cliente_documentos (cliente_id, tipo, storage_path) select pruebas.cn('Clínica Nueva PM'), t::public.tipo_documento, pruebas.cn('Clínica Nueva PM') || '/' || t || '.jpg'
  from unnest(array['ine_frente','ine_reverso','constancia_fiscal','comprobante_domicilio']) t;
set role authenticated; select pruebas.como('vendedor1') \g /dev/null
select pruebas.ok(public.papeleria_faltante_solicitud(pruebas.ult()) = 'acta constitutiva',
  'PP3 Persona moral sin acta constitutiva: sigue faltando');
reset role;
insert into public.cliente_documentos (cliente_id, tipo, storage_path) values (pruebas.cn('Clínica Nueva PM'), 'acta_constitutiva', pruebas.cn('Clínica Nueva PM') || '/acta.jpg');
set role authenticated; select pruebas.como('vendedor1') \g /dev/null
select pruebas.ok((public.crear_solicitud('factura', 'venta_directa', pruebas.cn('Clínica Nueva PM'), null, '[{"codigo":620,"cantidad":2}]', 'PPD', 'G03', '99 Por definir', false, false, 0)).folio like 'FACT%',
  'PP4 Con la papelería completa ya se factura');
select pruebas.ok((public.pedir_pago_15_dias(pruebas.ult(), true)).pago_15_dias, 'P15-1 La vendedora pide pago a 15 días');
reset role;
select max(id) as p15 from public.solicitudes \gset
set role authenticated; select pruebas.como('vendedor2') \g /dev/null
select pruebas.rechazo(format('select public.pedir_pago_15_dias(%s, false)', :p15), 'P15-2 Otra vendedora lo cambia');
reset role;
set role authenticated; select pruebas.como('vendedor1') \g /dev/null
select pruebas.rechazo(format('select public.aceptar_pago_15_dias(%s)', :p15), 'P15-3 La vendedora se lo autoriza ella misma');
reset role;
set role authenticated; select pruebas.como('cobranza') \g /dev/null
select pruebas.ok((public.aceptar_pago_15_dias(:p15, 'Cliente de confianza')).estado = 'autorizada', 'P15-4 Cobranza lo acepta sin el pago: pasa a almacén');
reset role;
select pruebas.ok((select plazo_dias = 15 and total > 0 and anticipo = 0 from public.cobranza_cuentas where solicitud_id = :p15), 'P15-5 Se abre la cuenta a 15 días en Cobranza');
select pruebas.ok((select prospecto = false from public.clientes where id = pruebas.cn('Clínica Nueva PM')), 'P15-6 El prospecto ya es cliente');
select pruebas.ok((select count(*) = 1 from public.bitacora where accion = 'pago_15_dias' and entidad_id = :p15::text), 'P15-7 Queda en bitácora quién lo autorizó');
-- Cliente que ya estaba en la base (no prospecto) sin papelería completa: no se le pide nada, se usa lo que haya
alter table public.clientes disable trigger clientes_prospecto;
insert into public.clientes (nombre, tipo_persona, telefono, direccion, rfc, direccion_fiscal, vendedor_id, prospecto) values
  ('Hospital Antiguo', 'PF', '6692000002', 'Calle Vieja 2, Mazatlán', 'HAAN800101AB1', 'Calle Vieja 2, Mazatlán', pruebas.uid('vendedor1'), false);
alter table public.clientes enable trigger clientes_prospecto;
set role authenticated; select pruebas.como('vendedor1') \g /dev/null
select pruebas.ok((public.crear_solicitud('factura', 'venta_directa', pruebas.cn('Hospital Antiguo'), null, '[{"codigo":620,"cantidad":1}]', 'PUE', 'G03', '03 Transferencia', false, false, 0)).folio like 'FACT%',
  'PP5 Cliente que ya estaba en la base: factura sin volver a pedir papelería');
select (public.crear_solicitud('factura', 'venta_directa', pruebas.cn('Clínica Nueva PM'), null, '[{"codigo":620,"cantidad":30}]', 'PPD', 'G03', '99 Por definir', true, false, 0)).folio \g /dev/null
reset role;
select max(id) as fin from public.solicitudes \gset
set role authenticated; select pruebas.como('vendedor1') \g /dev/null
select pruebas.rechazo(format('select public.pedir_pago_15_dias(%s, true)', :fin), 'P15-8 Un pedido financiado no lleva pago a 15 días');
reset role;
