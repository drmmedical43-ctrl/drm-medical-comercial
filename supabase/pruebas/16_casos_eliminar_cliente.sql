-- El director elimina clientes con nota (script 21). Correr después de 15_casos_clientes_operacion.sql.
\set QUIET on
\pset footer off
\echo '================ Eliminar cliente: solo director, con nota, solo sin operación ================'
reset role;
insert into public.clientes (nombre, telefono, direccion, vendedor_id) values ('Cliente de ejemplo', '6691230000', 'Calle Prueba 1', '00000000-0000-0000-0000-0000000000b1');
create temp table ej as select id from public.clientes where nombre = 'Cliente de ejemplo';
grant select on ej to authenticated;
insert into public.cotizaciones (folio, cliente_id, vendedor_id, estado) select 'COT-EJ1', id, '00000000-0000-0000-0000-0000000000b1', 'en_espera' from ej;
insert into storage.objects (bucket_id, name) select 'expediente', id || '/ine_frente-1.jpg' from ej;
insert into public.cliente_documentos (cliente_id, tipo, storage_path) select id, 'ine_frente', id || '/ine_frente-1.jpg' from ej;

set role authenticated; select pruebas.como('vendedor1') \g /dev/null
select pruebas.rechazo($$select public.eliminar_cliente((select id from ej), 'prueba')$$, 'EC1 La vendedora elimina un cliente');
select pruebas.rechazo($$delete from public.clientes where id = (select id from ej) returning id$$, 'EC2 Borrado directo de la tabla clientes');
reset role;
set role authenticated; select pruebas.como('gerente') \g /dev/null
select pruebas.rechazo($$select public.eliminar_cliente((select id from ej), 'prueba')$$, 'EC3 Gerente comercial elimina un cliente');
reset role;
set role authenticated; select pruebas.como('director') \g /dev/null
select pruebas.rechazo($$select public.eliminar_cliente((select id from ej), '  ')$$, 'EC4 Director sin nota del motivo');
select pruebas.rechazo($$select public.eliminar_cliente((select cliente_id from public.solicitudes limit 1), 'ya no compra')$$, 'EC5 Cliente con ventas registradas (se conserva el historial)');
select pruebas.ok((select public.eliminar_cliente((select id from ej), 'Lo puse de ejemplo')) = array[(select id from ej) || '/ine_frente-1.jpg'],
  'EC6 Director elimina el cliente de ejemplo y recibe las rutas del expediente');
select pruebas.ok(not exists (select 1 from public.clientes where id = (select id from ej)) and not exists (select 1 from public.cotizaciones where cliente_id = (select id from ej)),
  'EC7 Se van el cliente y sus cotizaciones');
reset role;
select pruebas.ok((select count(*) = 1 from public.bitacora where accion = 'eliminar_cliente' and motivo = 'Lo puse de ejemplo'
  and datos -> 'cliente' ->> 'nombre' = 'Cliente de ejemplo' and datos -> 'cotizaciones' -> 0 ->> 'folio' like 'COT-%'), 'EC8 Bitácora con la nota y copia de los datos');
set role authenticated; select pruebas.como('director') \g /dev/null
delete from storage.objects where bucket_id = 'expediente' and name = (select id from ej) || '/ine_frente-1.jpg';
reset role;
select pruebas.ok(not exists (select 1 from storage.objects where name = (select id from ej) || '/ine_frente-1.jpg'), 'EC9 El director borra del bucket el expediente del cliente eliminado');
create temp table antes as select count(*) n from storage.objects where bucket_id = 'expediente'; grant select on antes to authenticated;
set role authenticated; select pruebas.como('director') \g /dev/null
delete from storage.objects where bucket_id = 'expediente';
reset role;
select pruebas.ok((select count(*) from storage.objects where bucket_id = 'expediente') = (select n from antes) and (select n from antes) > 0,
  'EC10 El expediente de clientes que siguen existiendo no se puede borrar');
