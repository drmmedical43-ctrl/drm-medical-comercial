-- Importar existencias, precio inicial y baja de producto (script 24). Correr después de 18_casos_cadena_stock.sql.
\set QUIET on
\pset footer off
\echo '================ Importar existencias desde Excel ================'
reset role;
select set_config('drm.motivo', 'prueba: 621 sin precio', false) \g /dev/null
update public.productos set precio_lista = 0, activo = false where codigo = 621;
select set_config('drm.motivo', '', false) \g /dev/null
set role authenticated; select pruebas.como('vendedor1') \g /dev/null
select pruebas.rechazo($$select public.importar_stock('[{"codigo":620,"stock":5}]', 'conteo')$$, 'IS1 La vendedora importa existencias');
reset role;
set role authenticated; select pruebas.como('almacen') \g /dev/null
select pruebas.rechazo($$select public.importar_stock('[{"codigo":620,"stock":-1}]', 'conteo')$$, 'IS2 Existencia negativa');
select pruebas.rechazo($$select public.importar_stock('[{"codigo":620,"stock":1.5}]', 'conteo')$$, 'IS3 Existencia con decimales');
select pruebas.rechazo($$select public.importar_stock('[{"codigo":620,"stock":5}]', ' ')$$, 'IS4 Sin motivo');
create temp table r as select public.importar_stock('[{"codigo":620,"stock":25},{"codigo":102,"stock":0},{"codigo":99999,"stock":3}]', 'Conteo diciembre') as j;
select j from r;
reset role;
select pruebas.ok((select stock = 25 from public.productos where codigo = 620) and (select stock = 0 from public.productos where codigo = 102), 'IS5 Actualiza la existencia de cada código');
select pruebas.ok((select j -> 'no_encontrados' = '[99999]'::jsonb from r), 'IS6 Avisa los códigos que no están en el catálogo');
select pruebas.ok((select j -> 'en_cero' @> '[{"codigo":102}]'::jsonb from r), 'IS7 Devuelve los productos que quedaron en 0 para corroborar');
select pruebas.ok(exists (select 1 from public.movimientos_stock where producto_codigo = 620 and tipo = 'importacion' and stock_resultante = 25 and motivo = 'Conteo diciembre'), 'IS8 Queda movimiento «importacion» con el motivo');
\echo '================ Corroborar: dar de baja y precio inicial ================'
set role authenticated; select pruebas.como('almacen') \g /dev/null
select pruebas.ok((public.baja_producto(102, 'Ya no se maneja')).activo = false, 'IS9 Almacén da de baja un producto en 0 (queda inactivo, no se borra)');
select pruebas.rechazo($$select public.poner_precio_inicial(620, 999, 'x')$$, 'IS10 Almacén cambia el precio de un artículo que ya tiene precio');
select pruebas.ok((select precio_lista = 3200 and activo from public.poner_precio_inicial(621, 3200, 'Precio del proveedor')), 'IS11 Almacén pone el precio del 621 (estaba en $0) y queda activo');
reset role;
select pruebas.ok(exists (select 1 from public.bitacora where accion = 'cambio_precio' and entidad_id = '621' and motivo = 'Precio del proveedor'), 'IS12 El precio inicial queda en bitácora');
set role authenticated; select pruebas.como('vendedor1') \g /dev/null
select pruebas.rechazo($$select public.poner_precio_inicial(1000, 100, 'x')$$, 'IS13 La vendedora pone precio');
reset role;
