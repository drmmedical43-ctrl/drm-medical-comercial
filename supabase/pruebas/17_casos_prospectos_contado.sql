-- Prospectos y pedidos de contado (script 22). Correr después de 16_casos_eliminar_cliente.sql.
\set QUIET on
\pset footer off
\echo '================ Prospectos: el cliente entra a la base hasta que se confirma su pedido ================'
set role authenticated; select pruebas.como('vendedor1') \g /dev/null
insert into public.clientes (nombre, telefono, direccion, vendedor_id, prospecto) values ('Prospecto Contado', '6697770001', 'Calle Nueva 1', auth.uid(), false);
insert into public.clientes (nombre, telefono, direccion, vendedor_id) values ('Prospecto Vence', '6697770002', 'Calle Nueva 2', auth.uid());
select pruebas.ok((select bool_and(prospecto) from public.clientes where nombre like 'Prospecto %'), 'PR1 Cliente nuevo nace como prospecto (aunque la app mande otra cosa)');
select pruebas.rechazo($$update public.clientes set prospecto = false where nombre = 'Prospecto Contado' returning id$$, 'PR2 La vendedora lo pasa a cliente por su cuenta');
select (public.crear_solicitud('remision', 'venta_directa', pruebas.cn('Prospecto Contado'), null, '[{"codigo":102,"cantidad":1}]', 'Contado', null, 'Efectivo', false, false, 0)).folio \g /dev/null
select pruebas.ok((select estado = 'pendiente' and public.es_contado(id) from public.solicitudes where id = pruebas.ult()), 'PR3 La vendedora genera el pedido de contado: queda pendiente (va al Flujo de trabajo)');
select pruebas.rechazo($$select public.aceptar_pedido(pruebas.ult(), 'pagó')$$, 'PR4 La vendedora acepta su propio pedido');
reset role;
set role authenticated; select pruebas.como('gerente') \g /dev/null
select pruebas.rechazo($$select public.autorizar_solicitud(pruebas.ult())$$, 'PR5 Gerente autoriza un pedido de contado (ahora lo acepta Cobranza)');
reset role;
set role authenticated; select pruebas.como('cobranza') \g /dev/null
select pruebas.rechazo($$select public.aceptar_pedido((select solicitud_id from public.creditos limit 1), 'pagó')$$, 'PR6 «Aceptar pedido» en uno financiado (eso va por crédito)');
select (public.aceptar_pedido(pruebas.ult(), 'Transferencia recibida')).estado \g /dev/null
select pruebas.ok((select estado = 'autorizada' and autorizada_por = auth.uid() and pedido_nota = 'Transferencia recibida' from public.solicitudes where id = pruebas.ult())
                  and exists (select 1 from public.documentos_venta where solicitud_id = pruebas.ult() and tipo = 'remision'),
                  'PR7 Cobranza acepta al recibir el pago: autorizada por Cobranza, con nota y remisión generada (pasa a almacén)');
select pruebas.ok((select not prospecto from public.clientes where nombre = 'Prospecto Contado'), 'PR8 Al aceptar el pedido, el prospecto entra a la base de clientes');
reset role;

\echo '================ Plazo de 1 semana: si no se acepta, se cancelan solas solicitud y cotización ================'
set role authenticated; select pruebas.como('vendedor1') \g /dev/null
select (public.guardar_cotizacion(null, pruebas.cn('Prospecto Vence'), false, '[{"codigo":102,"cantidad":2}]', 'confirmada')).folio \g /dev/null
select (public.crear_solicitud('remision', 'venta_directa', pruebas.cn('Prospecto Vence'), (select max(id) from public.cotizaciones), null, 'Contado', null, 'Efectivo', false, false, 0)).folio \g /dev/null
select (public.crear_solicitud('remision', 'venta_directa', pruebas.cn('Prospecto Vence'), null, '[{"codigo":102,"cantidad":1}]', 'Contado', null, 'Efectivo', false, false, 0)).folio \g /dev/null
reset role;
create temp table pv as select array_agg(id order by id) ids from public.solicitudes where cliente_id = pruebas.cn('Prospecto Vence');
grant select on pv to authenticated;
update public.solicitudes set creado_en = now() - interval '8 days' where id in (select unnest(ids) from pv);
-- uno financiado pendiente viejo: no se cancela por el plazo de contado
create temp table fin as select s.id from public.solicitudes s join public.creditos c on c.solicitud_id = s.id where s.estado = 'pendiente' limit 1;
grant select on fin to authenticated;
update public.solicitudes set creado_en = now() - interval '30 days' where id in (select id from fin);
set role authenticated; select pruebas.como('cobranza') \g /dev/null
select pruebas.rechazo($$select public.aceptar_pedido((select ids[2] from pv), 'pagó tarde')$$, 'PR9 Aceptar un pedido de hace más de una semana');
reset role;
set role authenticated; select pruebas.como('vendedor1') \g /dev/null
select public.cancelar_pedidos_vencidos() \g /dev/null
select pruebas.ok((select bool_and(estado = 'cancelada' and cancelada_motivo like 'Venció la semana sin pago%') from public.solicitudes where id in (select unnest(ids) from pv)),
                  'PR10 Pasada la semana sin pago, las solicitudes de contado se cancelan solas');
select pruebas.ok((select estado = 'cancelada' from public.cotizaciones where id = (select cotizacion_id from public.solicitudes where id = (select ids[1] from pv))),
                  'PR11 Y su cotización también: hay que volver a subirla');
select pruebas.ok((select prospecto from public.clientes where nombre = 'Prospecto Vence'), 'PR12 El cliente sigue como prospecto');
reset role;
select pruebas.ok((select estado = 'pendiente' from public.solicitudes where id in (select id from fin)) or not exists (select 1 from fin),
                  'PR13 Lo financiado no se cancela por el plazo de contado (sigue su proceso de crédito)');
\echo '================ El director también puede aceptar ================'
set role authenticated; select pruebas.como('vendedor1') \g /dev/null
select (public.crear_solicitud('remision', 'venta_directa', pruebas.cn('Prospecto Vence'), null, '[{"codigo":102,"cantidad":1}]', 'Contado', null, 'Efectivo', false, false, 0)).folio \g /dev/null
reset role;
set role authenticated; select pruebas.como('director') \g /dev/null
select pruebas.ok((public.aceptar_pedido(pruebas.ult(), null)).estado = 'autorizada', 'PR14 El director también acepta un pedido de contado');
reset role;
select pruebas.ok((select not prospecto from public.clientes where nombre = 'Prospecto Vence'), 'PR15 Y el prospecto pasa a cliente');
