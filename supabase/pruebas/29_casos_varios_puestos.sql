-- Varios puestos por usuario (script 34). Correr después de 28_casos_historial_previo.sql.
\set QUIET on
\pset footer off
\echo '================ Varios puestos por usuario ================'
reset role;
insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-0000000000a7', 'multi@prueba.mx'), ('00000000-0000-0000-0000-0000000000a8', 'multidir@prueba.mx');
\set M '''00000000-0000-0000-0000-0000000000a7'''
\set MD '''00000000-0000-0000-0000-0000000000a8'''
insert into public.checklist_puntos (rol, texto, orden) values ('almacen', 'VP punto almacén', 1), ('cobranza', 'VP punto cobranza', 1), ('entrega', 'VP punto entrega', 1);
insert into public.avisos (para_rol, tipo, titulo, mensaje) values ('cobranza', 'prueba', 'VP aviso cobranza', 'Prueba');

-- Alta con un puesto, como hasta hoy (llamada de 5 datos)
set role authenticated; select pruebas.como('gerente') \g /dev/null
select pruebas.ok((public.admin_guardar_usuario(p_id => :M, p_nombre => 'Multi', p_rol => 'almacen', p_activo => true, p_motivo => 'Alta')).puestos = '{almacen}', 'VP1 Alta con un solo puesto, igual que antes');
reset role;
set role authenticated; select pruebas.como('multi') \g /dev/null
select pruebas.ok(public.tiene_rol('almacen') and not public.tiene_rol('cobranza'), 'VP2 Con solo Almacén no tiene Cobranza');
select pruebas.ok((select count(*) from public.cobranza_cuentas) = 0, 'VP3 Con solo Almacén no ve cuentas de Cobranza');
select pruebas.rechazo('select public.kpi_cobranza(public.hoy_mx(), public.hoy_mx())', 'VP4 Con solo Almacén no abre los KPI de Cobranza');
reset role;

-- Usuario ya creado: se le agregan 2 puestos
set role authenticated; select pruebas.como('gerente') \g /dev/null
select pruebas.ok((public.admin_guardar_usuario(:M, 'Multi', 'almacen', true, 'Cubre tres áreas', '{cobranza,entrega,almacen,cobranza}')).puestos = '{almacen,cobranza,entrega}', 'VP5 A un usuario ya creado se le ponen 3 puestos (sin repetir)');
select pruebas.ok((select datos -> 'despues' -> 'puestos' = '["almacen","cobranza","entrega"]' from public.bitacora where entidad = 'perfiles' and entidad_id = :M order by id desc limit 1), 'VP6 La bitácora guarda todos los puestos');
reset role;
select count(*) as cuentas from public.cobranza_cuentas \gset
set role authenticated; select pruebas.como('multi') \g /dev/null
select pruebas.ok(public.tiene_rol('almacen') and public.tiene_rol('cobranza') and public.tiene_rol('entrega') and public.mi_rol() = 'almacen', 'VP7 Tiene los permisos de los tres; Almacén sigue de principal');
select pruebas.ok(:cuentas > 0 and (select count(*) from public.cobranza_cuentas) = :cuentas, 'VP8 Ahora sí ve las cuentas de Cobranza', :cuentas::text || ' cuentas');
select pruebas.ok(public.kpi_cobranza(public.hoy_mx(), public.hoy_mx()) is not null, 'VP9 Abre los KPI de Cobranza');
select pruebas.ok(not public.tiene_rol('vendedor') and not public.es_direccion() and (select count(*) from public.producto_costos) = 0, 'VP10 No gana lo que no le toca (ventas, dirección, costos)');
select pruebas.ok(exists (select 1 from public.avisos where titulo = 'VP aviso cobranza'), 'VP11 Le llegan los avisos de su puesto adicional');
select pruebas.ok((select count(*) = 3 from public.mi_checklist_hoy() where texto like 'VP punto%'), 'VP12 Una sola checklist con los puntos de los 3 puestos');
select pruebas.rechazo(format('select public.admin_guardar_usuario(%L, null, %L, true, %L, %L)', :M, 'almacen', 'x', '{director}'), 'VP13 No se da puestos a sí mismo');
reset role;

-- La app anterior (sin puestos adicionales) no los borra al editar
set role authenticated; select pruebas.como('gerente') \g /dev/null
select pruebas.ok((public.admin_guardar_usuario(p_id => :M, p_nombre => 'Multi Uno', p_rol => 'almacen', p_activo => true, p_motivo => 'Nombre')).puestos = '{almacen,cobranza,entrega}', 'VP14 Editar sin mandar adicionales los conserva');
select pruebas.rechazo(format('select public.admin_guardar_usuario(%L, null, %L, true, %L, %L)', :M, 'almacen', 'x', '{gerente_comercial}'), 'VP15 Gerente no da puesto de dirección como adicional');
select pruebas.rechazo(format('select public.admin_guardar_usuario(%L, null, null, false, %L, %L)', :M, 'x', '{cobranza}'), 'VP16 Adicionales sin puesto principal');
-- Vendedora como puesto adicional
select pruebas.ok((public.admin_guardar_usuario(:M, null, 'cobranza', true, 'También vende', '{vendedor}')).puestos = '{cobranza,vendedor}', 'VP17 Se cambian los puestos (cobranza + ventas)');
select pruebas.ok(exists (select 1 from public.vendedores_activos() where id = :M), 'VP18 Aparece entre los vendedores');
select pruebas.ok((public.guardar_meta(:M, 'mensual', public.hoy_mx(), 1000)).monto = 1000, 'VP19 Se le puede poner meta de ventas');
reset role;
set role authenticated; select pruebas.como('multi') \g /dev/null
insert into public.clientes (nombre, telefono, direccion) values ('Cliente de Multi', '6692000061', 'Calle Multi 61, Mazatlán');
select pruebas.ok((select vendedor_id = :M from public.clientes where nombre = 'Cliente de Multi'), 'VP20 Registra clientes suyos');
update public.clientes set direccion = 'Calle Multi 62, Mazatlán' where nombre = 'Cliente de Multi';
select pruebas.ok((select direccion like '%62%' from public.clientes where nombre = 'Cliente de Multi'), 'VP21 Edita a sus clientes');
select pruebas.ok((public.guardar_cotizacion(null, (select id from public.clientes where nombre = 'Cliente de Multi'), false, (select jsonb_build_array(jsonb_build_object('codigo', codigo, 'cantidad', 1, 'precio_aplicado', precio_lista)) from public.productos where activo and precio_lista > 0 order by codigo limit 1), 'en_espera')).vendedor_id = :M, 'VP22 Hace cotizaciones');
select pruebas.ok(jsonb_array_length(public.avance_metas() -> 'vendedores') = 1 and (public.rendimiento(public.hoy_mx(), public.hoy_mx()) ->> 'general') = 'false', 'VP23 En Rendimiento ve solo lo suyo');
select pruebas.rechazo(format('select public.eliminar_cotizacion(%s, %L)', (select max(id) from public.cotizaciones where vendedor_id = :M), 'x'), 'VP24 No elimina cotizaciones (solo director)');
reset role;

-- Dirección + ventas
set role authenticated; select pruebas.como('director') \g /dev/null
select pruebas.ok((public.admin_guardar_usuario(:MD, 'Multi Dir', 'vendedor', true, 'Gerente que vende', '{gerente_comercial}')).rol = 'gerente_comercial', 'VP25 Director da gerente + ventas; el de dirección queda como principal');
reset role;
set role authenticated; select pruebas.como('gerente') \g /dev/null
select pruebas.rechazo(format('select public.admin_guardar_usuario(%L, null, %L, true, %L, %L)', :MD, 'vendedor', 'x', '{}'), 'VP26 Un gerente no modifica a otro gerente aunque también venda');
reset role;
set role authenticated; select pruebas.como('multidir') \g /dev/null
select pruebas.ok((public.rendimiento(public.hoy_mx(), public.hoy_mx()) ->> 'general') = 'true' and jsonb_array_length(public.avance_metas() -> 'vendedores') > 1, 'VP27 Gerente que también vende sigue viendo a todo el equipo');
reset role;

-- Baja: pierde todo
set role authenticated; select pruebas.como('director') \g /dev/null
select public.admin_guardar_usuario(:M, null, 'cobranza', false, 'Baja') \g /dev/null
reset role;
set role authenticated; select pruebas.como('multi') \g /dev/null
select pruebas.ok(not public.tiene_rol('cobranza', 'vendedor') and (select count(*) from public.cobranza_cuentas) = 0, 'VP28 Dado de baja pierde los permisos de todos sus puestos');
reset role;
delete from public.avisos where titulo = 'VP aviso cobranza';
delete from public.checklist_marcas where texto like 'VP punto%';
delete from public.checklist_puntos where texto like 'VP punto%';
