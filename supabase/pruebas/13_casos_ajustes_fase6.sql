-- Casos de los ajustes de la Fase 6 (script 17). Correr después de 12_casos_fase6.sql.
\set QUIET on
\pset footer off
create or replace function pruebas.eq2() returns bigint language sql as $$ select id from public.equipos where numero_serie = 'PRUEBA-002' $$;
create or replace function pruebas.renta2(p_inicio date) returns bigint language sql as $$ select id from public.rentas where equipo_id = pruebas.eq2() and fecha_inicio = p_inicio and estado <> 'cancelada' $$;
grant execute on all functions in schema pruebas to authenticated;

\echo '================ 1) Tarifa fija de renta: la pone el director ================'
set role authenticated; select pruebas.como('director') \g /dev/null
insert into public.equipos (nombre, numero_serie) values ('Torre 2 (prueba)', 'PRUEBA-002');
insert into public.equipo_componentes (equipo_id, nombre, cantidad) values (pruebas.eq2(), 'Cámara (prueba 2)', 1);
select pruebas.ok((select count(*) = 1 from public.mi_checklist_hoy() where origen = 'auto' and texto = 'Poner la tarifa fija de renta de Torre 2 (prueba)'),
                  'TA1 Mientras la torre no tenga tarifa, el director tiene la tarea en su checklist');
reset role;
set role authenticated; select pruebas.como('gerente') \g /dev/null
select pruebas.rechazo($$select public.fijar_tarifa_equipo(pruebas.eq2(), 10000)$$, 'TF1 gerente_comercial pone la tarifa');
select pruebas.rechazo($$update public.equipos set tarifa = 1 where id = pruebas.eq2()$$, 'TF2 Cambiar la tarifa directo en la tabla');
reset role;
set role authenticated; select pruebas.como('vendedor1') \g /dev/null
select pruebas.rechazo($$select public.fijar_tarifa_equipo(pruebas.eq2(), 10000)$$, 'TF3 El vendedor pone la tarifa');
select pruebas.rechazo($$select public.crear_renta(pruebas.eq2(), pruebas.cn('Hospital R3'), date '2027-01-04', date '2027-01-04', null, false, 0, null)$$, 'TF4 Renta sin importe y sin tarifa');
reset role;
set role authenticated; select pruebas.como('director') \g /dev/null
select nombre, tarifa from public.fijar_tarifa_equipo(pruebas.eq2(), 10000);
select pruebas.ok((select tarifa = 10000 from public.equipos where id = pruebas.eq2()) and exists (select 1 from public.bitacora where accion = 'tarifa_renta' and datos ->> 'nueva' = '10000.00'),
                  'TF5 El director pone la tarifa fija de $10,000 y queda en bitácora');
reset role;
select pruebas.ok((select count(*) = 0 from public._puntos_auto((select id from public.perfiles where usuario = 'director'), 'director', public.hoy_mx()) where clave = 'tarifa:' || pruebas.eq2()),
                  'TA2 Con la tarifa puesta, la tarea ya no se genera');

\echo '================ 2) Importe: por omisión la tarifa; otro importe con motivo; IVA lo decide el cliente ================'
set role authenticated; select pruebas.como('vendedor1') \g /dev/null
select folio, importe, tarifa_base, con_iva, iva, total from public.crear_renta(pruebas.eq2(), pruebas.cn('Hospital R3'), date '2027-01-04', date '2027-01-04', null, false, 0, null);
select pruebas.ok((select importe = 10000 and tarifa_base = 10000 and not con_iva and total = 10000 from public.rentas where id = pruebas.renta2(date '2027-01-04')), 'RT1 Sin importe: toma la tarifa de $10,000, sin IVA');
select pruebas.rechazo($$select public.crear_renta(pruebas.eq2(), pruebas.cn('Hospital R3'), date '2027-01-06', date '2027-01-06', 8500, false, 0, null)$$, 'RT2 Importe distinto a la tarifa SIN motivo');
select folio, importe, tarifa_base from public.crear_renta(pruebas.eq2(), pruebas.cn('Hospital R3'), date '2027-01-06', date '2027-01-06', 8500, false, 0, 'Descuento por paquete de 3 cirugías');
select pruebas.ok((select importe = 8500 and tarifa_base = 10000 from public.rentas where id = pruebas.renta2(date '2027-01-06')), 'RT3 Importe de $8,500 con motivo (descuento): se acepta y guarda la tarifa de referencia');
reset role;
select pruebas.ok(exists (select 1 from public.bitacora where accion = 'renta_importe_distinto' and datos ->> 'importe' = '8500.00' and motivo = 'Descuento por paquete de 3 cirugías'),
                  'RT4 El importe distinto a la tarifa queda en bitácora con su motivo');
set role authenticated; select pruebas.como('vendedor1') \g /dev/null
select folio, importe, iva, total from public.crear_renta(pruebas.eq2(), pruebas.cn('Hospital R3'), date '2027-01-08', date '2027-01-08', null, false, 0, null, true);
select pruebas.ok((select con_iva and iva = 1600 and total = 11600 from public.rentas where id = pruebas.renta2(date '2027-01-08')), 'RT5 El cliente pide IVA: $10,000 + $1,600 = $11,600');
select pruebas.rechazo($$select public.crear_renta(pruebas.eq2(), pruebas.cn('Hospital R3'), date '2027-01-11', date '2027-01-11', null, true, 11600, null, true)$$, 'RT6 Anticipo igual al total con IVA');
select folio, total, anticipo from public.crear_renta(pruebas.eq2(), pruebas.cn('Hospital R3'), date '2027-01-11', date '2027-01-11', null, true, 1600, null, true);
reset role;
set role authenticated; select pruebas.como('almacen') \g /dev/null
insert into storage.objects (bucket_id, name) values ('evidencias', 'rentas/' || pruebas.renta2(date '2027-01-11') || '/salida/t.jpg');
select m.completo from public.registrar_salida_renta(pruebas.renta2(date '2027-01-11'), 'rentas/' || pruebas.renta2(date '2027-01-11') || '/salida/t.jpg',
  (select jsonb_agg(jsonb_build_object('componente_id', id, 'cantidad_presente', cantidad)) from public.equipo_componentes where equipo_id = pruebas.eq2())) m;
reset role;
set role authenticated; select pruebas.como('cobranza') \g /dev/null
select folio, total, anticipo, saldo, plazo_dias from public.v_cobranza_cuentas where renta_id = pruebas.renta2(date '2027-01-11');
select pruebas.ok((select total = 11600 and anticipo = 1600 and saldo = 10000 and plazo_dias = 30 from public.v_cobranza_cuentas where renta_id = pruebas.renta2(date '2027-01-11')),
                  'RT7 Renta a crédito con IVA: la cuenta es por el total con IVA ($11,600), saldo $10,000 a 30 días');
reset role;

\echo '================ 3) Checklist personal y por puesto ================'
set role authenticated; select pruebas.como('director') \g /dev/null
insert into public.checklist_puntos (rol, texto, orden) values ('vendedor', 'Punto del puesto vendedor (prueba)', 1);
insert into public.checklist_puntos (rol, usuario_id, texto, orden) values ('vendedor', pruebas.uid('vendedor1'), 'Visitar Hospital R3 (personal de prueba)', 2);
reset role;
set role authenticated; select pruebas.como('vendedor1') \g /dev/null
select texto, origen, hecho from public.mi_checklist_hoy();
select pruebas.ok((select count(*) = 1 from public.mi_checklist_hoy() where origen = 'puesto' and texto = 'Punto del puesto vendedor (prueba)')
              and (select count(*) = 1 from public.mi_checklist_hoy() where origen = 'personal' and texto = 'Visitar Hospital R3 (personal de prueba)'),
                  'CP1 Vendedor 1 ve el punto de su puesto y su punto personal');
select public.marcar_checklist((select marca_id from public.mi_checklist_hoy() where texto = 'Punto del puesto vendedor (prueba)'), true);
reset role;
set role authenticated; select pruebas.como('vendedor2') \g /dev/null
select pruebas.ok((select count(*) = 1 from public.mi_checklist_hoy() where texto = 'Punto del puesto vendedor (prueba)' and hecho is null)
              and (select count(*) = 0 from public.mi_checklist_hoy() where origen = 'personal'),
                  'CP2 Vendedor 2 tiene su propia checklist: el punto del puesto sin marcar y sin el personal de Vendedor 1');
select pruebas.rechazo($$select public.marcar_checklist((select m.id from public.checklist_marcas m join public.checklist_dia d on d.id = m.checklist_id where d.usuario_id = pruebas.uid('vendedor1') limit 1), true)$$,
                       'CP3 Vendedor 2 marca la checklist de Vendedor 1');
select pruebas.ok((select count(*) = 0 from public.checklist_dia where usuario_id = pruebas.uid('vendedor1')), 'CP4 Vendedor 2 no ve la checklist de Vendedor 1');
reset role;
set role authenticated; select pruebas.como('gerente') \g /dev/null
select rol, nombre, total, hechos, sin_marcar from public.checklists_pendientes() where rol = 'vendedor';
select pruebas.ok((select count(*) = 2 from public.checklists_pendientes() where rol = 'vendedor')
              and (select not pendientes @> '[{"texto": "Punto del puesto vendedor (prueba)"}]' from public.checklists_pendientes() where usuario_id = pruebas.uid('vendedor1'))
              and (select pendientes @> '[{"texto": "Punto del puesto vendedor (prueba)", "estado": "sin_marcar"}]' from public.checklists_pendientes() where usuario_id = pruebas.uid('vendedor2')),
                  'CP5 Pendientes al cierre por persona: Vendedor 1 ya lo hizo, Vendedor 2 lo tiene sin marcar');
select pruebas.ok((select count(*) = 1 from public.checklist_dia where fecha = public.hoy_mx() and usuario_id = pruebas.uid('vendedor1')), 'CP6 Una sola checklist por persona por día');
reset role;

\echo '================ 4) Puntos automáticos de la app ================'
set role authenticated; select pruebas.como('gerente') \g /dev/null
select public.guardar_meta(pruebas.uid('vendedor2'), 'mensual', public.hoy_mx(), 50000000) \g /dev/null
select public.guardar_meta(pruebas.uid('vendedor1'), 'mensual', public.hoy_mx(), 1) \g /dev/null
reset role;
set role authenticated; select pruebas.como('vendedor2') \g /dev/null
select public.generar_checklists() \g /dev/null
select texto from public.mi_checklist_hoy() where origen = 'auto';
select pruebas.ok((select count(*) = 1 from public.mi_checklist_hoy() where origen = 'auto' and texto like 'Tus ventas van bajas%busca prospectos nuevos'),
                  'AU1 Ventas por debajo de lo esperado para su meta: la app le pone «buscar prospectos»');
select public.marcar_checklist((select marca_id from public.mi_checklist_hoy() where origen = 'auto' and texto like 'Tus ventas van bajas%'), true);
select pruebas.ok((select hecho from public.mi_checklist_hoy() where origen = 'auto' and texto like 'Tus ventas van bajas%') and (select count(*) = 1 from public.mi_checklist_hoy() where texto like 'Tus ventas van bajas%'),
                  'AU2 El punto automático se marca como cualquier otro y no se duplica al volver a abrir');
reset role;
set role authenticated; select pruebas.como('vendedor1') \g /dev/null
select pruebas.ok((select count(*) = 0 from public.mi_checklist_hoy() where texto like 'Tus ventas van bajas%'), 'AU3 Vendedor que va arriba de su meta: sin punto de prospectos');
reset role;
-- Renta que sale mañana: almacén y entrega tienen «preparar la salida»
set role authenticated; select pruebas.como('director') \g /dev/null
select folio from public.crear_renta(pruebas.eq2(), pruebas.cn('Hospital R3'), public.hoy_mx() + 1, public.hoy_mx() + 1, null, false, 0, null);
reset role;
set role authenticated; select pruebas.como('almacen') \g /dev/null
select texto from public.mi_checklist_hoy() where origen = 'auto';
select pruebas.ok((select count(*) = 1 from public.mi_checklist_hoy() where origen = 'auto' and texto like 'Preparar la salida de Torre 2 (prueba)%'),
                  'AU4 Renta que sale mañana: almacén tiene «Preparar la salida» en su checklist');
reset role;
select pruebas.ok((select count(*) = 0 from public._puntos_auto(pruebas.uid('cobranza'), 'cobranza', public.hoy_mx()) where clave = 'surtir')
              and (select bool_and(clave not like 'salida:%') from public._puntos_auto(pruebas.uid('vendedor1'), 'vendedor', public.hoy_mx())) is not false,
                  'AU5 Cada puesto recibe solo los puntos automáticos de su trabajo');
select pruebas.ok((select count(*) = 1 from public._puntos_auto(pruebas.uid('director'), 'director', public.hoy_mx()) where texto = 'Poner la tarifa fija de renta de Torre Stryker (prueba)'),
                  'AU6 La torre sin tarifa sigue dándole la tarea al director');
set role authenticated; select pruebas.como('vendedor1') \g /dev/null
select pruebas.rechazo($$select * from public._puntos_auto(auth.uid(), 'vendedor', public.hoy_mx())$$, 'AU7 Llamar directo a la función interna de puntos automáticos');
reset role;
