-- Casos de la Fase 7 (tipo de cambio). Correr después de 13_casos_ajustes_fase6.sql.
\set QUIET on
\pset footer off
\echo '================ Tipo de cambio del dólar: oficial con fecha, respaldo etiquetado ================'
reset role;
delete from public.tipo_cambio;
set role authenticated; select pruebas.como('vendedor1') \g /dev/null
select * from public.tipo_cambio_vigente();
select pruebas.ok((select valor = 17.34 and es_respaldo and fuente like 'Respaldo del Excel (17.34)%' and fecha is null from public.tipo_cambio_vigente()),
                  'TC1 Sin dato oficial: usa 17.34 del Excel, etiquetado como respaldo');
select pruebas.rechazo($$insert into public.tipo_cambio (fecha, valor, fuente) values (public.hoy_mx(), 1, 'inventado')$$, 'TC2 Un usuario de la app escribe el tipo de cambio');
reset role;
-- La Edge Function (service_role) guarda el FIX de Banxico
insert into public.tipo_cambio (fecha, valor, fuente, es_respaldo) values
  (public.hoy_mx() - 3, 18.1000, 'Banxico FIX (serie SF43718)', false),
  (public.hoy_mx() - 1, 18.2345, 'Banxico FIX (serie SF43718)', false);
set role authenticated; select pruebas.como('almacen') \g /dev/null
select * from public.tipo_cambio_vigente();
select pruebas.ok((select valor = 18.2345 and not es_respaldo and fecha = public.hoy_mx() - 1 and dias_atraso = 1 and fuente like 'Banxico FIX%' from public.tipo_cambio_vigente()),
                  'TC3 Con datos oficiales: el más reciente, con su fecha y fuente (y cuántos días tiene)');
reset role;
insert into public.tipo_cambio (fecha, valor, fuente, es_respaldo) values (public.hoy_mx(), 18.3000, 'Banxico FIX (serie SF43718)', false);
set role authenticated; select pruebas.como('cobranza') \g /dev/null
select pruebas.ok((select valor = 18.3 and dias_atraso = 0 from public.tipo_cambio_vigente()), 'TC4 El dato de hoy reemplaza al de ayer');
select pruebas.ok((select valor = 18.1 from public.tipo_cambio_vigente(public.hoy_mx() - 2)), 'TC5 Para una fecha pasada usa el oficial vigente en esa fecha');
select pruebas.ok((select round(950 / valor, 2) = 51.91 from public.tipo_cambio_vigente()), 'TC6 Código 102 ($950) en dólares de referencia con 18.30 = 51.91 USD');
reset role;
