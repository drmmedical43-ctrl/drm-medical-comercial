-- Cambiar la forma de pago y dos formas de pago (script 35). Correr después de 29_casos_remision_15_dias.sql.
\set QUIET on
\pset footer off
\echo '================ Cambiar forma de pago y dos formas ================'
reset role;
set role authenticated; select pruebas.como('vendedor1') \g /dev/null
insert into public.clientes (nombre, tipo_persona, telefono, direccion, rfc, direccion_fiscal) values
  ('Hospital Cambia Pago', 'PF', '6692000061', 'Calle Pago 1, Mazatlán', 'HCPA800101AB1', 'Calle Pago 1, Mazatlán');
select id as cr from public.crear_solicitud('remision', 'venta_directa', pruebas.cn('Consultorio Sin RFC'), null, '[{"codigo":620,"cantidad":2}]', 'Contado', null, '01 Efectivo', false, false, 0) \gset
select pruebas.ok((select forma_pago = '01 Efectivo' and forma_pago_2 = '03 Transferencia' and monto_forma_2 = 300 and pago_modificado_en is null from public.guardar_formas_pago(:cr, '01 Efectivo', '03 Transferencia', 300)),
  'CP1 Remisión nueva con dos formas de pago: efectivo y $300 en transferencia');
select pruebas.rechazo(format('select public.cambiar_pago_solicitud(%s, ''contado'', null, ''01 Efectivo'', ''01 Efectivo'', 10)', :cr), 'CP2 Dos formas iguales');
select pruebas.rechazo(format('select public.cambiar_pago_solicitud(%s, ''contado'', null, ''01 Efectivo'', ''03 Transferencia'', 999999)', :cr), 'CP3 El importe pasa del total');
select pruebas.ok((select pago_15_dias and forma_pago = '03 Transferencia' and forma_pago_2 is null and monto_forma_2 is null and metodo_pago = 'Contado' and pago_modificado_en is not null
  from public.cambiar_pago_solicitud(:cr, '15_dias', null, '03 Transferencia')), 'CP4 Remisión: de contado a 15 días y con una sola forma');
select pruebas.rechazo(format('select public.cambiar_pago_solicitud(%s, ''credito'', null, ''03 Transferencia'')', :cr), 'CP5 La remisión no pasa a crédito');
select pruebas.ok((select not pago_15_dias from public.cambiar_pago_solicitud(:cr, 'contado', null, '03 Transferencia')), 'CP6 Regresa a contado normal');
reset role; set role authenticated; select pruebas.como('vendedor2') \g /dev/null
select pruebas.rechazo(format('select public.cambiar_pago_solicitud(%s, ''contado'', null, ''01 Efectivo'')', :cr), 'CP7 Otra vendedora no lo cambia');
reset role; set role authenticated; select pruebas.como('vendedor1') \g /dev/null
select id as cf from public.crear_solicitud('factura', 'venta_directa', pruebas.cn('Hospital Cambia Pago'), null, '[{"codigo":620,"cantidad":60}]', 'PUE', 'G03', '03 Transferencia', false, false, 0) \gset
select pruebas.ok((select con_credito and con_anticipo and anticipo = 5000 and monto_financiado = total - 5000 from public.cambiar_pago_solicitud(:cf, 'credito', 'PPD', '99 Por definir', null, null, 5000)), 'CP8 Factura: de contado a crédito con anticipo de $5,000');
select pruebas.ok((select c.estado = 'en_revision' and c.monto_financiado = s.total - 5000 from public.creditos c join public.solicitudes s on s.id = c.solicitud_id where s.id = :cf), 'CP9 Nace el crédito en revisión por lo financiado');
select public.cambiar_pago_solicitud(:cf, 'credito', 'PPD', '99 Por definir', null, null, 6000) \g /dev/null
select pruebas.ok((select count(*) = 1 and min(c.monto_financiado) = min(s.total) - 6000 from public.creditos c join public.solicitudes s on s.id = c.solicitud_id where s.id = :cf), 'CP10 En revisión: cambiar el anticipo recalcula el crédito');
select pruebas.rechazo(format('select public.cambiar_pago_solicitud(%s, ''credito'', ''PPD'', ''99 Por definir'', null, null, 9999999)', :cf), 'CP11 Anticipo mayor al total');
reset role;
update public.solicitudes set creado_en = now() - interval '9 days' where id = :cf;
select id as crid from public.creditos where solicitud_id = :cf \gset
set role authenticated; select pruebas.como('cobranza') \g /dev/null
select public.decidir_credito(:crid, 'no_aceptado', null, 'Sin historial') \g /dev/null
reset role; set role authenticated; select pruebas.como('vendedor1') \g /dev/null
select pruebas.rechazo(format('select public.cambiar_pago_solicitud(%s, ''credito'', ''PPD'', ''99 Por definir'', null, null, 8000)', :cf), 'CP12 Crédito ya decidido: no se cambia el anticipo para volver a pedirlo');
select pruebas.ok((select not con_credito and anticipo = 0 and forma_pago_2 = '01 Efectivo' from public.cambiar_pago_solicitud(:cf, 'contado', 'PUE', '03 Transferencia', '01 Efectivo', 1000)), 'CP13 Crédito no aceptado: pasa a contado con dos formas de pago');
select public.cancelar_pedidos_vencidos() \g /dev/null
select pruebas.ok((select estado = 'pendiente' and public.es_contado(id) from public.solicitudes where id = :cf), 'CP14 Tiene su semana completa para pagar (no se cancela al cambiar)');
reset role;
select pruebas.ok((select datos->'credito_anterior'->>'estado' = 'no_aceptado' from (select to_jsonb(b) as f from public.bitacora b where accion = 'cambio_pago' and entidad_id = :cf::text order by id desc limit 1) x, lateral (select coalesce(f->'detalle', f->'datos') as datos) y), 'CP15 Bitácora guarda el crédito que tenía');
set role authenticated; select pruebas.como('cobranza') \g /dev/null
select pruebas.ok((public.aceptar_pedido(:cf, 'Pagó')).estado = 'autorizada', 'CP16 Cobranza lo acepta al recibir el pago');
reset role; set role authenticated; select pruebas.como('vendedor1') \g /dev/null
select pruebas.rechazo(format('select public.cambiar_pago_solicitud(%s, ''15_dias'', ''PUE'', ''01 Efectivo'')', :cf), 'CP17 Ya aceptada: no se cambia');
reset role;
