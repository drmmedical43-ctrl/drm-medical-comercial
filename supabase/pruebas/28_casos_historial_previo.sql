-- Historial de compras previo de un cliente que ya se tenía (script 33). Correr después de 27_casos_stock_minimo_faltantes.sql.
\set QUIET on
\pset footer off
\echo '================ Historial previo del cliente ================'
reset role;
select coalesce(sum(stock), 0) as piezas_antes from public.productos \gset
set role authenticated; select pruebas.como('vendedor1') \g /dev/null
insert into public.clientes (nombre, telefono, direccion) values ('Clínica Cartera Vieja', '6692000041', 'Calle Vieja 41, Mazatlán');
select public.marcar_cliente_existente(pruebas.cn('Clínica Cartera Vieja')) \g /dev/null
select pruebas.ok((public.guardar_historial_previo(pruebas.cn('Clínica Cartera Vieja'), 12, 154300.5)).compras_previas = 12,
  'HP1 La vendedora registra cuántas veces ha comprado y el monto facturado');
select pruebas.ok((select monto_facturado_previo = 154300.50 and not prospecto from public.clientes where id = pruebas.cn('Clínica Cartera Vieja')), 'HP2 Queda guardado y es cliente (no prospecto)');
select pruebas.ok((public.guardar_historial_previo(pruebas.cn('Clínica Cartera Vieja'), null, null)).compras_previas is null, 'HP3 No es obligatorio (se puede dejar vacío)');
select pruebas.rechazo(format('select public.guardar_historial_previo(%s, -1, 0)', pruebas.cn('Clínica Cartera Vieja')), 'HP4 No acepta negativos');
insert into public.clientes (nombre, telefono, direccion) values ('Prospecto Nuevo HP', '6692000042', 'Calle Nueva 42, Mazatlán');
select pruebas.rechazo(format('select public.guardar_historial_previo(%s, 3, 1000)', pruebas.cn('Prospecto Nuevo HP')), 'HP5 Un prospecto no lleva historial previo');
reset role;
set role authenticated; select pruebas.como('vendedor2') \g /dev/null
select pruebas.rechazo(format('select public.guardar_historial_previo(%s, 1, 1)', (select id from public.clientes where nombre = 'Clínica Cartera Vieja')), 'HP6 Otra vendedora no lo cambia');
reset role;
set role authenticated; select pruebas.como('vendedor1') \g /dev/null
select pruebas.ok((public.importar_clientes('[{"fila":2,"nombre":"Hospital Importado HP","celular":"6692000043","direccion":"Av. Importada 43","compras_previas":"7","monto_facturado_previo":"88000"},{"fila":3,"nombre":"Mal HP","celular":"6692000044","direccion":"Calle 44 Mazatlán","compras_previas":"2.5"}]')) ->> 'importados' = '1',
  'HP7 Importar clientes con «Veces que ha comprado» y «Monto facturado» (y rechaza un número inválido)');
reset role;
select pruebas.ok((select compras_previas = 7 and monto_facturado_previo = 88000 from public.clientes where nombre = 'Hospital Importado HP'), 'HP8 El Excel guarda el historial previo');
select pruebas.ok((select coalesce(sum(stock), 0) from public.productos) = :piezas_antes, 'HP9 No toca existencias del catálogo');
