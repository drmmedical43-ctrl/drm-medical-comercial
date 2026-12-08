\set QUIET on
\pset footer off
\echo '================ ADELANTO R1 (candado de base; la pantalla es Fase 3) ================'
set role authenticated; select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-0000000000b1',false) \g /dev/null
insert into public.cotizaciones (cliente_id) values (1);
insert into public.cotizacion_items (cotizacion_id, producto_codigo, cantidad, precio_aplicado)
  select max(id), 620, 2, 360 from public.cotizaciones;
select pruebas.rechazo($$insert into public.cotizacion_items (cotizacion_id, producto_codigo, cantidad, precio_aplicado) select max(id), 620, 1, 401 from public.cotizaciones$$, 'R1a Descuento arriba de lista ($401 vs $400)');
update public.cotizaciones set estado = 'confirmada' where id = (select max(id) from public.cotizaciones);
select folio, subtotal, iva, total from public.cotizaciones order by id desc limit 1;
-- Solicitud DESDE la cotización: la app manda precio 999 a propósito; la base lo ignora y hereda $360
insert into public.solicitudes (tipo, cliente_id, cotizacion_id) select 'factura', 1, max(id) from public.cotizaciones;
insert into public.solicitud_items (solicitud_id, producto_codigo, cantidad, cotizacion_item_id, precio_unitario)
  select (select max(id) from public.solicitudes), 620, 2, (select max(id) from public.cotizacion_items), 999;
select s.folio, i.precio_unitario, i.precio_origen, i.precio_lista_ref, i.descuento_heredado_pct, s.subtotal, s.iva, s.total
  from public.solicitudes s join public.solicitud_items i on i.solicitud_id = s.id where s.id = (select max(id) from public.solicitudes);
select pruebas.ok((select total = 835.20 from public.solicitudes where id = (select max(id) from public.solicitudes)), 'R1b Desde cotización: $720 + $115.20 = $835.20');
insert into public.solicitudes (tipo, cliente_id) values ('factura', 1);
insert into public.solicitud_items (solicitud_id, producto_codigo, cantidad) select max(id), 620, 2 from public.solicitudes;
select pruebas.ok((select total = 928 and subtotal = 800 from public.solicitudes where id = (select max(id) from public.solicitudes)), 'R1c Sin cotización: lista $400 → $800 + $128 = $928');
select pruebas.rechazo($$update public.solicitud_items set precio_unitario = 300 where id = (select max(id) from public.solicitud_items)$$, 'R1d Editar precio de renglón en solicitud');
select pruebas.rechazo($$insert into public.solicitudes (tipo, cliente_id) values ('factura', 3)$$, 'RFC Factura a cliente de contado sin RFC');
select pruebas.ok((select count(*) from public.solicitudes where cliente_id = 3 and tipo = 'remision') > 0, 'RFC Cliente sin RFC sí compra con remisión');
reset role;

\echo '================ ADELANTO R4 / R2 (función única nivel_credito) ================'
select v as financiado, public.nivel_credito(v) as nivel, public.plazo_nivel(public.nivel_credito(v)) as plazo
  from unnest(array[10000.00, 10000.01, 25000.00, 25000.01, 50000.00, 50000.50, 30000-8000, 60000-15000, 12000-3000]::numeric[]) v;

\echo '================ ADELANTO R3 / restructura: gerente_comercial rechazado por la base ================'
insert into public.solicitudes (tipo, cliente_id, vendedor_id, con_credito) values ('factura', 1, '00000000-0000-0000-0000-0000000000b1', true);
insert into public.solicitud_items (solicitud_id, producto_codigo, cantidad) select max(id), 2, 12 from public.solicitudes;
insert into public.creditos (solicitud_id) select max(id) from public.solicitudes;
select monto_financiado, nivel, plazo_dias, saldo_abierto_al_solicitar, requiere_autorizacion_especial from public.creditos;
set role authenticated; select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-0000000000a1',false) \g /dev/null
select pruebas.rechazo($$update public.creditos set autorizacion_especial_motivo = 'cliente bueno'$$, 'R3 gerente_comercial da autorización especial');
select pruebas.rechazo($$update public.creditos set estado = 'aceptado'$$, 'R3 gerente_comercial decide crédito');
select pruebas.rechazo($$insert into public.cobranza_restructuras (cuenta_id, plazo_anterior, plazo_nuevo, motivo) values (1, 30, 90, 'x')$$, 'RE gerente_comercial restructura plazo');
reset role;
set role authenticated; select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-0000000000c1',false) \g /dev/null
select pruebas.rechazo($$update public.creditos set estado = 'aceptado'$$, 'R3 Cobranza acepta SIN autorización especial');
update public.creditos set autorizacion_especial_motivo = 'Prueba: cliente con historial de pago puntual';
reset role;
select accion, rol, motivo, datos from public.bitacora where accion = 'autorizacion_especial';

\echo '================ ADELANTO Renta: traslape y foto ================'
insert into public.equipos (nombre) values ('Torre Stryker');
insert into public.rentas (equipo_id, cliente_id, fecha_inicio, fecha_fin) values (1, 1, '2026-12-10', '2026-12-11');
select folio, fecha_inicio, fecha_fin from public.rentas;
select pruebas.rechazo($$insert into public.rentas (equipo_id, cliente_id, fecha_inicio, fecha_fin) values (1, 2, '2026-12-11', '2026-12-11')$$, 'RN1 Otra renta de la misma torre el 11 de diciembre');
insert into public.rentas (equipo_id, cliente_id, fecha_inicio, fecha_fin) values (1, 2, '2026-12-12', '2026-12-12');
select pruebas.ok((select count(*) = 2 from public.rentas), 'RN1b Renta del 12 de diciembre sí se acepta (sin traslape)');
select pruebas.rechazo($$insert into public.renta_movimientos (renta_id, tipo, foto_path) values (1, 'regreso', '')$$, 'RN2 Regreso sin foto');
select pruebas.rechazo($$insert into public.renta_movimientos (renta_id, tipo) values (1, 'regreso')$$, 'RN2b Regreso sin foto (nulo)');
