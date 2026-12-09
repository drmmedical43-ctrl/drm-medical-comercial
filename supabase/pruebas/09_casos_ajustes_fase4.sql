-- Ajustes de la Fase 4 (script 13, respuestas del 2026-12-09). Correr después de 08_casos_fase4.sql.
\set QUIET on
\pset footer off
set role authenticated; select pruebas.como('vendedor1') \g /dev/null
insert into public.clientes (nombre, tipo_persona, telefono, direccion, rfc, direccion_fiscal) values
  ('Clínica MM10', 'PF', '6691000007', 'Calle MM10 #7, Mazatlán', 'MMDI800101AB1', 'Calle MM10 #7, Mazatlán'),
  ('Cirugía Plazo', 'PF', '6691000008', 'Calle CP #8, Mazatlán', 'CPLA800101AB1', 'Calle CP #8, Mazatlán');
reset role;
insert into public.cliente_documentos (cliente_id, tipo, storage_path)
select c.id, t::public.tipo_documento, c.id || '/' || t || '.jpg'
  from public.clientes c, unnest(array['ine_frente','ine_reverso','constancia_fiscal','comprobante_domicilio']) t
 where c.nombre in ('Clínica MM10', 'Cirugía Plazo');

\echo '================ Saldo a favor: el cliente decide, Cobranza autoriza ================'
set role authenticated; select pruebas.como('vendedor1') \g /dev/null
select s.folio, s.total from public.crear_solicitud('factura','venta_directa', pruebas.cn('Cirugía Saldo a Favor'), null, '[{"codigo":2,"cantidad":10}]', 'PPD','G03','99 Por definir', true, false, 0) s;
reset role;
set role authenticated; select pruebas.como('cobranza') \g /dev/null
select (public.decidir_credito(pruebas.cred(), 'aceptado', null, null)).estado \g /dev/null
reset role;
set role authenticated; select pruebas.como('gerente') \g /dev/null
select (public.autorizar_solicitud(pruebas.ult())).estado \g /dev/null
select pruebas.rechazo($$select public.usar_saldo_favor((select id from public.saldos_favor where cliente_id = pruebas.cn('Cirugía Saldo a Favor')), 'aplicacion', 1000, (select id from public.cobranza_cuentas where solicitud_id = pruebas.ult()), 'El cliente pide aplicarlo')$$, 'SF8 gerente_comercial autoriza el uso del saldo a favor');
reset role;
set role authenticated; select pruebas.como('vendedor1') \g /dev/null
select pruebas.rechazo($$select public.usar_saldo_favor((select id from public.saldos_favor), 'devolucion', 100, null, 'x')$$, 'SF9 El vendedor usa el saldo a favor');
reset role;
set role authenticated; select pruebas.como('cobranza') \g /dev/null
select id, cliente, folio, monto, aplicado, devuelto, disponible from public.v_saldos_favor;
select pruebas.rechazo($$select public.usar_saldo_favor((select id from public.saldos_favor where cliente_id = pruebas.cn('Cirugía Saldo a Favor')), 'aplicacion', 1000, (select id from public.cobranza_cuentas where solicitud_id = pruebas.ult()), '')$$, 'SF10 Sin anotar qué decidió el cliente');
select pruebas.rechazo($$select public.usar_saldo_favor((select id from public.saldos_favor where cliente_id = pruebas.cn('Cirugía Saldo a Favor')), 'devolucion', 2520.01, null, 'Devolver todo')$$, 'SF11 Más que el saldo a favor disponible ($2,520)');
select pruebas.rechazo($$select public.usar_saldo_favor((select id from public.saldos_favor where cliente_id = pruebas.cn('Cirugía Saldo a Favor')), 'aplicacion', 100, (select id from public.cobranza_cuentas where cliente_id = pruebas.cn('Hospital R3') order by id limit 1), 'A otro cliente')$$, 'SF12 Aplicar a la cuenta de otro cliente');
select m.tipo, m.monto, p.tipo as pago, p.origen from public.usar_saldo_favor((select id from public.saldos_favor where cliente_id = pruebas.cn('Cirugía Saldo a Favor')), 'aplicacion', 1000,
  (select id from public.cobranza_cuentas where solicitud_id = pruebas.ult()), 'El cliente pidió aplicar $1,000 a su factura nueva') m join public.cobranza_pagos p on p.id = m.pago_id;
select pruebas.ok((select saldo = 16400 and pagado = 1000 from public.v_cobranza_cuentas where solicitud_id = pruebas.ult()), 'SF13 Aplicar $1,000 a la cuenta de $17,400 deja saldo de $16,400');
select (public.usar_saldo_favor((select id from public.saldos_favor where cliente_id = pruebas.cn('Cirugía Saldo a Favor')), 'devolucion', 520, null, 'El cliente pidió que se le devuelvan $520 por transferencia')).tipo;
select monto, aplicado, devuelto, disponible from public.v_saldos_favor where cliente_id = pruebas.cn('Cirugía Saldo a Favor');
select pruebas.ok((select aplicado = 1000 and devuelto = 520 and disponible = 1000 from public.v_saldos_favor where cliente_id = pruebas.cn('Cirugía Saldo a Favor')), 'SF14 Disponible $2,520 − $1,000 aplicado − $520 devuelto = $1,000');
select pruebas.ok((select (h ->> 'saldo_a_favor')::numeric = 1000 from public.historial_credito_cliente(pruebas.cn('Cirugía Saldo a Favor')) h), 'SF15 El historial muestra el saldo a favor disponible ($1,000)');
select pruebas.ok((select (k ->> 'saldo_favor_aplicado')::numeric = 1000 and (k ->> 'cobrado')::numeric = 20000 from public.kpi_cobranza(public.hoy_mx(), public.hoy_mx()) k), 'SF16 Aplicar saldo a favor no suma a «Cobrado» (sigue $20,000) y se reporta aparte');
reset role;
select pruebas.ok((select count(*) = 2 from public.bitacora where accion = 'uso_saldo_favor'), 'SF17 Aplicación y devolución quedan en bitácora con la decisión del cliente');
select pruebas.rechazo($$update public.saldo_favor_movimientos set monto = 1$$, 'SF18 Editar un movimiento de saldo a favor');

\echo '================ Monto menor que baja a $10,000 o menos: la cuenta se abre con nivel C ================'
set role authenticated; select pruebas.como('vendedor1') \g /dev/null
select s.folio, s.total, s.monto_financiado from public.crear_solicitud('factura','venta_directa', pruebas.cn('Clínica MM10'), null, '[{"codigo":9001,"cantidad":1}]', 'PPD','G03','99 Por definir', true, false, 0) s;
reset role;
set role authenticated; select pruebas.como('cobranza') \g /dev/null
select (public.decidir_credito(pruebas.cred(), 'aceptado_monto_menor', 15000, 'Aprobamos $15,000')).estado \g /dev/null
reset role;
set role authenticated; select pruebas.como('vendedor1') \g /dev/null
select c.financiado_final, c.nivel_final, c.plazo_final from public.cubrir_monto_menor(pruebas.ult(), 21000, null, 'El cliente da $21,000 de anticipo') c;
reset role;
set role authenticated; select pruebas.como('gerente') \g /dev/null
select (public.autorizar_solicitud(pruebas.ult())).estado \g /dev/null
reset role;
set role authenticated; select pruebas.como('cobranza') \g /dev/null
select folio, total, anticipo, saldo, plazo_dias from public.v_cobranza_cuentas where solicitud_id = pruebas.ult();
select pruebas.ok((select total = 30000 and anticipo = 21000 and saldo = 9000 and plazo_dias = 30 from public.v_cobranza_cuentas where solicitud_id = pruebas.ult()),
                  'MM12 Total $30,000 con anticipo $21,000 → financiado $9,000: la cuenta se abre igual, nivel C a 30 días');
reset role;

\echo '================ A8: el plazo se recalcula con R4 sobre lo financiado real ================'
set role authenticated; select pruebas.como('vendedor1') \g /dev/null
select s.folio, s.total as estimado, c.nivel, c.plazo_dias from public.crear_solicitud('factura','cirugia_programada', pruebas.cn('Cirugía Plazo'), null, '[{"codigo":2,"cantidad":30}]',
  'PPD','G03','99 Por definir', true, false, 0, public.hoy_mx() + 2, 'Cirugía larga') s join public.creditos c on c.solicitud_id = s.id;
reset role;
set role authenticated; select pruebas.como('cobranza') \g /dev/null
select (public.decidir_credito(pruebas.cred(), 'aceptado', null, null)).estado \g /dev/null
reset role;
set role authenticated; select pruebas.como('director') \g /dev/null
select (public.autorizar_solicitud(pruebas.ult())).estado \g /dev/null
reset role;
set role authenticated; select pruebas.como('almacen') \g /dev/null
select public.ajustar_stock(2, (select stock from public.productos where codigo = 2) + 30, 5, 'Reposición de prueba') \g /dev/null
select (public.surtir_solicitud(pruebas.ult())).estado \g /dev/null
reset role;
set role authenticated; select pruebas.como('entrega') \g /dev/null
insert into storage.objects (bucket_id, name) select 'evidencias', 'envios/' || id || '/cp.jpg' from public.envios order by id desc limit 1;
select (public.marcar_entregado((select id from public.envios order by id desc limit 1), 'envios/' || (select id from public.envios order by id desc limit 1) || '/cp.jpg')).estado \g /dev/null
reset role;
set role authenticated; select pruebas.como('almacen') \g /dev/null
select (public.registrar_consumo(pruebas.ult(), jsonb_build_array(jsonb_build_object('solicitud_item_id', (select max(id) from public.solicitud_items), 'consumida', 10, 'buen_estado', 20, 'danada', 0)))).estado \g /dev/null
reset role;
set role authenticated; select pruebas.como('cobranza') \g /dev/null
select plazo_dias as plazo_provisional from public.cobranza_cuentas where solicitud_id = pruebas.ult();
select d.total from public.generar_a8(pruebas.ult()) d;
select folio, total, saldo, plazo_dias, seccion, provisional from public.v_cobranza_cuentas where solicitud_id = pruebas.ult();
select pruebas.ok((select total = 17400 and plazo_dias = 30 and seccion = '30' and not provisional from public.v_cobranza_cuentas where solicitud_id = pruebas.ult()),
                  'A8-1 Estimado $52,200 (nivel A, 90 días); consumo real $17,400 → nivel C: la cuenta queda a 30 días');
select pruebas.rechazo($$select public.restructurar_plazo((select id from public.cobranza_cuentas where solicitud_id = pruebas.ult()), 30, 'igual')$$, 'A8-2 Restructurar al mismo plazo que ya tiene');
reset role;
select pruebas.rechazo($$update public.cobranza_cuentas set plazo_dias = 45 where solicitud_id = pruebas.ult()$$, 'A8-3 Cambiar el plazo de una cuenta definitiva sin restructura');
