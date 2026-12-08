#!/bin/bash
# Prueba de folios con capturas simultáneas (local). Uso: bash 04_folios_concurrentes.sh
P="psql -h /tmp/pg -p 5433 -U supa_admin -d drm -q -v ON_ERROR_STOP=1"
V1=00000000-0000-0000-0000-0000000000b1; V2=00000000-0000-0000-0000-0000000000b2
gen() { echo "set role authenticated; select set_config('request.jwt.claim.sub','$1',false);"
 for i in $(seq 1 200); do echo "begin; insert into public.solicitudes (tipo, cliente_id, vendedor_id) values ('factura',$2,'$1'); insert into public.solicitud_items (solicitud_id, producto_codigo, cantidad) select max(id),102,1 from public.solicitudes where vendedor_id='$1'; commit;"; done; }
gen $V1 1 > /tmp/v1.sql; gen $V2 2 > /tmp/v2.sql
echo "-- Caso 1: el usuario A guarda y tarda 3 s en confirmar; el usuario B guarda en ese momento"
( $P -t -c "set role authenticated; select set_config('request.jwt.claim.sub','$V1',false);" -c "begin; insert into public.solicitudes (tipo, cliente_id, vendedor_id) values ('remision',3,'$V1') returning 'Usuario A: '||folio; select pg_sleep(3); commit;" | grep Usuario ) &
sleep 1
$P -t -c "set role authenticated; select set_config('request.jwt.claim.sub','$V2',false);" -c "insert into public.solicitudes (tipo, cliente_id, vendedor_id) values ('remision',2,'$V2') returning 'Usuario B (con A aún abierto): '||folio" | grep Usuario
wait
echo "-- Caso 2: dos vendedores guardan 200 solicitudes de factura cada uno, al mismo tiempo"
$P -f /tmp/v1.sql >/dev/null & $P -f /tmp/v2.sql >/dev/null & wait
$P -c "with f as (select substr(folio,6)::int n, folio, vendedor_id from public.solicitudes where tipo='factura')
select count(*) as solicitudes, count(distinct folio) as folios_distintos, min(folio) as primero, max(folio) as ultimo,
 (max(n)-min(n)+1) = count(*) as consecutivos_sin_huecos,
 count(*) filter (where vendedor_id = '$V1') as vendedor1, count(*) filter (where vendedor_id = '$V2') as vendedor2 from f"
echo "-- Muestra del intercalado (los dos vendedores se alternan y no se repite ningún número):"
$P -c "select folio, case when vendedor_id='$V1' then 'vendedor1' else 'vendedor2' end as quien from public.solicitudes where tipo='factura' order by substr(folio,6)::int limit 10"
