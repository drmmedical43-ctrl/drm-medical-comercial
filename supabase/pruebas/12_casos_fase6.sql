-- Casos de la Fase 6 (renta de equipo y checklists). Correr después de 11_casos_metas.sql.
\set QUIET on
\pset footer off
create or replace function pruebas.renta(p_inicio date) returns bigint language sql as $$ select id from public.rentas where fecha_inicio = p_inicio and estado <> 'cancelada' order by id desc limit 1 $$;
grant execute on all functions in schema pruebas to authenticated;

\echo '================ Equipo de prueba: torre con sus componentes (los captura dirección) ================'
set role authenticated; select pruebas.como('director') \g /dev/null
insert into public.equipos (nombre, numero_serie) values ('Torre Stryker (prueba)', 'PRUEBA-001');
insert into public.equipo_componentes (equipo_id, nombre, cantidad)
select (select id from public.equipos where numero_serie = 'PRUEBA-001'), n, c from (values ('Componente A (prueba)', 1), ('Componente B (prueba)', 1), ('Cable (prueba)', 2)) v(n, c);
select e.nombre, c.nombre as componente, c.cantidad from public.equipos e join public.equipo_componentes c on c.equipo_id = e.id order by c.id;
reset role;
set role authenticated; select pruebas.como('vendedor1') \g /dev/null
select pruebas.rechazo($$insert into public.equipos (nombre) values ('Otra torre')$$, 'EQ1 El vendedor da de alta un equipo');
select pruebas.rechazo($$update public.equipos set estado = 'baja'$$, 'EQ2 Cambiar el estado de un equipo a mano');
reset role;

\echo '================ Calendario: la base rechaza traslapes ================'
set role authenticated; select pruebas.como('vendedor1') \g /dev/null
select r.folio, r.fecha_inicio, r.fecha_fin, r.importe from public.crear_renta((select id from public.equipos where numero_serie = 'PRUEBA-001'), pruebas.cn('Hospital R3'), date '2026-12-10', date '2026-12-11', 8000, false, 0, 'Laparoscopía') r;
select pruebas.ok((select folio like 'REN-%' and estado = 'reservada' from public.rentas where id = pruebas.renta(date '2026-12-10')), 'RN0 Renta del 10 al 11 de diciembre con folio REN-');
select pruebas.rechazo($$select public.crear_renta((select id from public.equipos where numero_serie = 'PRUEBA-001'), pruebas.cn('Clínica R2'), date '2026-12-11', date '2026-12-11', 5000, false, 0, null)$$, 'RN1 Otra renta de la misma torre el 11 de diciembre');
select r.folio from public.crear_renta((select id from public.equipos where numero_serie = 'PRUEBA-001'), pruebas.cn('Hospital R3'), date '2026-12-12', date '2026-12-13', 12000, true, 2000, 'A crédito') r;
select pruebas.ok(true, 'RN1b La renta del 12 al 13 sí se acepta (sin traslape) y a crédito con papelería completa');
select pruebas.rechazo($$select public.crear_renta((select id from public.equipos where numero_serie = 'PRUEBA-001'), pruebas.cn('Hospital R3'), date '2026-12-20', date '2026-12-20', 0, false, 0, null)$$, 'RN3 Renta sin importe');
select pruebas.rechazo($$select public.crear_renta((select id from public.equipos where numero_serie = 'PRUEBA-001'), pruebas.cn('Mostrador contado'), date '2026-12-20', date '2026-12-20', 3000, true, 0, null)$$, 'RN4 Renta a crédito a cliente sin RFC ni papelería');
select count(*) as fechas_ocupadas from public.ocupacion_equipo((select id from public.equipos where numero_serie = 'PRUEBA-001'));
reset role;
set role authenticated; select pruebas.como('vendedor2') \g /dev/null
select pruebas.rechazo($$select public.crear_renta((select id from public.equipos where numero_serie = 'PRUEBA-001'), pruebas.cn('Hospital R3'), date '2026-12-25', date '2026-12-25', 3000, false, 0, null)$$, 'RN5 Rentar a un cliente de otro vendedor');
select pruebas.ok((select count(*) = 2 from public.ocupacion_equipo((select id from public.equipos where numero_serie = 'PRUEBA-001'))) and (select count(*) = 0 from public.rentas),
                  'RN6 Otro vendedor ve las fechas ocupadas de la torre, pero no las rentas ni los clientes');
reset role;

\echo '================ Salida con foto y revisión componente por componente ================'
set role authenticated; select pruebas.como('almacen') \g /dev/null
insert into storage.objects (bucket_id, name) values ('evidencias', 'rentas/' || pruebas.renta(date '2026-12-10') || '/salida/torre.jpg');
select pruebas.rechazo($$select public.registrar_salida_renta(pruebas.renta(date '2026-12-10'), '', '[]')$$, 'RS1 Salida sin foto');
select pruebas.rechazo($$select public.registrar_salida_renta(pruebas.renta(date '2026-12-10'), 'rentas/' || pruebas.renta(date '2026-12-10') || '/salida/no-subida.jpg', '[]')$$, 'RS2 Salida con una foto que no se subió');
select pruebas.rechazo($$select public.registrar_salida_renta(pruebas.renta(date '2026-12-10'), 'rentas/' || pruebas.renta(date '2026-12-10') || '/salida/torre.jpg',
  (select jsonb_agg(jsonb_build_object('componente_id', id, 'cantidad_presente', cantidad)) from public.equipo_componentes where nombre <> 'Cable (prueba)'))$$, 'RS3 Salida sin revisar todos los componentes');
select pruebas.rechazo($$select public.registrar_salida_renta(pruebas.renta(date '2026-12-10'), 'rentas/' || pruebas.renta(date '2026-12-10') || '/salida/torre.jpg',
  (select jsonb_agg(jsonb_build_object('componente_id', id, 'cantidad_presente', case when nombre = 'Cable (prueba)' then 1 else cantidad end)) from public.equipo_componentes))$$, 'RS4 Salida incompleta');
select m.tipo, m.completo from public.registrar_salida_renta(pruebas.renta(date '2026-12-10'), 'rentas/' || pruebas.renta(date '2026-12-10') || '/salida/torre.jpg',
  (select jsonb_agg(jsonb_build_object('componente_id', id, 'cantidad_presente', cantidad)) from public.equipo_componentes)) m;
select pruebas.ok((select estado = 'en_curso' from public.rentas where id = pruebas.renta(date '2026-12-10')), 'RS5 Salida completa con foto: la renta queda en curso');
reset role;
set role authenticated; select pruebas.como('vendedor1') \g /dev/null
select pruebas.rechazo($$select public.registrar_regreso_renta(pruebas.renta(date '2026-12-10'), 'x', '[]')$$, 'RS6 El vendedor registra el regreso');
reset role;

\echo '================ Regreso: sin foto se rechaza; incompleto → revisión y aviso ================'
set role authenticated; select pruebas.como('entrega') \g /dev/null
select pruebas.rechazo($$select public.registrar_regreso_renta(pruebas.renta(date '2026-12-10'), null, '[]')$$, 'RG1 Registrar el regreso SIN foto');
insert into storage.objects (bucket_id, name) values ('evidencias', 'rentas/' || pruebas.renta(date '2026-12-10') || '/regreso/torre.jpg');
select m.tipo, m.completo from public.registrar_regreso_renta(pruebas.renta(date '2026-12-10'), 'rentas/' || pruebas.renta(date '2026-12-10') || '/regreso/torre.jpg',
  (select jsonb_agg(jsonb_build_object('componente_id', id, 'cantidad_presente', case when nombre = 'Cable (prueba)' then 1 else cantidad end, 'notas', case when nombre = 'Cable (prueba)' then 'Falta un cable' end)) from public.equipo_componentes),
  'Regresó con un cable de menos') m;
reset role;
select e.estado as equipo, r.estado as renta from public.equipos e join public.rentas r on r.equipo_id = e.id where r.id = pruebas.renta(date '2026-12-10');
select pruebas.ok((select estado = 'en_revision' from public.equipos where numero_serie = 'PRUEBA-001'), 'RG2 Regreso con un componente faltante: el equipo queda en revisión');
select para_rol, titulo, mensaje from public.avisos where tipo = 'regreso_incompleto_renta' order by para_rol;
select pruebas.ok((select count(*) = 2 and bool_and(atendido_en is null) and array_agg(para_rol::text order by para_rol::text) = array['director', 'gerente_comercial'] from public.avisos where tipo = 'regreso_incompleto_renta'),
                  'RG3 Llega aviso a gerente_comercial y a director');
select pruebas.ok((select count(*) = 1 from public.bitacora where accion = 'regreso_incompleto_renta' and datos ->> 'faltantes' like 'Cable (prueba) (1 de 2)%'), 'RG4 Queda en bitácora con lo que faltó');
set role authenticated; select pruebas.como('gerente') \g /dev/null
select pruebas.ok((select count(*) = 1 from public.avisos where atendido_en is null), 'RG5 El gerente_comercial ve su aviso (banner)');
reset role;
set role authenticated; select pruebas.como('almacen') \g /dev/null
select pruebas.ok((select count(*) = 0 from public.avisos), 'RG6 Almacén no ve ese aviso');
reset role;
set role authenticated; select pruebas.como('vendedor1') \g /dev/null
select pruebas.rechazo($$select public.crear_renta((select id from public.equipos where numero_serie = 'PRUEBA-001'), pruebas.cn('Hospital R3'), date '2026-12-28', date '2026-12-28', 3000, false, 0, null)$$, 'RG7 Rentar un equipo en revisión');
reset role;
set role authenticated; select pruebas.como('almacen') \g /dev/null
select pruebas.rechazo($$select public.liberar_equipo((select id from public.equipos where numero_serie = 'PRUEBA-001'), 'Ya llegó el cable')$$, 'RG8 Almacén libera el equipo');
reset role;
set role authenticated; select pruebas.como('gerente') \g /dev/null
select (public.liberar_equipo((select id from public.equipos where numero_serie = 'PRUEBA-001'), 'El cliente regresó el cable faltante')).estado;
select pruebas.ok((select count(*) = 0 from public.avisos where atendido_en is null), 'RG9 Al liberar el equipo, el aviso queda atendido');
reset role;

\echo '================ Cargo de la renta a crédito: su cuenta en Cobranza ================'
set role authenticated; select pruebas.como('almacen') \g /dev/null
insert into storage.objects (bucket_id, name) values ('evidencias', 'rentas/' || pruebas.renta(date '2026-12-12') || '/salida/t.jpg');
select m.completo from public.registrar_salida_renta(pruebas.renta(date '2026-12-12'), 'rentas/' || pruebas.renta(date '2026-12-12') || '/salida/t.jpg',
  (select jsonb_agg(jsonb_build_object('componente_id', id, 'cantidad_presente', cantidad)) from public.equipo_componentes)) m;
reset role;
set role authenticated; select pruebas.como('cobranza') \g /dev/null
select origen, folio, total, anticipo, saldo, plazo_dias, estado from public.v_cobranza_cuentas where renta_id = pruebas.renta(date '2026-12-12');
select pruebas.ok((select origen = 'renta' and folio like 'REN-%' and total = 12000 and anticipo = 2000 and saldo = 10000 and plazo_dias = 30 from public.v_cobranza_cuentas where renta_id = pruebas.renta(date '2026-12-12')),
                  'RC1 Renta a crédito de $12,000 con anticipo de $2,000: cuenta REN- de $10,000 a 30 días en Cobranza');
reset role;
set role authenticated; select pruebas.como('vendedor1') \g /dev/null
select pruebas.rechazo($$select public.cancelar_renta(pruebas.renta(date '2026-12-12'), 'ya no')$$, 'RC2 Cancelar una renta que ya salió');
reset role;

\echo '================ Checklists diarias por puesto ================'
set role authenticated; select pruebas.como('director') \g /dev/null
insert into public.checklist_puntos (rol, texto, orden) values ('almacen', 'Punto de prueba 1 (los reales los define DRM)', 1), ('almacen', 'Punto de prueba 2', 2), ('entrega', 'Punto de prueba de entrega', 1);
reset role;
set role authenticated; select pruebas.como('vendedor1') \g /dev/null
select pruebas.rechazo($$insert into public.checklist_puntos (rol, texto) values ('vendedor', 'Me lo pongo yo')$$, 'CK1 El vendedor captura puntos de checklist');
reset role;
set role authenticated; select pruebas.como('almacen') \g /dev/null
select texto, hecho from public.mi_checklist_hoy();
select pruebas.ok((select count(*) = 2 and bool_and(hecho is null) from public.mi_checklist_hoy() where origen = 'puesto'), 'CK2 Al abrir la app, Almacén ve su checklist de HOY ya generada (2 puntos sin marcar)');
select pruebas.ok((select count(*) = 1 and min(fecha) = public.hoy_mx() from public.checklist_dia where usuario_id = auth.uid()), 'CK3 La checklist es del día de hoy y solo una por persona');
select public.marcar_checklist((select marca_id from public.mi_checklist_hoy() where orden = 1), true);
select texto, hecho, marcado_por, marcado_en is not null as con_hora from public.mi_checklist_hoy();
select pruebas.ok((select hecho and marcado_por = 'almacen' and marcado_en is not null from public.mi_checklist_hoy() where orden = 1), 'CK4 Marcar hecho guarda quién y a qué hora');
select pruebas.rechazo($$update public.checklist_marcas set hecho = true$$, 'CK5 Marcar directo en la tabla (sin la función)');
reset role;
set role authenticated; select pruebas.como('entrega') \g /dev/null
select pruebas.rechazo($$select public.marcar_checklist((select m.id from public.checklist_marcas m join public.checklist_dia d on d.id = m.checklist_id where d.rol = 'almacen' limit 1), true)$$, 'CK6 Entrega marca la checklist de Almacén');
select public.marcar_checklist((select marca_id from public.mi_checklist_hoy() where origen = 'puesto' limit 1), false);
reset role;
set role authenticated; select pruebas.como('gerente') \g /dev/null
select rol, nombre, total, hechos, no_hechos, sin_marcar, pendientes from public.checklists_pendientes() where total > 0;
select pruebas.ok((select hechos = 1 and pendientes @> '[{"texto": "Punto de prueba 2", "estado": "sin_marcar"}]' and not pendientes @> '[{"texto": "Punto de prueba 1 (los reales los define DRM)"}]' from public.checklists_pendientes() where rol = 'almacen')
                  and (select no_hechos = 1 and pendientes @> '[{"texto": "Punto de prueba de entrega", "estado": "no_hecho"}]' from public.checklists_pendientes() where rol = 'entrega'),
                  'CK7 Al cierre, gerente_comercial ve los pendientes: Almacén 1 sin marcar, Entrega 1 «no hecho»');
reset role;
set role authenticated; select pruebas.como('vendedor1') \g /dev/null
select pruebas.rechazo($$select * from public.checklists_pendientes()$$, 'CK8 El vendedor ve los pendientes de todos');
reset role;
-- Un punto nuevo capturado a media mañana aparece en la checklist de hoy
set role authenticated; select pruebas.como('director') \g /dev/null
insert into public.checklist_puntos (rol, texto, orden) values ('almacen', 'Punto de prueba 3', 3);
reset role;
set role authenticated; select pruebas.como('almacen') \g /dev/null
select pruebas.ok((select count(*) = 3 from public.mi_checklist_hoy() where origen = 'puesto') and (select hecho from public.mi_checklist_hoy() where orden = 1), 'CK9 Un punto que dirección agrega hoy aparece en la checklist de hoy sin perder las marcas');
reset role;
