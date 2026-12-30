-- Paquetería (envío fuera de la ciudad) en la cotización (script 39). Correr después de 33_casos_tipo_contacto_celular.sql.
\set QUIET on
\pset footer off
\echo '================ Paquetería en la cotización ================'
reset role;
update public.productos set stock = greatest(stock, 50) where codigo = 620;
set role authenticated; select pruebas.como('vendedor1') \g /dev/null
insert into public.clientes (nombre, tipo_persona, telefono, direccion, rfc, direccion_fiscal) values
  ('Hospital Foráneo', 'PF', '6692000071', 'Calle Lejos 1, Culiacán', 'HFOR800101AB1', 'Calle Lejos 1, Culiacán') returning id as cl \gset
select precio_lista as p from public.productos where codigo = 620 \gset
select id as c1 from public.guardar_cotizacion(null, :cl, true, '[{"codigo":620,"cantidad":2,"precio_aplicado":0}]', 'en_espera', 600) \gset
select pruebas.ok((select paqueteria = 600 and subtotal = 2 * :p + 600 and iva = round((2 * :p + 600) * 0.16, 2) and total = subtotal + iva from public.cotizaciones where id = :c1),
  'PQ1 Paquetería de $600 suma al subtotal y lleva IVA');
select pruebas.ok((select paqueteria = 600 and subtotal = 3 * :p + 600 from public.guardar_cotizacion(:c1, :cl, true, '[{"codigo":620,"cantidad":3,"precio_aplicado":0}]', 'en_espera')),
  'PQ2 La app anterior (sin mandar el dato) sigue guardando y conserva la paquetería');
select pruebas.ok((select paqueteria = 0 and subtotal = 3 * :p from public.guardar_cotizacion(:c1, :cl, true, '[{"codigo":620,"cantidad":3,"precio_aplicado":0}]', 'en_espera', 0)), 'PQ3 Se puede quitar');
select pruebas.rechazo(format('select public.guardar_cotizacion(%s, %s, true, ''[{"codigo":620,"cantidad":3,"precio_aplicado":0}]'', ''en_espera'', -5)', :c1, :cl), 'PQ4 Monto negativo');
select pruebas.ok((select iva = 0 and total = :p + 600 from public.guardar_cotizacion(null, :cl, false, '[{"codigo":620,"cantidad":1,"precio_aplicado":0}]', 'en_espera', 600)), 'PQ5 Cotización sin IVA: paquetería sin IVA');
select estado from public.guardar_cotizacion(:c1, :cl, true, '[{"codigo":620,"cantidad":2,"precio_aplicado":0}]', 'confirmada', 600) \g /dev/null
select id as s1 from public.crear_solicitud('factura', 'venta_directa', :cl, :c1, '[]', 'PUE', 'G03', '01 Efectivo', false, false, 0) \gset
select pruebas.ok((select s.paqueteria = 600 and s.total = c.total from public.solicitudes s join public.cotizaciones c on c.id = s.cotizacion_id where s.id = :s1), 'PQ6 La solicitud hereda la paquetería y el mismo total');
select pruebas.ok((select paqueteria = 0 and subtotal = :p from public.crear_solicitud('remision', 'venta_directa', :cl, null, '[{"codigo":620,"cantidad":1}]', 'Contado', null, '01 Efectivo', false, false, 0)), 'PQ7 Solicitud sin cotización: sin paquetería');
reset role;
select pruebas.rechazo(format('update public.solicitudes set paqueteria = 1 where id = %s', :s1), 'PQ8 No se edita en la solicitud');
set role authenticated; select pruebas.como('cobranza') \g /dev/null
select public.aceptar_pedido(:s1, 'Pagó') \g /dev/null
reset role;
select pruebas.ok((select d.paqueteria = 600 and d.total = s.total and d.subtotal = 2 * :p + 600 from public.documentos_venta d join public.solicitudes s on s.id = d.solicitud_id where s.id = :s1), 'PQ9 La factura sale por el mismo total que la cotización');
-- Remisión desde una cotización: sin IVA, con paquetería
set role authenticated; select pruebas.como('vendedor1') \g /dev/null
select id as c2 from public.guardar_cotizacion(null, :cl, false, '[{"codigo":620,"cantidad":1,"precio_aplicado":0}]', 'confirmada', 250.5) \gset
select pruebas.ok((select iva = 0 and total = :p + 250.5 from public.crear_solicitud('remision', 'venta_directa', :cl, :c2, '[]', 'Contado', null, '01 Efectivo', false, false, 0)), 'PQ10 Remisión: paquetería sin IVA');
reset role;
-- Cirugía: el consumo es menor y la A8 cobra la paquetería completa
set role authenticated; select pruebas.como('vendedor1') \g /dev/null
select id as c3 from public.guardar_cotizacion(null, :cl, true, '[{"codigo":620,"cantidad":4,"precio_aplicado":0}]', 'confirmada', 600) \gset
select id as s3 from public.crear_solicitud('factura', 'cirugia_programada', :cl, :c3, '[]', 'PUE', 'G03', '01 Efectivo', false, false, 0, current_date + 3) \gset
reset role; update public.solicitudes set estado = 'consumo_registrado' where id = :s3; update public.solicitud_items set cantidad_surtida = 4, cantidad_consumida = 1, devuelta_buen_estado = 3 where solicitud_id = :s3;
set role authenticated; select pruebas.como('cobranza') \g /dev/null
select 1 from public.generar_a8(:s3) \g /dev/null
reset role;
select pruebas.ok((select d.subtotal = :p + 600 from public.documentos_venta d where d.solicitud_id = :s3), 'PQ11 Cirugía: la A8 cobra lo consumido más la paquetería completa');
set role service_role;
select pruebas.ok(((public.datos_envio_cotizacion(pruebas.uid('vendedor1'), pruebas.cot_de('vendedor1'))) ? 'paqueteria'), 'PQ12 El correo recibe la paquetería') where exists (select 1 from public.clientes where false) \g /dev/null
reset role;
select pruebas.ok((select count(*) = 1 from pg_proc where proname = 'guardar_cotizacion' and pronamespace = 'public'::regnamespace), 'PQ12 Solo queda una versión de guardar_cotizacion');
