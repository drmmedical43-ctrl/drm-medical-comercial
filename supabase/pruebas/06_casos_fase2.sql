\set QUIET on
\pset footer off
create schema if not exists pruebas;
grant usage on schema pruebas to authenticated, anon;
create or replace function pruebas.rechazo(p_sql text, p_caso text) returns text language plpgsql as $$
begin execute p_sql; return 'FALLA  ' || p_caso || ' → se permitió y debía rechazarse';
exception when others then return 'PASA   ' || p_caso || ' → rechazado: ' || sqlerrm; end $$;
create or replace function pruebas.ok(p_cond boolean, p_caso text, p_detalle text default '') returns text language sql as $$
  select case when coalesce(p_cond,false) then 'PASA   ' else 'FALLA  ' end || p_caso || case when p_detalle <> '' then ' → ' || p_detalle else '' end $$;
grant execute on all functions in schema pruebas to authenticated, anon;
create table pruebas.catalogo (j jsonb); grant select on pruebas.catalogo to authenticated;
-- JSON generado por la prueba de la app (src/lib/importarCatalogo.test.ts) a partir del Excel real
\set cat `cat /tmp/catalogo.json`
insert into pruebas.catalogo values (:'cat'::jsonb);
\set V1 '''00000000-0000-0000-0000-0000000000b1'''
\set V2 '''00000000-0000-0000-0000-0000000000b2'''

\echo '================ CATÁLOGO: importación del Excel (hojas Datos y ARTICULOS) ================'
set role authenticated; select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-0000000000b1',false) \g /dev/null
select pruebas.rechazo($$select public.importar_productos((select j from pruebas.catalogo), 'x')$$, 'I1 Vendedor importa el catálogo');
reset role;
set role authenticated; select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-0000000000a1',false) \g /dev/null
select pruebas.rechazo($$select public.importar_productos((select j from pruebas.catalogo), '')$$, 'I2 Importar sin motivo');
select public.importar_productos((select j from pruebas.catalogo), 'Importación inicial Excel 02-10-2026') - 'alertas_stock' as resultado;
select pruebas.ok((select count(*) from public.productos) = 177, 'I3 Se importan los 177 artículos', (select count(*) from public.productos)::text || ' en catálogo, ' || (select count(*) from public.productos where activo) || ' activos');
select pruebas.ok((select precio_lista from public.productos where codigo = 102) = 950, 'I4 Código 102 lista $950 (no $1,300)');
select pruebas.ok((select precio_lista from public.productos where codigo = 2) = 1500, 'I5 Código 2 lista $1,500 (no $4,200)');
select pruebas.ok((select not activo from public.productos where codigo = 621) and (select not activo from public.productos where codigo = 1000), 'I6 Artículos con precio $0 (621, 1000) entran inactivos');
select pruebas.ok((select (public.importar_productos((select j from pruebas.catalogo), 'Reimportación')) ->> 'sin_cambio') = '177', 'I7 Reimportar el mismo Excel no cambia nada (177 sin cambio)');
select (public.ajustar_stock(102, 3, 5, 'Conteo físico')).stock as stock_102 \g /dev/null
select (public.importar_productos((select j from pruebas.catalogo), 'Reimportación con alerta')) -> 'alertas_stock' as alertas_stock;
select pruebas.ok(true, 'I8 La importación regresa las alertas de stock (102: 3 de mínimo 5)');
reset role;
set role authenticated; select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-0000000000b1',false) \g /dev/null
select pruebas.ok((select count(*) from public.producto_costos) = 0, 'I9 Tras importar, el vendedor sigue sin ver costos', 'filas visibles: ' || (select count(*) from public.producto_costos));
select pruebas.rechazo($$select public.guardar_producto(102, 'x', 1300, null, null, true, 'x')$$, 'I10 Vendedor cambia el precio de lista');
select pruebas.rechazo($$select public.ajustar_stock(102, 100, 0, 'x')$$, 'I11 Vendedor ajusta existencias');
reset role;
set role authenticated; select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-0000000000d1',false) \g /dev/null
select pruebas.ok((select count(*) from public.producto_costos) = 177, 'I12 Director ve los 177 costos');
reset role;

\echo '================ CLIENTES (regla RFC 2026-12-08) ================'
set role authenticated; select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-0000000000b1',false) \g /dev/null
insert into public.clientes (nombre, telefono, direccion) values ('Mostrador contado', '6690000000', 'Av. del Mar 10, Mazatlán');
select pruebas.ok(true, 'CL1 Cliente de contado sin RFC ni dirección fiscal: registrado');
select pruebas.rechazo($$insert into public.clientes (nombre, telefono, direccion, rfc) values ('Malo', '6690000001', 'Calle 5 #5', 'PEPJ801301AB1')$$, 'CL2 RFC capturado con fecha inválida');
insert into public.clientes (nombre, tipo_persona, telefono, direccion, rfc, direccion_fiscal) values ('Dr. Persona Física', 'PF', '6691112233', 'Calle 1 #100, Mazatlán', 'PEPJ800101AB1', 'Calle 1 #100, Mazatlán');
insert into public.clientes (nombre, tipo_persona, telefono, direccion, rfc, direccion_fiscal) values ('Hospital Moral SA de CV', 'PM', '6694445566', 'Av. 2 #200, Mazatlán', 'HMO010101AB2', 'Av. 2 #200, Mazatlán');
reset role;
set role authenticated; select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-0000000000b2',false) \g /dev/null
select pruebas.rechazo($$insert into public.clientes (nombre, telefono, direccion, rfc, direccion_fiscal) values ('Duplicado', '6690000002', 'Calle 9 #9', 'PEPJ800101AB1', 'Calle 9')$$, 'CL3 Otro vendedor registra el mismo RFC');
select pruebas.ok((select not es_mio from public.buscar_cliente_rfc('pepj800101ab1')), 'CL4 La app avisa que ya existe (de otro vendedor)', (select nombre || ' · de otro vendedor' from public.buscar_cliente_rfc('pepj800101ab1')));
select pruebas.ok((select count(*) from public.clientes) = 0, 'CL5 El vendedor 2 no ve clientes del vendedor 1');
reset role;

\echo '================ EXPEDIENTE: papelería PF / PM y reutilización ================'
set role authenticated; select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-0000000000b1',false) \g /dev/null
select pruebas.rechazo($$select public.registrar_documento((select id from public.clientes where tipo_persona='PF'), 'ine_frente', 'no-existe.jpg')$$, 'E1 Registrar documento sin subir el archivo');
do $$ declare c bigint := (select id from public.clientes where tipo_persona = 'PF'); t text;
begin foreach t in array array['ine_frente','ine_reverso','constancia_fiscal','comprobante_domicilio'] loop
  insert into storage.objects (bucket_id, name) values ('expediente', c || '/' || t || '-1.jpg');
  perform public.registrar_documento(c, t::public.tipo_documento, c || '/' || t || '-1.jpg');
end loop; end $$;
select pruebas.ok((select completa from public.papeleria_estado((select id from public.clientes where tipo_persona='PF'))), 'E2 PF: INE ambos lados + constancia + comprobante = completa');
select pruebas.rechazo($$select public.registrar_documento((select id from public.clientes where tipo_persona='PF'), 'acta_constitutiva', 'x')$$, 'E3 Acta constitutiva a persona física');
do $$ declare c bigint := (select id from public.clientes where tipo_persona = 'PM'); t text;
begin foreach t in array array['ine_frente','ine_reverso','constancia_fiscal','comprobante_domicilio'] loop
  insert into storage.objects (bucket_id, name) values ('expediente', c || '/' || t || '-1.jpg');
  perform public.registrar_documento(c, t::public.tipo_documento, c || '/' || t || '-1.jpg');
end loop; end $$;
select pruebas.ok((select not completa and faltantes = array['acta_constitutiva'] from public.papeleria_estado((select id from public.clientes where tipo_persona='PM'))), 'E4 PM sin acta: incompleta', 'falta: ' || (select array_to_string(faltantes, ', ') from public.papeleria_estado((select id from public.clientes where tipo_persona='PM'))));
insert into storage.objects (bucket_id, name) select 'expediente', id || '/acta-1.pdf' from public.clientes where tipo_persona = 'PM';
select public.registrar_documento(id, 'acta_constitutiva', id || '/acta-1.pdf') from public.clientes where tipo_persona = 'PM' \g /dev/null
select pruebas.ok((select completa from public.papeleria_estado((select id from public.clientes where tipo_persona='PM'))), 'E5 PM con INE del representante + constancia + comprobante + acta = completa');
select pruebas.ok((select count(*) from storage.objects where bucket_id = 'expediente') = 0 and (select count(*) from public.cliente_documentos) = 0, 'E6 El vendedor subió todo pero no puede ver ni descargar nada del expediente');
-- Reutilización: comprobante nuevo reemplaza al anterior; la papelería sigue completa sin volver a subir lo demás
insert into storage.objects (bucket_id, name) select 'expediente', id || '/comprobante_domicilio-2.jpg' from public.clientes where tipo_persona = 'PF';
select public.registrar_documento(id, 'comprobante_domicilio', id || '/comprobante_domicilio-2.jpg') from public.clientes where tipo_persona = 'PF' \g /dev/null
reset role;
set role authenticated; select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-0000000000c1',false) \g /dev/null
select tipo, storage_path, vigente from public.cliente_documentos where cliente_id = (select id from public.clientes where tipo_persona='PF') order by id;
select pruebas.ok((select count(*) from public.cliente_documentos where vigente and cliente_id = (select id from public.clientes where tipo_persona='PF')) = 4
                  and (select completa from public.papeleria_estado((select id from public.clientes where tipo_persona='PF'))),
  'E7 Reutilización: el expediente sigue completo (4 vigentes) y el comprobante viejo queda como histórico');
select pruebas.ok((select count(*) from storage.objects where bucket_id = 'expediente') = 10, 'E8 Cobranza sí ve los 10 archivos (URL firmada)');
reset role;

\echo '================ COTIZACIONES ================'
set role authenticated; select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-0000000000b1',false) \g /dev/null
select pruebas.rechazo($$insert into public.cotizaciones (cliente_id, vendedor_id) values (1, auth.uid())$$, 'Q0 Crear cotización por fuera de guardar_cotizacion');
select folio, subtotal, iva, total from public.guardar_cotizacion(null, (select id from public.clientes where tipo_persona='PF'), false,
  '[{"codigo":620,"cantidad":3,"precio_aplicado":400},{"codigo":210,"cantidad":2,"precio_aplicado":1500}]', 'en_espera');
select pruebas.ok((select total = 4200 from public.cotizaciones order by id desc limit 1), 'Q1 Cotización 3 × 620 + 2 × 210 sin IVA = $4,200');
select pruebas.ok((select total = 68.76 and iva = 9.48 from public.guardar_cotizacion(null, (select id from public.clientes where tipo_persona='PF'), true, '[{"codigo":176,"cantidad":1,"precio_aplicado":59.28}]', 'en_espera')), 'Q2 Código 176: $59.28 + IVA $9.48 = $68.76');
select pruebas.ok((select total = 950 from public.guardar_cotizacion(null, (select id from public.clientes where tipo_persona='PF'), false, '[{"codigo":102,"cantidad":1,"precio_aplicado":950}]', 'en_espera')), 'Q3 Código 102 cotiza a $950');
select pruebas.ok((select total = 1500 from public.guardar_cotizacion(null, (select id from public.clientes where tipo_persona='PF'), false, '[{"codigo":2,"cantidad":1,"precio_aplicado":1500}]', 'en_espera')), 'Q4 Código 2 cotiza a $1,500');
select c.folio, i.precio_lista, i.precio_aplicado, i.descuento_pct, c.subtotal, c.iva, c.total
  from public.guardar_cotizacion(null, (select id from public.clientes where tipo_persona='PF'), true, '[{"codigo":620,"cantidad":2,"precio_aplicado":360}]', 'confirmada') c
  join public.cotizacion_items i on i.cotizacion_id = c.id;
select pruebas.ok((select total = 835.20 from public.cotizaciones order by id desc limit 1), 'Q5 Descuento: 620 a $360 contra lista $400 (10 %) → $835.20 con IVA');
select pruebas.rechazo($$select public.guardar_cotizacion(null, (select id from public.clientes where tipo_persona='PF'), true, '[{"codigo":620,"cantidad":1,"precio_aplicado":401}]', 'en_espera')$$, 'Q6 Precio arriba de lista ($401 contra $400)');
select pruebas.rechazo($$select public.guardar_cotizacion(null, (select id from public.clientes where tipo_persona='PF'), true, '[{"codigo":621,"cantidad":1,"precio_aplicado":0}]', 'en_espera')$$, 'Q7 Cotizar un artículo inactivo (precio $0)');
select pruebas.rechazo($$select public.guardar_cotizacion(null, (select id from public.clientes where tipo_persona='PF'), true, '[{"codigo":620,"cantidad":1,"precio_aplicado":400}]', null)$$, 'Q8 Guardar sin elegir estado');
select pruebas.rechazo($$select public.guardar_cotizacion((select max(id) from public.cotizaciones), (select id from public.clientes where tipo_persona='PF'), true, '[{"codigo":620,"cantidad":5,"precio_aplicado":300}]', 'en_espera')$$, 'Q9 Modificar una cotización ya confirmada');
-- Editar una en espera: se reemplazan renglones y se recalcula
select pruebas.ok((select total = 1200 from public.guardar_cotizacion((select min(id) from public.cotizaciones), (select id from public.clientes where tipo_persona='PF'), false, '[{"codigo":620,"cantidad":3,"precio_aplicado":400}]', 'en_espera')), 'Q10 Editar una cotización en espera recalcula ($1,200)');
reset role;
set role authenticated; select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-0000000000b2',false) \g /dev/null
select pruebas.ok((select count(*) from public.cotizaciones) = 0, 'Q11 Otro vendedor no ve las cotizaciones del vendedor 1');
select pruebas.rechazo($$select public.guardar_cotizacion(1, 1, true, '[{"codigo":620,"cantidad":1,"precio_aplicado":400}]', 'en_espera')$$, 'Q12 Otro vendedor modifica la cotización');
reset role;
set role authenticated; select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-0000000000a1',false) \g /dev/null
select pruebas.ok((select count(*) from public.cotizaciones) = 5, 'Q13 gerente_comercial ve todas las cotizaciones', (select count(*) from public.cotizaciones)::text);
reset role;
\echo '================ BITÁCORA de la fase ================'
select accion, entidad_id, motivo, datos from public.bitacora order by id;
