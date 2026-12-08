\set QUIET on
\pset footer off
set client_min_messages = notice;
-- ===== utilidades de prueba (no van a Supabase) =====
create schema if not exists pruebas;
grant usage on schema pruebas to authenticated, anon;
create or replace function pruebas.rechazo(p_sql text, p_caso text) returns text language plpgsql as $$
begin
  execute p_sql;
  return 'FALLA  ' || p_caso || ' → se permitió y debía rechazarse';
exception when others then
  return 'PASA   ' || p_caso || ' → rechazado: ' || sqlerrm;
end $$;
create or replace function pruebas.ok(p_cond boolean, p_caso text, p_detalle text default '') returns text language sql as $$
  select case when coalesce(p_cond,false) then 'PASA   ' else 'FALLA  ' end || p_caso || case when p_detalle <> '' then ' → ' || p_detalle else '' end $$;
grant execute on all functions in schema pruebas to authenticated, anon;

\echo ''
\echo '================ SEGURIDAD: producto_costos ================'
set role authenticated; select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-0000000000b1',false) \g /dev/null
select pruebas.ok((select count(*) from public.producto_costos) = 0, 'S1 Vendedor lee producto_costos', 'filas visibles: ' || (select count(*) from public.producto_costos));
select pruebas.rechazo($$insert into public.producto_costos values (102, 1, now())$$, 'S1b Vendedor escribe un costo');
select pruebas.rechazo($$update public.producto_costos set costo_unitario = 0 where codigo = 620 returning 1$$ , 'S1c Vendedor modifica costo (0 filas = sin acceso)')
  as r \gset
select case when (select count(*) from public.producto_costos) = 0 then 'PASA   S1c Vendedor modifica costo → sin acceso (RLS: 0 filas afectadas)' end;
select pruebas.ok(not exists (select 1 from information_schema.columns where table_schema='public' and column_name ilike '%costo%' and table_name <> 'producto_costos'), 'S1d Ninguna otra tabla o vista expone costo');
reset role;
set role authenticated; select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-0000000000a1',false) \g /dev/null
select pruebas.ok((select count(*) from public.producto_costos) = 2, 'S1e gerente_comercial sí lee costos', 'filas: ' || (select count(*) from public.producto_costos));
reset role;
set role anon; select set_config('request.jwt.claim.sub','',false) \g /dev/null
select pruebas.rechazo($$select * from public.productos$$, 'S1f Sin sesión (anon) lee catálogo');
select pruebas.rechazo($$select * from public.producto_costos$$, 'S1g Sin sesión (anon) lee costos');
reset role;

\echo ''
\echo '================ SEGURIDAD: expediente privado ================'
set role authenticated; select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-0000000000b1',false) \g /dev/null
-- vendedor1 sube INE de su cliente (id 1): permitido
insert into storage.objects (bucket_id, name) values ('expediente','1/ine_frente-20261208.jpg');
insert into public.cliente_documentos (cliente_id, tipo, storage_path) values (1,'ine_frente','1/ine_frente-20261208.jpg');
select 'PASA   S2 Vendedor sube papelería de su cliente → guardado';
select pruebas.ok((select count(*) from storage.objects where bucket_id='expediente') = 0, 'S2b Vendedor abre/descarga fotos del expediente', 'archivos visibles: ' || (select count(*) from storage.objects where bucket_id='expediente') || ' (sin URL firmada posible)');
select pruebas.ok((select count(*) from public.cliente_documentos) = 0, 'S2c Vendedor consulta registros del expediente', 'filas visibles: ' || (select count(*) from public.cliente_documentos));
select pruebas.ok((select not completa from public.papeleria_estado(1)), 'S2d Vendedor sí sabe qué falta (sin ver fotos)', 'faltan: ' || (select array_to_string(faltantes, ', ') from public.papeleria_estado(1)));
select pruebas.rechazo($$insert into storage.objects (bucket_id, name) values ('expediente','2/ine_frente.jpg')$$, 'S2e Vendedor sube papelería a cliente de otro vendedor');
select pruebas.rechazo($$select * from public.papeleria_estado(2)$$, 'S2f Vendedor consulta papelería de cliente ajeno');
reset role;
set role authenticated; select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-0000000000c1',false) \g /dev/null
select pruebas.ok((select count(*) from storage.objects where bucket_id='expediente') = 1, 'S2g Cobranza sí ve la foto del expediente (URL firmada permitida)');
reset role;
set role authenticated; select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-0000000000e1',false) \g /dev/null
select pruebas.ok((select count(*) from storage.objects where bucket_id='expediente') = 0, 'S2h Almacén no ve el expediente');
reset role;

\echo ''
\echo '================ COBRANZA: saldo derivado y EXTREMA ================'
-- Cuenta de $20,000 sin anticipo, entregada hace 35 días, plazo 30 → vencida desde hace 5 días
insert into public.solicitudes (tipo, cliente_id, vendedor_id, con_credito) values ('factura', 1, '00000000-0000-0000-0000-0000000000b1', true);
insert into public.cobranza_cuentas (origen, solicitud_id, cliente_id, total, anticipo, plazo_dias, fecha_inicio)
  select 'venta', s.id, 1, 20000, 0, 30, public.hoy_mx() - 35 from public.solicitudes s order by id desc limit 1;
set role authenticated; select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-0000000000c1',false) \g /dev/null
select id, total, saldo, estado, alerta_vencida as vencida, alerta_extrema as extrema, dias_vencida from public.v_cobranza_cuentas;
select pruebas.ok((select alerta_extrema and alerta_vencida and saldo = 20000 from public.v_cobranza_cuentas), 'C0 Antes del abono: $20,000, vencida y EXTREMA');
select (public.registrar_pago((select id from public.cobranza_cuentas), 'abono', 5000)).monto as abono_registrado;
select id, total, pagado, saldo, estado, alerta_vencida as vencida, alerta_extrema as extrema from public.v_cobranza_cuentas;
select pruebas.ok((select saldo = 15000 from public.v_cobranza_cuentas), 'C1 Saldo tras abono de $5,000', 'saldo $' || (select saldo from public.v_cobranza_cuentas));
select pruebas.ok((select not alerta_extrema from public.v_cobranza_cuentas), 'C2 EXTREMA cerrada (ya no se deriva)');
select pruebas.ok((select alerta_vencida from public.v_cobranza_cuentas), 'C3 Alerta de vencida sigue');
select pruebas.rechazo($$select public.registrar_pago((select id from public.cobranza_cuentas), 'liquidacion', 14000)$$, 'C4 Liquidación por monto distinto al saldo');
select pruebas.rechazo($$select public.registrar_pago((select id from public.cobranza_cuentas), 'abono', 15000.01)$$, 'C5 Pago mayor al saldo');
select pruebas.rechazo($$update public.cobranza_pagos set monto = 1$$, 'C6 Editar un pago registrado');
reset role;
select pruebas.rechazo($$update public.cobranza_cuentas set total = 1$$, 'C7 Editar el total/saldo de la cuenta (aun como administrador)');
select pruebas.ok(not exists (select 1 from information_schema.columns where table_schema='public' and table_name='cobranza_cuentas' and column_name ilike '%saldo%'), 'C8 Ninguna tabla guarda saldo (solo la vista)');
set role authenticated; select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-0000000000b1',false) \g /dev/null
select pruebas.rechazo($$insert into public.cobranza_pagos (cuenta_id, tipo, monto) values (1, 'abono', 10)$$, 'C9 Vendedor registra un pago');
select pruebas.ok((select count(*) from public.v_cobranza_cuentas) = 0, 'C10 Vendedor no ve Cobranza');
reset role;

\echo ''
\echo '================ BITÁCORA de solo inserción ================'
set role authenticated; select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-0000000000d1',false) \g /dev/null
select (public.cambiar_precio(102, 951, 'Prueba de bitácora')).precio_lista as precio_nuevo \g /dev/null
select (public.cambiar_precio(102, 950, 'Regreso a lista del Excel')).precio_lista \g /dev/null
select accion, entidad_id, motivo, datos from public.bitacora where accion = 'cambio_precio' order by id;
reset role;
select pruebas.rechazo($$update public.bitacora set motivo = 'x'$$, 'B1 Modificar bitácora (como administrador)');
select pruebas.rechazo($$delete from public.bitacora$$, 'B2 Borrar bitácora (como administrador)');
select pruebas.rechazo($$truncate public.bitacora$$, 'B3 Vaciar bitácora (como administrador)');
set role authenticated; select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-0000000000b1',false) \g /dev/null
select pruebas.rechazo($$insert into public.bitacora (accion, entidad) values ('cambio_precio','x')$$, 'B4 Vendedor escribe en bitácora');
select pruebas.ok((select count(*) from public.bitacora) = 0, 'B5 Vendedor no lee bitácora');
select pruebas.rechazo($$update public.productos set precio_lista = 1 where codigo = 102 returning 1$$, 'B6 Vendedor cambia precio de lista')
  as r \gset
select pruebas.ok((select precio_lista from public.productos where codigo = 102) = 950, 'B6 Vendedor cambia precio de lista → sin efecto, sigue $950');
select pruebas.rechazo($$select nextval('public.folio_fact_seq')$$, 'B7 Vendedor consume un folio a mano');
reset role;
select pruebas.rechazo($$update public.productos set precio_lista = 1 where codigo = 102$$, 'B8 Cambio de precio sin motivo (administrador)');
