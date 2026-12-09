-- Cadena de checklists, reasignar clientes y producto apartado (script 23). Correr después de 17_casos_prospectos_contado.sql.
\set QUIET on
\pset footer off
create or replace function pruebas.punto(p_like text) returns table (hecho boolean, texto text, por text) language sql as $$
  select hecho, texto, marcado_por from public.mi_checklist_hoy() where origen = 'auto' and texto like p_like $$;
grant execute on all functions in schema pruebas to authenticated;

\echo '================ Producto apartado: se aparta al aceptar, baja al surtir ================'
create temp table st0 as select * from public.stock_disponible() where codigo = 620; grant select on st0 to authenticated;
set role authenticated; select pruebas.como('vendedor1') \g /dev/null
select (public.crear_solicitud('remision', 'venta_directa', pruebas.cn('Prospecto Contado'), null, '[{"codigo":620,"cantidad":2}]', 'Contado', null, 'Efectivo', false, false, 0)).folio \g /dev/null
reset role;
create temp table ped as select pruebas.ult() id; grant select on ped to authenticated;
set role authenticated; select pruebas.como('cobranza') \g /dev/null
select pruebas.ok((select count(*) = 1 from pruebas.punto('Aceptar % pedido(s) de contado al recibir el pago') where hecho is null),
                  'CA1 La vendedora genera el pedido de contado → a Cobranza le aparece «Aceptar pedido» en su checklist');
select (public.aceptar_pedido((select id from ped), 'Efectivo recibido')).estado \g /dev/null
select pruebas.ok((select apartado = (select apartado from st0) + 2 and stock = (select stock from st0) and disponible = stock - apartado
                   from public.stock_disponible() where codigo = 620), 'ST1 Al aceptar el pedido se apartan 2 del 620; la existencia no cambia');
reset role;
set role authenticated; select pruebas.como('almacen') \g /dev/null
select pruebas.ok((select count(*) = 1 from pruebas.punto('Surtir % solicitud(es) autorizada(s)') where hecho is null), 'CA2 Cobranza acepta → a almacén le aparece «Surtir»');
select (public.surtir_solicitud((select id from ped))).estado \g /dev/null
select pruebas.ok((select apartado = (select apartado from st0) and stock = (select stock from st0) - 2 from public.stock_disponible() where codigo = 620),
                  'ST2 Al surtir baja la existencia y se libera lo apartado');
reset role;
set role authenticated; select pruebas.como('entrega') \g /dev/null
select pruebas.ok((select count(*) = 1 from pruebas.punto('Entregar % envío(s) en tránsito') where hecho is null), 'CA3 Almacén surte → a entrega le aparece «Entregar»');
reset role;
-- Si ya no hay pedidos de contado pendientes, el punto de Cobranza se marca solo
update public.solicitudes set estado = 'cancelada', cancelada_motivo = 'prueba' where estado = 'pendiente' and public.es_contado(id);
set role authenticated; select pruebas.como('cobranza') \g /dev/null
select pruebas.ok((select hecho and por is null from pruebas.punto('Aceptar % pedido(s) de contado%')), 'CA4 Cuando ya no hay pendiente, la app marca sola el punto (sin nombre de quien marcó)');
reset role;

\echo '================ Stock mínimo en la checklist de almacén y director ================'
update public.productos set stock_minimo = (select disponible from public.stock_disponible() where codigo = 620) where codigo = 620;
set role authenticated; select pruebas.como('almacen') \g /dev/null
select pruebas.ok((select count(*) = 1 from pruebas.punto('Revisar % producto(s) en o bajo el mínimo: %620%')), 'SM1 Producto en su mínimo → punto «Revisar» en la checklist de almacén con el código');
select pruebas.ok(exists (select 1 from public.v_alertas_stock where codigo = 620 and disponible <= stock_minimo), 'SM2 La alerta usa lo disponible (existencia − apartado)');
reset role;
set role authenticated; select pruebas.como('director') \g /dev/null
select pruebas.ok((select count(*) = 1 from pruebas.punto('% producto(s) en o bajo el mínimo: revisar compra con almacén')), 'SM3 El director también lo ve');
reset role;

\echo '================ Vendedor dado de baja: aviso y pasar todos sus clientes ================'
update public.perfiles set activo = false where usuario = 'vendedor2';
create temp table v2 as select count(*) n from public.clientes where vendedor_id = pruebas.uid('vendedor2'); grant select on v2 to authenticated;
set role authenticated; select pruebas.como('gerente') \g /dev/null
select pruebas.ok((select count(*) = 1 from pruebas.punto('Reasignar % cliente(s) de % (dado de baja) en Clientes') where hecho is null) and (select n from v2) > 0,
                  'RB1 Vendedor dado de baja con clientes → aviso en la checklist de gerente');
select pruebas.rechazo($$select public.reasignar_clientes(pruebas.uid('vendedor2'), pruebas.uid('vendedor1'), '')$$, 'RB2 Reasignar sin motivo');
select pruebas.rechazo($$select public.reasignar_clientes(pruebas.uid('vendedor1'), pruebas.uid('vendedor2'), 'x')$$, 'RB3 Pasar clientes a un vendedor dado de baja');
select pruebas.ok((select public.reasignar_clientes(pruebas.uid('vendedor2'), pruebas.uid('vendedor1'), 'Salió de la empresa')) = (select n from v2),
                  'RB4 «Pasar todos sus clientes a…» los mueve de una vez');
select pruebas.ok((select hecho from pruebas.punto('Reasignar % cliente(s) de %')), 'RB5 Y el aviso se marca solo');
reset role;
select pruebas.ok(not exists (select 1 from public.clientes where vendedor_id = pruebas.uid('vendedor2'))
                  and exists (select 1 from public.bitacora where accion = 'reasignar_clientes' and motivo = 'Salió de la empresa'), 'RB6 Ya no le quedan clientes y queda en bitácora');
set role authenticated; select pruebas.como('vendedor1') \g /dev/null
select pruebas.rechazo($$select public.reasignar_clientes(pruebas.uid('vendedor1'), pruebas.uid('vendedor1'), 'x')$$, 'RB7 Una vendedora reasigna clientes');
reset role;
update public.perfiles set activo = true where usuario = 'vendedor2';

\echo '================ Cotización confirmada → generar pedido ================'
set role authenticated; select pruebas.como('vendedor1') \g /dev/null
select (public.guardar_cotizacion(null, pruebas.cn('Prospecto Contado'), false, '[{"codigo":102,"cantidad":1}]', 'confirmada')).folio \g /dev/null
select pruebas.ok((select count(*) = 1 from pruebas.punto('Generar el pedido de % cotización(es) confirmada(s)') where hecho is null), 'CA5 Cotización confirmada sin pedido → «Generar el pedido» a la vendedora');
select (public.crear_solicitud('remision', 'venta_directa', pruebas.cn('Prospecto Contado'), (select max(id) from public.cotizaciones), null, 'Contado', null, 'Efectivo', false, false, 0)).folio \g /dev/null
select pruebas.ok((select coalesce(bool_or(hecho), false) or bool_or(texto = format('Generar el pedido de %s cotización(es) confirmada(s)',
                     (select count(*) from public.cotizaciones c where c.vendedor_id = auth.uid() and c.estado = 'confirmada'
                         and not exists (select 1 from public.solicitudes s where s.cotizacion_id = c.id and s.estado <> 'cancelada'))))
                   from pruebas.punto('Generar el pedido de %')), 'CA6 Al generarlo, el punto se actualiza solo (o se marca hecho si ya no quedan)');
reset role;
