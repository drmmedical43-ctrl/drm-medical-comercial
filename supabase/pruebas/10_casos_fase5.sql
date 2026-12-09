-- Casos de la Fase 5 (Rendimiento). Correr después de 09_casos_ajustes_fase4.sql.
\set QUIET on
\pset footer off
create or replace function pruebas.uid(p_usuario text) returns uuid language sql as $$ select id from public.perfiles where usuario = p_usuario $$;
grant execute on all functions in schema pruebas to authenticated;

\echo '================ Preparación: ventas controladas del vendedor 2 ================'
set role authenticated; select pruebas.como('vendedor2') \g /dev/null
insert into public.clientes (nombre, tipo_persona, telefono, direccion, rfc, direccion_fiscal) values
  ('Consultorio Vendedor 2', 'PF', '6691000009', 'Calle V2 #9, Mazatlán', 'VDOS800101AB1', 'Calle V2 #9, Mazatlán');
select public.guardar_cotizacion(null, pruebas.cn('Consultorio Vendedor 2'), true, '[{"codigo":620,"cantidad":2,"precio_aplicado":400}]', 'confirmada') \g /dev/null
select public.guardar_cotizacion(null, pruebas.cn('Consultorio Vendedor 2'), true, '[{"codigo":620,"cantidad":5,"precio_aplicado":400}]', 'en_espera') \g /dev/null
select public.guardar_cotizacion(null, pruebas.cn('Consultorio Vendedor 2'), true, '[{"codigo":620,"cantidad":9,"precio_aplicado":400}]', 'en_espera') \g /dev/null
select public.guardar_cotizacion((select max(id) from public.cotizaciones), pruebas.cn('Consultorio Vendedor 2'), true, '[{"codigo":620,"cantidad":9,"precio_aplicado":400}]', 'cancelada') \g /dev/null
-- Cliente nuevo: para factura necesita su papelería (script 27)
reset role;
insert into public.cliente_documentos (cliente_id, tipo, storage_path) select pruebas.cn('Consultorio Vendedor 2'), t::public.tipo_documento, pruebas.cn('Consultorio Vendedor 2') || '/' || t || '.jpg' from unnest(array['ine_frente','ine_reverso','constancia_fiscal','comprobante_domicilio']) t;
set role authenticated; select pruebas.como('vendedor2') \g /dev/null
-- Remisión 2 × $400 = $800 (sin IVA) · Factura 1 × $400 = $464 · Factura de 3 piezas que se cancela (no cuenta)
select (public.crear_solicitud('remision', 'venta_directa', pruebas.cn('Consultorio Vendedor 2'), null, '[{"codigo":620,"cantidad":2}]', null, null, '01 Efectivo', false, false, 0)).folio \g /dev/null
select (public.crear_solicitud('factura', 'venta_directa', pruebas.cn('Consultorio Vendedor 2'), null, '[{"codigo":620,"cantidad":1}]', 'PUE', 'G03', '03 Transferencia', false, false, 0)).folio \g /dev/null
select (public.crear_solicitud('factura', 'venta_directa', pruebas.cn('Consultorio Vendedor 2'), null, '[{"codigo":620,"cantidad":3}]', 'PUE', 'G03', '03 Transferencia', false, false, 0)).folio \g /dev/null
reset role;
set role authenticated; select pruebas.como('gerente') \g /dev/null
select count(pruebas.autorizar(id)) as autorizadas from public.solicitudes where vendedor_id = pruebas.uid('vendedor2') and estado = 'pendiente';
select (public.cancelar_solicitud((select max(id) from public.solicitudes where vendedor_id = pruebas.uid('vendedor2')), 'Prueba: el cliente se arrepintió')).estado;
reset role;

\echo '================ Vendedor: rendimiento PERSONAL (Día) ================'
set role authenticated; select pruebas.como('vendedor2') \g /dev/null
select r - 'serie' - 'top_productos' - 'por_vendedor' as kpi from public.rendimiento(public.hoy_mx(), public.hoy_mx()) r;
select pruebas.ok((select (r ->> 'ventas')::numeric = 1264 and (r ->> 'documentos')::int = 2 and (r ->> 'remisiones')::int = 1 and (r ->> 'facturas')::int = 1
                     from public.rendimiento(public.hoy_mx(), public.hoy_mx()) r),
                  'V1 Ventas del día del vendedor 2: remisión $800 + factura $464 = $1,264 en 2 documentos (la cancelada no cuenta)');
select pruebas.ok((select (r ->> 'ticket_promedio')::numeric = 632 from public.rendimiento(public.hoy_mx(), public.hoy_mx()) r), 'V2 Ticket promedio $1,264 / 2 = $632');
select pruebas.ok((select (r ->> 'cotizaciones')::int = 3 and (r ->> 'cotizaciones_confirmadas')::int = 1 and (r ->> 'conversion_pct')::numeric = 50
                     from public.rendimiento(public.hoy_mx(), public.hoy_mx()) r),
                  'V3 Cotizaciones: 3 hechas, 1 confirmada, 1 cancelada, 1 en espera → conversión 50% (las en espera no cuentan)');
select pruebas.ok((select (r ->> 'clientes_nuevos')::int = 1 and (r ->> 'solicitudes')::int = 2 from public.rendimiento(public.hoy_mx(), public.hoy_mx()) r), 'V4 1 cliente nuevo y 2 solicitudes vigentes');
select r -> 'top_productos' as top from public.rendimiento(public.hoy_mx(), public.hoy_mx()) r;
select pruebas.ok((select r -> 'top_productos' -> 0 ->> 'codigo' = '620' and (r -> 'top_productos' -> 0 ->> 'cantidad')::int = 3 and (r -> 'top_productos' -> 0 ->> 'importe')::numeric = 1200
                     from public.rendimiento(public.hoy_mx(), public.hoy_mx()) r), 'V5 Top producto: 620, 3 piezas, $1,200 sin IVA');
select pruebas.ok((select (r ->> 'vendedor_id')::uuid = pruebas.uid('vendedor2') and (r ->> 'ventas')::numeric = 1264
                     from public.rendimiento(public.hoy_mx(), public.hoy_mx(), pruebas.uid('vendedor1')) r),
                  'V6 El vendedor 2 pide el rendimiento del vendedor 1: la base le regresa solo el suyo');
select pruebas.ok((select r -> 'por_vendedor' = 'null'::jsonb and not (r ->> 'general')::boolean from public.rendimiento(public.hoy_mx(), public.hoy_mx()) r), 'V7 El vendedor no ve el comparativo por vendedor');
select pruebas.ok((select count(*) = 0 from public.vendedores_activos()), 'V8 El vendedor no obtiene la lista de vendedores');
reset role;

\echo '================ Dirección: rendimiento GENERAL y por vendedor ================'
set role authenticated; select pruebas.como('director') \g /dev/null
select pruebas.ok((select (r ->> 'ventas')::numeric = (select sum(total) from public.documentos_venta where not cancelado and fecha = public.hoy_mx())
                     and (r ->> 'general')::boolean from public.rendimiento(public.hoy_mx(), public.hoy_mx()) r),
                  'G1 General del día = suma de todos los documentos no cancelados', (select (r ->> 'ventas') from public.rendimiento(public.hoy_mx(), public.hoy_mx()) r));
select x ->> 'nombre' as vendedor, x ->> 'ventas' as ventas, x ->> 'documentos' as docs, x ->> 'cotizaciones' as cots
  from public.rendimiento(public.hoy_mx(), public.hoy_mx()) r, jsonb_array_elements(r -> 'por_vendedor') x;
select pruebas.ok((select sum((x ->> 'ventas')::numeric) = (r ->> 'ventas')::numeric from public.rendimiento(public.hoy_mx(), public.hoy_mx()) r, jsonb_array_elements(r -> 'por_vendedor') x group by r),
                  'G2 La suma por vendedor cuadra con el total general');
select pruebas.ok((select (r ->> 'ventas')::numeric = 1264 and not (r ->> 'general')::boolean from public.rendimiento(public.hoy_mx(), public.hoy_mx(), pruebas.uid('vendedor2')) r),
                  'G3 Dirección filtra al vendedor 2: $1,264');
select pruebas.ok((select count(*) = 2 from public.vendedores_activos()), 'G4 Dirección obtiene la lista de vendedores activos');
reset role;
set role authenticated; select pruebas.como('gerente') \g /dev/null
select pruebas.ok((select (r ->> 'general')::boolean and (r ->> 'cobrado')::numeric = 20000 and (r ->> 'clientes_que_liquidaron')::int = 2 from public.rendimiento(public.hoy_mx(), public.hoy_mx()) r),
                  'G5 gerente_comercial ve el general: cobrado $20,000 y 2 clientes que liquidaron (el saldo a favor aplicado no es cobro)');
reset role;

\echo '================ Periodos: Día / Semana / Mes / Personalizado ================'
set role authenticated; select pruebas.como('director') \g /dev/null
select pruebas.ok((select jsonb_array_length(r -> 'serie') = 1 and (r -> 'serie' -> 0 ->> 'ventas')::numeric = (r ->> 'ventas')::numeric from public.rendimiento(public.hoy_mx(), public.hoy_mx()) r), 'P1 Día: 1 punto en la gráfica con las ventas del día');
select pruebas.ok((select jsonb_array_length(r -> 'serie') = 7 and (select sum((x ->> 'ventas')::numeric) from jsonb_array_elements(r -> 'serie') x) = (r ->> 'ventas')::numeric
                     from public.rendimiento(public.hoy_mx() - 6, public.hoy_mx()) r), 'P2 Siete días: 7 puntos (con $0 donde no hubo venta) que suman el total');
select pruebas.ok((select (r ->> 'ventas')::numeric = 0 and (r ->> 'cotizaciones')::int = 0 from public.rendimiento(public.hoy_mx() - 30, public.hoy_mx() - 1) r), 'P3 Personalizado de los 30 días anteriores: sin ventas');
select pruebas.ok((select r ->> 'agrupado' = 'mes' and jsonb_array_length(r -> 'serie') between 12 and 13 from public.rendimiento(public.hoy_mx() - 365, public.hoy_mx()) r), 'P4 Personalizado de un año: la gráfica se agrupa por mes');
select pruebas.rechazo($$select public.rendimiento(public.hoy_mx(), public.hoy_mx() - 1)$$, 'P5 Fecha final antes de la inicial');
select pruebas.rechazo($$select public.rendimiento(public.hoy_mx() - 800, public.hoy_mx())$$, 'P6 Periodo de más de 2 años');
reset role;

\echo '================ Seguridad ================'
set role authenticated; select pruebas.como('almacen') \g /dev/null
select pruebas.rechazo($$select public.rendimiento(public.hoy_mx(), public.hoy_mx())$$, 'S1 Almacén consulta Rendimiento');
reset role;
set role authenticated; select pruebas.como('cobranza') \g /dev/null
select pruebas.rechazo($$select public.rendimiento(public.hoy_mx(), public.hoy_mx())$$, 'S2 Cobranza consulta Rendimiento');
reset role;
set role authenticated; select pruebas.como('vendedor1') \g /dev/null
select pruebas.ok((select not (r::text ilike '%costo%' or r::text ilike '%utilidad%') from public.rendimiento(public.hoy_mx(), public.hoy_mx()) r), 'S3 El rendimiento no trae costos ni utilidades');
reset role;
