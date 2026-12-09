-- Metas semanales y mensuales (script 15). Correr después de 10_casos_fase5.sql.
\set QUIET on
\pset footer off
-- Para medir el crecimiento: la remisión de $800 del vendedor 2 se pasa al mismo día del mes pasado (solo en la base de prueba)
alter table public.documentos_venta disable trigger user;
update public.documentos_venta set fecha = (public.hoy_mx() - interval '1 month')::date
 where vendedor_id = pruebas.uid('vendedor2') and tipo = 'remision' and not cancelado;
alter table public.documentos_venta enable trigger user;

\echo '================ Quién pone la meta: solo gerente_comercial ================'
set role authenticated; select pruebas.como('director') \g /dev/null
select pruebas.rechazo($$select public.guardar_meta(pruebas.uid('vendedor2'), 'mensual', public.hoy_mx(), 1000)$$, 'M1 El director pone una meta');
reset role;
set role authenticated; select pruebas.como('vendedor2') \g /dev/null
select pruebas.rechazo($$select public.guardar_meta(pruebas.uid('vendedor2'), 'mensual', public.hoy_mx(), 99999)$$, 'M2 El vendedor se pone su propia meta');
reset role;
set role authenticated; select pruebas.como('gerente') \g /dev/null
select pruebas.rechazo($$select public.guardar_meta(pruebas.uid('cobranza'), 'mensual', public.hoy_mx(), 1000)$$, 'M3 Meta a alguien que no es vendedor');
select pruebas.rechazo($$select public.guardar_meta(pruebas.uid('vendedor2'), 'mensual', public.hoy_mx(), 0)$$, 'M4 Meta de $0');
select m.tipo, m.inicio, m.monto from public.guardar_meta(pruebas.uid('vendedor2'), 'mensual', public.hoy_mx(), 900) m;
select m.tipo, m.inicio, m.monto from public.guardar_meta(pruebas.uid('vendedor2'), 'mensual', public.hoy_mx(), 1000) m;
select m.tipo, m.inicio, m.monto from public.guardar_meta(pruebas.uid('vendedor2'), 'semanal', public.hoy_mx(), 500) m;
select m.tipo, m.inicio, m.monto from public.guardar_meta(pruebas.uid('vendedor1'), 'mensual', public.hoy_mx(), 400000) m;
select pruebas.ok((select count(*) = 1 and max(monto) = 1000 and min(inicio) = date_trunc('month', public.hoy_mx())::date from public.metas_vendedor where vendedor_id = pruebas.uid('vendedor2') and tipo = 'mensual'),
                  'M5 Meta mensual: empieza el día 1 y corregirla reemplaza el monto ($900 → $1,000)');
select pruebas.ok((select extract(isodow from inicio) = 1 from public.metas_vendedor where vendedor_id = pruebas.uid('vendedor2') and tipo = 'semanal'), 'M6 Meta semanal: la base la lleva al lunes de esa semana');
reset role;

\echo '================ Lo que ve el vendedor: avance y crecimiento contra el mes pasado ================'
set role authenticated; select pruebas.como('vendedor2') \g /dev/null
select x - 'serie' as avance from public.avance_metas() a, jsonb_array_elements(a -> 'vendedores') x;
select pruebas.ok((select (x ->> 'meta_mensual')::numeric = 1000 and (x ->> 'vendido_mes')::numeric = 464 and (x ->> 'meta_semanal')::numeric = 500 and (x ->> 'vendido_semana')::numeric = 464
                     from public.avance_metas() a, jsonb_array_elements(a -> 'vendedores') x),
                  'M7 Vendedor 2: lleva $464 de su meta mensual de $1,000 y de la semanal de $500');
select pruebas.ok((select (x ->> 'mes_pasado_al_dia')::numeric = 800 and (x ->> 'crecimiento_pct')::numeric = -42.0
                     from public.avance_metas() a, jsonb_array_elements(a -> 'vendedores') x),
                  'M8 Crecimiento: $464 este mes contra $800 el mes pasado a la misma fecha = −42%');
select pruebas.ok((select jsonb_array_length(a -> 'vendedores') = 1 and a -> 'vendedores' -> 0 ->> 'nombre' = 'vendedor2' from public.avance_metas(pruebas.uid('vendedor1')) a),
                  'M9 El vendedor pide el avance de otro: la base le regresa solo el suyo');
select pruebas.ok((select jsonb_array_length(x -> 'serie') = extract(day from (date_trunc('month', public.hoy_mx()) + interval '1 month - 1 day'))::int
                     and (x -> 'serie' -> (extract(day from public.hoy_mx())::int - 1) ->> 'actual')::numeric = 464
                     and (extract(day from public.hoy_mx()) = extract(day from (date_trunc('month', public.hoy_mx()) + interval '1 month - 1 day'))
                          or x -> 'serie' -> (extract(day from public.hoy_mx())::int) -> 'actual' = 'null'::jsonb)
                     from public.avance_metas() a, jsonb_array_elements(a -> 'vendedores') x),
                  'M10 Gráfica: un punto por día del mes, acumulado hasta hoy y vacío después');
select pruebas.ok((select count(*) = 2 from public.metas_vendedor), 'M11 El vendedor solo ve sus metas (2)');
reset role;

\echo '================ Dirección ve el avance de todos ================'
set role authenticated; select pruebas.como('director') \g /dev/null
select x ->> 'nombre' as vendedor, x ->> 'meta_mensual' as meta, x ->> 'vendido_mes' as vendido, x ->> 'crecimiento_pct' as crecimiento
  from public.avance_metas() a, jsonb_array_elements(a -> 'vendedores') x;
select pruebas.ok((select jsonb_array_length(a -> 'vendedores') = 2 from public.avance_metas() a), 'M12 Dirección ve el avance de los 2 vendedores');
reset role;
set role authenticated; select pruebas.como('almacen') \g /dev/null
select pruebas.rechazo($$select public.avance_metas()$$, 'M13 Almacén consulta metas');
reset role;
