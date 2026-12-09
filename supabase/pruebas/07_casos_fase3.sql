-- Casos de la Fase 3. Correr después de 05_datos_fase2.sql y 06_casos_fase2.sql (usa su catálogo, clientes y papelería).
\set QUIET on
\pset footer off
insert into auth.users (id, email) values ('00000000-0000-0000-0000-0000000000f1','entrega@prueba.mx');
update public.perfiles set rol = 'entrega', activo = true where usuario = 'entrega';
create or replace function pruebas.como(p_usuario text) returns void language plpgsql security definer as $$
begin perform set_config('request.jwt.claim.sub', (select id::text from public.perfiles where usuario = p_usuario), false); end $$;
create or replace function pruebas.cli(p_tp text) returns bigint language sql as $$ select id from public.clientes where tipo_persona is not distinct from p_tp order by id limit 1 $$;
-- Desde el script 22 los pedidos de contado los acepta Cobranza: este ayudante de prueba autoriza como Cobranza
-- si la solicitud es de contado (las reglas de quién autoriza se prueban en 17_casos_prospectos_contado.sql).
create or replace function pruebas.autorizar(p_id bigint) returns public.solicitudes language plpgsql as $$
declare quien text := current_setting('request.jwt.claim.sub', true); r public.solicitudes;
begin
  if public.es_contado(p_id) then perform set_config('request.jwt.claim.sub', (select id::text from public.perfiles where usuario = 'cobranza'), false); end if;
  r := public.autorizar_solicitud(p_id);
  perform set_config('request.jwt.claim.sub', quien, false);
  return r;
end $$;
grant execute on all functions in schema pruebas to authenticated;

\echo '================ Preparación: existencias (almacén) ================'
set role authenticated; select pruebas.como('almacen') \g /dev/null
select codigo, (public.ajustar_stock(codigo, 50, 5, 'Inventario inicial de prueba')).stock from unnest(array[2,102,176,620,210]) codigo;
reset role;

\echo '================ R1: precio heredado y congelado ================'
set role authenticated; select pruebas.como('vendedor1') \g /dev/null
select public.guardar_cotizacion(null, pruebas.cli('PF'), true, '[{"codigo":620,"cantidad":2,"precio_aplicado":360}]', 'confirmada') \g /dev/null
select s.folio, s.subtotal, s.iva, s.total from public.crear_solicitud('factura','venta_directa', pruebas.cli('PF'), (select max(id) from public.cotizaciones), null,
  'PUE','G03 Gastos en general','03 Transferencia', false, false, 0) s;
select i.producto_codigo, i.cantidad, i.precio_unitario, i.precio_origen, i.precio_lista_ref, i.descuento_heredado_pct, i.cotizacion_item_id is not null as liga_cotizacion
  from public.solicitud_items i where solicitud_id = (select max(id) from public.solicitudes);
select pruebas.ok((select folio = 'FACT-0001' and subtotal = 720 and iva = 115.20 and total = 835.20 from public.solicitudes order by id desc limit 1), 'R1-1 Desde cotización 2 × 620 a $360: $720 + $115.20 = $835.20 (FACT-0001)');
select s.folio, s.subtotal, s.iva, s.total from public.crear_solicitud('factura','venta_directa', pruebas.cli('PF'), null, '[{"codigo":620,"cantidad":2}]',
  'PUE','G03 Gastos en general','03 Transferencia', false, false, 0) s;
select pruebas.ok((select folio = 'FACT-0002' and subtotal = 800 and iva = 128 and total = 928 and (select precio_origen from public.solicitud_items where solicitud_id = s.id) = 'lista' from public.solicitudes s order by id desc limit 1), 'R1-2 Sin cotización toma lista $400: $800 + $128 = $928 (FACT-0002)');
select pruebas.rechazo($$update public.solicitud_items set precio_unitario = 300 where solicitud_id = (select max(id) from public.solicitudes)$$, 'R1-3a Vendedor edita el precio de un renglón');
select pruebas.rechazo($$select public.crear_solicitud('factura','venta_directa', pruebas.cli('PF'), (select max(id) from public.cotizaciones), null, 'PUE', null, null, false, false, 0)$$, 'R1-3b Segunda solicitud de la misma cotización');
reset role;
select pruebas.rechazo($$update public.solicitud_items set precio_unitario = 300 where solicitud_id = (select max(id) from public.solicitudes)$$, 'R1-3c Editar precio aun como administrador de la base');

\echo '================ Venta directa: autorizar → factura → surtir → entregar con foto ================'
set role authenticated; select pruebas.como('vendedor1') \g /dev/null
select pruebas.rechazo($$select public.autorizar_solicitud((select id from public.solicitudes where folio = 'FACT-0002'))$$, 'V0 El vendedor autoriza su propia solicitud');
reset role;
set role authenticated; select pruebas.como('gerente') \g /dev/null
select d.folio, d.tipo, d.subtotal, d.iva, d.total, d.contpaqi_folio, d.contpaqi_uuid
  from pruebas.autorizar((select id from public.solicitudes where folio = 'FACT-0002')) s join public.documentos_venta d on d.solicitud_id = s.id;
select pruebas.ok((select total = 928 and contpaqi_folio is null and contpaqi_uuid is null from public.documentos_venta where folio = 'FACT-0002'), 'V1 Factura FACT-0002 por $928, folio interno igual a la solicitud y CONTPAQi en nulo');
reset role;
set role authenticated; select pruebas.como('almacen') \g /dev/null
select pruebas.rechazo($$select public.surtir_solicitud((select id from public.solicitudes where folio = 'FACT-0001'))$$, 'V2 Surtir una solicitud no autorizada');
select (public.surtir_solicitud((select id from public.solicitudes where folio = 'FACT-0002'))).estado as envio;
select pruebas.ok((select stock from public.productos where codigo = 620) = 48, 'V3 Surtir descuenta stock (620: 50 → 48)');
reset role;
set role authenticated; select pruebas.como('entrega') \g /dev/null
select pruebas.rechazo($$select public.marcar_entregado((select id from public.envios order by id desc limit 1), '')$$, 'V4 Entregar sin foto');
select pruebas.rechazo($$select public.marcar_entregado((select id from public.envios order by id desc limit 1), 'envios/' || (select id from public.envios order by id desc limit 1) || '/no-subida.jpg')$$, 'V5 Entregar con foto que no se subió');
insert into storage.objects (bucket_id, name) select 'evidencias', 'envios/' || id || '/entrega.jpg' from public.envios order by id desc limit 1;
reset role;
set role authenticated; select pruebas.como('vendedor1') \g /dev/null
select pruebas.rechazo($$select public.marcar_entregado((select id from public.envios order by id desc limit 1), 'envios/1/entrega.jpg')$$, 'V6 El vendedor marca entregado');
select pruebas.rechazo($$insert into storage.objects (bucket_id, name) values ('evidencias', 'envios/1/otra.jpg')$$, 'V7 El vendedor sube una foto de entrega');
reset role;
set role authenticated; select pruebas.como('entrega') \g /dev/null
select (public.marcar_entregado((select id from public.envios order by id desc limit 1), 'envios/' || (select id from public.envios order by id desc limit 1) || '/entrega.jpg')).estado;
select folio, producto_codigo, descripcion, cantidad, importe, entregado_por, foto_path from public.v_productos_enviados;
select pruebas.ok((select count(*) = 1 from public.v_productos_enviados where folio = 'FACT-0002'), 'V8 Entregado con foto: aparece en la tabla de productos enviados');
reset role;

\echo '================ Remisión de contado (cliente sin RFC) ================'
set role authenticated; select pruebas.como('vendedor1') \g /dev/null
select pruebas.rechazo($$select public.crear_solicitud('factura','venta_directa', pruebas.cli(null), null, '[{"codigo":102,"cantidad":1}]', 'PUE', null, null, false, false, 0)$$, 'RM1 Factura a cliente sin RFC');
select folio, total from public.crear_solicitud('remision','venta_directa', pruebas.cli(null), null, '[{"codigo":102,"cantidad":1}]', 'Contado', null, 'Efectivo', false, false, 0);
reset role;
set role authenticated; select pruebas.como('director') \g /dev/null
select d.folio, d.tipo, d.iva, d.total from pruebas.autorizar((select max(id) from public.solicitudes)) s join public.documentos_venta d on d.solicitud_id = s.id;
select pruebas.ok((select tipo = 'remision' and iva = 0 and total = 950 from public.documentos_venta order by id desc limit 1), 'RM2 Remisión REM- sin IVA: código 102 a $950');
reset role;

\echo '================ Crédito en venta directa (R2: anticipo antes del crédito) ================'
set role authenticated; select pruebas.como('vendedor1') \g /dev/null
select s.folio, s.total, s.anticipo, s.monto_financiado, c.nivel, c.plazo_dias, c.estado
  from public.crear_solicitud('factura','venta_directa', pruebas.cli('PF'), null, '[{"codigo":2,"cantidad":20}]', 'PPD','G03','99 Por definir', true, true, 8000) s
  join public.creditos c on c.solicitud_id = s.id;
reset role;
set role authenticated; select pruebas.como('gerente') \g /dev/null
select pruebas.rechazo($$select public.autorizar_solicitud((select max(id) from public.solicitudes))$$, 'CR1 Autorizar con crédito aún en revisión');
reset role;
set role authenticated; select pruebas.como('cobranza') \g /dev/null
select public.decidir_credito((select id from public.creditos where solicitud_id = (select max(id) from public.solicitudes)), 'aceptado', null, 'Aceptado') \g /dev/null
reset role;
set role authenticated; select pruebas.como('gerente') \g /dev/null
select (pruebas.autorizar((select max(id) from public.solicitudes))).estado;
reset role;
set role authenticated; select pruebas.como('cobranza') \g /dev/null
select folio, total, anticipo, saldo, plazo_dias, estado, fecha_inicio from public.v_cobranza_cuentas;
select pruebas.ok((select saldo = 26800 and anticipo = 8000 and estado = 'sin_entrega' from public.v_cobranza_cuentas), 'CR2 La cuenta nace con el anticipo aplicado: $34,800 − $8,000 = $26,800, plazo hasta la entrega');
reset role;

\echo '================ Cirugía programada: Procedimientos, consumo real, devolución y A8 (R1) ================'
set role authenticated; select pruebas.como('vendedor1') \g /dev/null
select public.guardar_cotizacion(null, pruebas.cli('PF'), true, '[{"codigo":620,"cantidad":3,"precio_aplicado":360}]', 'confirmada') \g /dev/null
select s.folio, s.flujo, s.fecha_procedimiento, s.total as estimado from public.crear_solicitud('factura','cirugia_programada', pruebas.cli('PF'), (select max(id) from public.cotizaciones), null,
  'PPD','G03','99 Por definir', false, false, 0, date '2026-12-15', 'Colecistectomía, Hospital de prueba') s;
reset role;
set role authenticated; select pruebas.como('director') \g /dev/null
select (pruebas.autorizar((select max(id) from public.solicitudes))).estado;
select pruebas.ok(not exists (select 1 from public.documentos_venta where solicitud_id = (select max(id) from public.solicitudes)), 'P1 Cirugía autorizada: todavía sin factura (llega con la A8)');
reset role;
set role authenticated; select pruebas.como('almacen') \g /dev/null
select (public.surtir_solicitud((select max(id) from public.solicitudes))).estado;
reset role;
set role authenticated; select pruebas.como('entrega') \g /dev/null
insert into storage.objects (bucket_id, name) select 'evidencias', 'envios/' || id || '/quirofano.jpg' from public.envios order by id desc limit 1;
select (public.marcar_entregado((select id from public.envios order by id desc limit 1), 'envios/' || (select id from public.envios order by id desc limit 1) || '/quirofano.jpg')).estado;
reset role;
set role authenticated; select pruebas.como('almacen') \g /dev/null
select pruebas.ok((select stock from public.productos where codigo = 620) = 45, 'P2 Surtido 3 piezas de 620 (48 → 45)');
select pruebas.rechazo($$select public.registrar_consumo((select max(id) from public.solicitudes), jsonb_build_array(jsonb_build_object('solicitud_item_id', (select max(id) from public.solicitud_items), 'consumida', 2, 'buen_estado', 0, 'danada', 0)))$$, 'P3 Consumo que no cuadra con lo surtido (2 de 3)');
select (public.registrar_consumo((select max(id) from public.solicitudes), jsonb_build_array(jsonb_build_object('solicitud_item_id', (select max(id) from public.solicitud_items), 'consumida', 2, 'buen_estado', 1, 'danada', 0)))).estado;
select pruebas.ok((select stock from public.productos where codigo = 620) = 46, 'P4 Devolución en buen estado reingresa (45 → 46)');
reset role;
set role authenticated; select pruebas.como('gerente') \g /dev/null
select d.folio, d.es_a8, i.cantidad, i.precio_unitario, d.subtotal, d.iva, d.total
  from public.generar_a8((select max(id) from public.solicitudes)) d join public.documento_venta_items i on i.documento_id = d.id;
select pruebas.ok((select es_a8 and subtotal = 720 and iva = 115.20 and total = 835.20 from public.documentos_venta order by id desc limit 1), 'R1-4 A8 por consumo real: 2 × $360 (congelado, no lista) = $720 + $115.20 = $835.20');
select pruebas.rechazo($$update public.documento_venta_items set precio_unitario = 400 where documento_id = (select max(id) from public.documentos_venta)$$, 'R1-5 Editar el precio de la A8');
reset role;
select pruebas.rechazo($$update public.documento_venta_items set precio_unitario = 400 where documento_id = (select max(id) from public.documentos_venta)$$, 'R1-5b Editar el precio de la A8 como administrador');

\echo '================ Cirugía a crédito: cuenta provisional, dañado y «Re-utilizar» ================'
set role authenticated; select pruebas.como('vendedor1') \g /dev/null
select s.folio, s.total, s.monto_financiado, c.nivel from public.crear_solicitud('factura','cirugia_programada', pruebas.cli('PM'), null, '[{"codigo":2,"cantidad":10}]',
  'PPD','G03','99 Por definir', true, false, 0, date '2026-12-16', 'Laparoscopía') s join public.creditos c on c.solicitud_id = s.id;
reset role;
set role authenticated; select pruebas.como('cobranza') \g /dev/null
select public.decidir_credito((select id from public.creditos where solicitud_id = (select max(id) from public.solicitudes)), 'aceptado', null, null) \g /dev/null
reset role;
set role authenticated; select pruebas.como('director') \g /dev/null
select (pruebas.autorizar((select max(id) from public.solicitudes))).estado \g /dev/null
reset role;
set role authenticated; select pruebas.como('cobranza') \g /dev/null
select folio, total, saldo, estado, alerta_por_vencer, alerta_vencida, alerta_extrema from public.v_cobranza_cuentas where provisional;
select pruebas.ok((select estado = 'provisional' and not alerta_vencida and not alerta_extrema from public.v_cobranza_cuentas where provisional), 'P5 Cuenta provisional: sin alertas');
select pruebas.rechazo($$select public.registrar_pago((select id from public.cobranza_cuentas where provisional), 'abono', 100)$$, 'P6 Pago a cuenta provisional');
reset role;
set role authenticated; select pruebas.como('almacen') \g /dev/null
-- El médico pidió 2 piezas extra: se surten 12 (más que el estimado de 10)
select (public.surtir_solicitud((select max(id) from public.solicitudes), jsonb_build_array(jsonb_build_object('solicitud_item_id', (select max(id) from public.solicitud_items), 'cantidad', 12)))).estado \g /dev/null
reset role;
set role authenticated; select pruebas.como('entrega') \g /dev/null
insert into storage.objects (bucket_id, name) select 'evidencias', 'envios/' || id || '/q.jpg' from public.envios order by id desc limit 1;
select (public.marcar_entregado((select id from public.envios order by id desc limit 1), 'envios/' || (select id from public.envios order by id desc limit 1) || '/q.jpg')).estado \g /dev/null
reset role;
set role authenticated; select pruebas.como('almacen') \g /dev/null
select (public.registrar_consumo((select max(id) from public.solicitudes), jsonb_build_array(jsonb_build_object('solicitud_item_id', (select max(id) from public.solicitud_items), 'consumida', 11, 'buen_estado', 0, 'danada', 1)))).estado \g /dev/null
select pruebas.ok((select stock from public.productos where codigo = 2) = 38, 'P7 Pieza dañada no reingresa: 50 − 12 surtidas = 38 (la dañada no regresa)');
reset role;
set role authenticated; select pruebas.como('gerente') \g /dev/null
select pruebas.rechazo($$select public.generar_a8((select max(id) from public.solicitudes))$$, 'P8 A8 con consumo ($19,140) arriba de lo autorizado ($17,400)');
reset role;
set role authenticated; select pruebas.como('cobranza') \g /dev/null
select r.monto_autorizado_previo, r.monto_consumo from public.reutilizar((select max(id) from public.solicitudes), 'Prueba: el médico usó una pieza más, autorizado') r;
select d.folio, d.total from public.generar_a8((select max(id) from public.solicitudes)) d;
select folio, total, saldo, estado, provisional, fecha_inicio from public.v_cobranza_cuentas where solicitud_id = (select max(id) from public.solicitudes);
select pruebas.ok((select total = 19140 and not provisional and saldo = 19140 from public.v_cobranza_cuentas where solicitud_id = (select max(id) from public.solicitudes)), 'P9 Tras «Re-utilizar», la A8 sale por 11 × $1,500 + IVA = $19,140 y la cuenta deja de ser provisional');
reset role;
set role authenticated; select pruebas.como('cobranza') \g /dev/null
select pruebas.rechazo($$select public.capturar_contpaqi((select max(id) from public.documentos_venta), 'A-1234', '6F9619FF-8B86-D011-B42D-00C04FC964FF')$$, 'K0 Cobranza captura CONTPAQi (solo dirección y gerente_comercial)');
reset role;
set role authenticated; select pruebas.como('gerente') \g /dev/null
select pruebas.rechazo($$select public.capturar_contpaqi((select max(id) from public.documentos_venta), 'A-1234', 'no-es-uuid')$$, 'K1 UUID CONTPAQi inválido');
select d.folio, d.contpaqi_folio, d.contpaqi_uuid from public.capturar_contpaqi((select max(id) from public.documentos_venta), 'A-1234', '6F9619FF-8B86-D011-B42D-00C04FC964FF') d;
reset role;
set role authenticated; select pruebas.como('vendedor1') \g /dev/null
select pruebas.rechazo($$select public.capturar_contpaqi((select max(id) from public.documentos_venta), 'X', null)$$, 'K2 El vendedor captura CONTPAQi');
select pruebas.ok((select count(*) from public.documentos_venta) = 5, 'K3 El vendedor ve sus 5 documentos (FACT-0002, REM, FACT-0004 crédito, A8, A8 crédito)', (select string_agg(folio, ', ' order by id) from public.documentos_venta));
reset role;

\echo '================ Catálogo: precio capturado en la app no se pierde al reimportar ================'
set role authenticated; select pruebas.como('director') \g /dev/null
select (public.guardar_producto(621, (select nombre from public.productos where codigo = 621), 12500, null, null, true, 'Precio capturado en la app')).precio_lista;
select (public.importar_productos((select j from pruebas.catalogo), 'Reimportación tras capturar 621')) -> 'precios_app_conservados' as conservados;
select pruebas.ok((select precio_lista = 12500 and activo from public.productos where codigo = 621), 'C1 Reimportar el Excel ($0) conserva el precio de la app del 621 ($12,500) y sigue activo');
reset role;
