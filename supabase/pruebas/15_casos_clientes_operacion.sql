-- Clientes que ve cada puesto (script 20). Correr después de 14_casos_fase7.sql.
\set QUIET on
\pset footer off
\echo '================ Clientes: vendedor los suyos; almacén y entrega solo lo que les llega y lo que enviaron ================'
reset role;
insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-0000000000e2', 'almacen2@prueba.mx'), ('00000000-0000-0000-0000-0000000000f2', 'entrega2@prueba.mx')
  on conflict do nothing;
update public.perfiles set rol = 'almacen', activo = true, usuario = 'almacen2', nombre = 'Almacén Dos' where id = '00000000-0000-0000-0000-0000000000e2';
update public.perfiles set rol = 'entrega', activo = true, usuario = 'entrega2', nombre = 'Entrega Dos' where id = '00000000-0000-0000-0000-0000000000f2';
-- Cliente solo con solicitud pendiente (aún no autorizada) y otro solo con historial entregado por almacen/entrega
create temp table c as select
  (select cliente_id from public.solicitudes group by cliente_id having bool_and(estado = 'pendiente') limit 1) as pendiente,
  (select cliente_id from public.solicitudes where estado = 'autorizada' and cliente_id not in (select cliente_id from public.rentas) limit 1) as autorizada,
  (select s.cliente_id from public.solicitudes s join public.envios e on e.solicitud_id = s.id where e.estado = 'entregado'
     group by s.cliente_id having bool_and(s.estado = 'cerrada')
        and not exists (select 1 from public.solicitudes x where x.cliente_id = s.cliente_id and x.estado in ('autorizada', 'surtida'))
        and not exists (select 1 from public.rentas r where r.cliente_id = s.cliente_id and r.estado in ('reservada', 'en_curso')) limit 1) as entregado,
  (select cliente_id from public.rentas where estado = 'en_curso' limit 1) as renta;
grant select on c to authenticated;
select * from c;

set role authenticated; select pruebas.como('almacen') \g /dev/null
select pruebas.ok((select count(*) from public.clientes where id = (select pendiente from c)) = 0, 'VC1 Almacén no ve al cliente cuya solicitud aún no se autoriza');
select pruebas.ok((select count(*) from public.clientes where id = (select autorizada from c)) = 1, 'VC2 Almacén ve al cliente de una solicitud autorizada (le acaba de llegar)');
select pruebas.ok((select count(*) from public.clientes where id = (select entregado from c)) = 1, 'VC3 Almacén ve al cliente de lo que él surtió y envió');
reset role;
set role authenticated; select pruebas.como('almacen2') \g /dev/null
select pruebas.ok((select count(*) from public.clientes where id = (select entregado from c)) = 0, 'VC5 Otro almacenista no ve al cliente que surtió su compañero (ya entregado)');
select pruebas.ok((select count(*) from public.clientes where id = (select renta from c)) = 1, 'VC6 Almacén ve al cliente de una renta en curso');
reset role;
set role authenticated; select pruebas.como('entrega') \g /dev/null
select pruebas.ok((select count(*) from public.clientes where id = (select entregado from c)) = 1, 'VC7 Entrega ve al cliente de lo que entregó');
select pruebas.ok((select count(*) from public.v_productos_enviados) > 0, 'VC8 Entrega conserva su lista de productos enviados');
reset role;
set role authenticated; select pruebas.como('entrega2') \g /dev/null
select pruebas.ok((select count(*) from public.clientes where id = (select entregado from c)) = 0, 'VC9 Otro repartidor no ve clientes de entregas que no hizo');
select pruebas.ok((select count(*) from public.clientes where id = (select pendiente from c)) = 0, 'VC10 Entrega no ve clientes con solicitud pendiente');
select pruebas.ok((select count(*) from public.v_productos_enviados) = 0, 'VC11 Productos enviados: solo lo que él entregó');
reset role;
create temp table total as select count(*) n from public.clientes; grant select on total to authenticated;
set role authenticated; select pruebas.como('cobranza') \g /dev/null
select pruebas.ok((select count(*) from public.clientes) = (select n from total), 'VC12 Cobranza ve todos los clientes');
reset role;
set role authenticated; select pruebas.como('gerente') \g /dev/null
select pruebas.ok((select count(*) from public.clientes) = (select n from total), 'VC13 Gerente comercial ve todos los clientes');
reset role;
set role authenticated; select pruebas.como('vendedor2') \g /dev/null
select pruebas.ok((select bool_and(vendedor_id = auth.uid()) from public.clientes), 'VC14 El vendedor solo ve sus clientes');
reset role;
set role authenticated; select pruebas.como('cobranza') \g /dev/null
select pruebas.ok((select count(*) from public.envios where entregado_por is not null and enviado_por is not null) > 0, 'VC15 Cobranza ve quién sacó de almacén y quién entregó cada envío');
reset role;
