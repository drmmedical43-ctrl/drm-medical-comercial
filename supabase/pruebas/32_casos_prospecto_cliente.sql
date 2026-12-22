-- Pasar entre prospectos y clientes con confirmación del gerente (script 36). Correr después de 31_casos_cambiar_pago.sql.
\set QUIET on
\pset footer off
\echo '================ Pasar entre prospectos y clientes ================'
reset role;
create or replace function pruebas.pend(p_nombre text) returns bigint language sql security definer as $$
  select k.id from public.cliente_cambios_tipo k join public.clientes c on c.id = k.cliente_id where c.nombre = p_nombre and k.estado = 'pendiente' $$;
create or replace function pruebas.es_prosp(p_nombre text) returns boolean language sql security definer as $$ select prospecto from public.clientes where nombre = p_nombre $$;
grant execute on all functions in schema pruebas to authenticated;

set role authenticated; select pruebas.como('vendedor1') \g /dev/null
insert into public.clientes (nombre, telefono, direccion) values ('PC Equivocado', '6692000071', 'Calle PC 1, Mazatlán'), ('PC Prospecto', '6692000072', 'Calle PC 2, Mazatlán'), ('PC Pedido', '6692000073', 'Calle PC 3, Mazatlán');
select public.marcar_cliente_existente(pruebas.cn('PC Equivocado')) \g /dev/null
select public.guardar_historial_previo(pruebas.cn('PC Equivocado'), 2, 500) \g /dev/null

select pruebas.cn('PC Prospecto') as pcx \gset

-- Cliente → prospecto
select pruebas.rechazo($$select public.solicitar_cambio_tipo_cliente(pruebas.cn('PC Equivocado'), true, ' ')$$, 'PC1 Sin motivo no se pide');
select pruebas.rechazo($$select public.solicitar_cambio_tipo_cliente(pruebas.cn('PC Equivocado'), false, 'x')$$, 'PC2 Ya está en clientes');
select pruebas.ok((public.solicitar_cambio_tipo_cliente(pruebas.cn('PC Equivocado'), true, 'Lo puse mal')).estado = 'pendiente' , 'PC3 La vendedora pide pasarlo a prospectos: queda pendiente');
select pruebas.ok(not pruebas.es_prosp('PC Equivocado'), 'PC4 Sigue en clientes hasta que se confirme');
select pruebas.rechazo($$select public.solicitar_cambio_tipo_cliente(pruebas.cn('PC Equivocado'), true, 'otra vez')$$, 'PC5 No se pide dos veces');
select pruebas.rechazo($$select public.resolver_cambio_tipo_cliente(pruebas.pend('PC Equivocado'), true)$$, 'PC6 La vendedora no se lo confirma sola');
select pruebas.rechazo($$update public.cliente_cambios_tipo set estado = 'aprobado'$$, 'PC7 Nadie escribe directo en las peticiones');
select pruebas.rechazo($$update public.clientes set prospecto = true where nombre = 'PC Equivocado'$$, 'PC8 Ni cambia la lista directo en el cliente');
select pruebas.como('vendedor2') \g /dev/null
select pruebas.ok((select count(*) = 0 from public.cliente_cambios_tipo), 'PC9 Otra vendedora no ve la petición');
select pruebas.rechazo(format('select public.solicitar_cambio_tipo_cliente(%s, false, ''x'')', :pcx), 'PC10 Ni pide cambios de clientes que no son suyos');
select pruebas.como('cobranza') \g /dev/null
select pruebas.rechazo($$select public.resolver_cambio_tipo_cliente(pruebas.pend('PC Equivocado'), true)$$, 'PC11 Cobranza no confirma');
select pruebas.como('gerente') \g /dev/null
select pruebas.ok((select count(*) = 1 from public.mi_checklist_hoy() where texto like 'Confirmar 1 cambio(s) entre prospectos%' and hecho is not true), 'PC12 Le aparece al gerente en su checklist');
select pruebas.ok((public.resolver_cambio_tipo_cliente(pruebas.pend('PC Equivocado'), true)).estado = 'aprobado' and pruebas.es_prosp('PC Equivocado'), 'PC13 El gerente confirma y pasa a prospectos');
select pruebas.ok((select bool_and(hecho) from public.mi_checklist_hoy() where texto like 'Confirmar%entre prospectos%'), 'PC14 El punto de su checklist se marca solo');
select pruebas.ok((select compras_previas = 2 from public.clientes where nombre = 'PC Equivocado'), 'PC15 Su historial capturado no se pierde');

-- Prospecto → cliente
select pruebas.como('vendedor1') \g /dev/null
select pruebas.rechazo($$select public.marcar_cliente_existente(pruebas.cn('PC Equivocado'))$$, 'PC16 «Ya era cliente» no se salta al gerente');
select public.solicitar_cambio_tipo_cliente(pruebas.cn('PC Prospecto'), false, 'Ya nos compraba') \g /dev/null
select pruebas.ok(pruebas.es_prosp('PC Prospecto'), 'PC17 Prospecto → cliente también espera');
select pruebas.como('gerente') \g /dev/null
select pruebas.rechazo($$select public.resolver_cambio_tipo_cliente(pruebas.pend('PC Prospecto'), false)$$, 'PC18 No aceptarlo pide decir por qué');
select pruebas.ok((public.resolver_cambio_tipo_cliente(pruebas.pend('PC Prospecto'), false, 'Aún no compra')).estado = 'rechazado' and pruebas.es_prosp('PC Prospecto'), 'PC19 No aceptado: se queda en prospectos');
select pruebas.como('vendedor1') \g /dev/null
select pruebas.ok((select nota = 'Aún no compra' from public.cliente_cambios_tipo where estado = 'rechazado'), 'PC20 La vendedora ve la respuesta');
select public.solicitar_cambio_tipo_cliente(pruebas.cn('PC Prospecto'), false, 'Traigo su factura') \g /dev/null
select public.retirar_cambio_tipo_cliente(pruebas.pend('PC Prospecto')) \g /dev/null
select pruebas.ok(pruebas.pend('PC Prospecto') is null, 'PC21 Puede retirar su petición');
select public.solicitar_cambio_tipo_cliente(pruebas.cn('PC Prospecto'), false, 'Traigo su factura') \g /dev/null
select pruebas.como('director') \g /dev/null
select pruebas.ok((public.resolver_cambio_tipo_cliente(pruebas.pend('PC Prospecto'), true)).estado = 'aprobado' and not pruebas.es_prosp('PC Prospecto'), 'PC22 El director también puede confirmar');
select pruebas.como('gerente') \g /dev/null
select pruebas.ok((public.solicitar_cambio_tipo_cliente(pruebas.cn('PC Prospecto'), true, 'Era prospecto')).estado = 'aprobado' and pruebas.es_prosp('PC Prospecto'), 'PC23 Si lo hace el gerente, se aplica en el momento');

-- Pedido confirmado con petición pendiente
select pruebas.como('vendedor1') \g /dev/null
select public.solicitar_cambio_tipo_cliente(pruebas.cn('PC Pedido'), false, 'Va a comprar') \g /dev/null
select id as pcp from public.crear_solicitud('remision', 'venta_directa', pruebas.cn('PC Pedido'), null, '[{"codigo":620,"cantidad":1}]', 'Contado', null, '01 Efectivo', false, false, 0) \gset
select pruebas.como('cobranza') \g /dev/null
select public.aceptar_pedido(:pcp, 'ok') \g /dev/null
select pruebas.ok(not pruebas.es_prosp('PC Pedido') and pruebas.pend('PC Pedido') is null, 'PC24 Al aceptarse su pedido pasa solo a clientes y la petición se cierra');
select pruebas.como('vendedor1') \g /dev/null
select pruebas.rechazo($$select public.solicitar_cambio_tipo_cliente(pruebas.cn('PC Pedido'), true, 'x')$$, 'PC25 Con pedidos autorizados no regresa a prospectos');
select pruebas.como('director') \g /dev/null
select pruebas.rechazo($$select public.solicitar_cambio_tipo_cliente(pruebas.cn('PC Pedido'), true, 'x')$$, 'PC26 Ni aunque lo haga el director');
select pruebas.ok((select count(*) from public.eliminar_cliente(pruebas.cn('PC Prospecto'), 'Prueba')) = 1, 'PC27 Un cliente con peticiones viejas se puede eliminar');
reset role;
select pruebas.ok((select count(*) = 10 and count(*) filter (where datos->>'paso' = 'confirmado') = 3 from public.bitacora where accion = 'cambio_tipo_cliente'), 'PC28 Todo queda en bitácora', (select string_agg(datos->>'paso', ',' order by id) from public.bitacora where accion = 'cambio_tipo_cliente'));
