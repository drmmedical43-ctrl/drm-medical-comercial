-- Stock mínimo al importar y pedidos sin stock (script 32). Correr después de 26_casos_documentos_cobranza.sql.
\set QUIET on
\pset footer off
\echo '================ Stock mínimo y pedidos que no alcanzan ================'
select pruebas.ok(public.minimo_sugerido(9) = 4 and public.minimo_sugerido(2) = 1 and public.minimo_sugerido(0) = 0
  and public.minimo_sugerido(100) = 25 and public.minimo_sugerido(227) = 57 and public.minimo_sugerido(21) = 7,
  'SM1 Regla del mínimo: 9→4, 2→1, 0→0, 100→25, 227→57, 21→7');
reset role;
update public.productos set stock_minimo = 5 where codigo = 200;
set role authenticated; select pruebas.como('almacen') \g /dev/null
select pruebas.ok((public.importar_stock('[{"codigo":107,"stock":9,"minimo":4},{"codigo":200,"stock":100,"minimo":null}]', 'Inventario CONTPAQi')) ->> 'minimos' = '1',
  'SM2 Importar existencias con columna MÍNIMO');
reset role;
select pruebas.ok((select stock = 9 and stock_minimo = 4 from public.productos where codigo = 107), 'SM3 Pone existencia y mínimo');
select pruebas.ok((select stock = 100 and stock_minimo = 5 from public.productos where codigo = 200), 'SM4 Mínimo vacío: conserva el que tenía');
set role authenticated; select pruebas.como('almacen') \g /dev/null
select pruebas.rechazo($$select public.importar_stock('[{"codigo":107,"stock":9,"minimo":-1}]', 'x')$$, 'SM5 Mínimo negativo se rechaza');
reset role;
-- La vendedora pide más de lo disponible
set role authenticated; select pruebas.como('vendedor1') \g /dev/null
select (public.crear_solicitud('remision', 'venta_directa', pruebas.cn('Hospital Antiguo'), null, '[{"codigo":107,"cantidad":12}]', null, null, '01 Efectivo', false, false, 0)).folio \g /dev/null
reset role;
select max(id) as s1 from public.solicitudes \gset
set role authenticated; select pruebas.como('vendedor1') \g /dev/null
select pruebas.ok((select count(*) = 1 from public.pedidos_sin_stock() where solicitud_id = :s1 and codigo = 107 and pedido = 12 and disponible = 9),
  'SM6 La vendedora ve que su pedido no alcanza (pide 12, hay 9)');
reset role;
set role authenticated; select pruebas.como('vendedor2') \g /dev/null
select pruebas.ok((select count(*) = 0 from public.pedidos_sin_stock() where solicitud_id = :s1), 'SM7 Otra vendedora no lo ve');
reset role;
set role authenticated; select pruebas.como('almacen') \g /dev/null
select pruebas.ok((select count(*) = 1 from public.pedidos_sin_stock() where solicitud_id = :s1), 'SM8 Almacén lo ve');
reset role;
-- Otro pedido que sí alcanza se acepta y aparta 6: ahora el primero tampoco alcanza por lo apartado
set role authenticated; select pruebas.como('vendedor1') \g /dev/null
select (public.crear_solicitud('remision', 'venta_directa', pruebas.cn('Hospital Antiguo'), null, '[{"codigo":107,"cantidad":6}]', null, null, '01 Efectivo', false, false, 0)).folio \g /dev/null
reset role;
select max(id) as s2 from public.solicitudes \gset
select pruebas.ok((select count(*) = 0 from public.pedidos_sin_stock() where solicitud_id = :s2), 'SM9 Un pedido que sí alcanza no aparece');
set role authenticated; select pruebas.como('cobranza') \g /dev/null
select public.aceptar_pedido(:s2) \g /dev/null
select pruebas.ok((select apartado = 6 and disponible = 3 from public.pedidos_sin_stock() where solicitud_id = :s1), 'SM10 Lo apartado por otro pedido cuenta: disponible 3');
reset role;
select pruebas.ok((select count(*) = 1 from public.v_alertas_stock where codigo = 107), 'SM11 Disponible 3 ≤ mínimo 4: alerta para almacén');
set role authenticated; select pruebas.como('director') \g /dev/null
select public.cancelar_solicitud(:s1, 'Prueba') \g /dev/null
select public.cancelar_solicitud(:s2, 'Prueba') \g /dev/null
reset role;
