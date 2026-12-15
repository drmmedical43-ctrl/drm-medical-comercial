-- Importar cartera y clientes desde Excel (script 30). Correr después de 24_casos_eliminar_cotizacion.sql.
\set QUIET on
\pset footer off
\echo '================ Importar cartera y clientes ================'
set role authenticated; select pruebas.como('vendedor1') \g /dev/null
select pruebas.rechazo($$select public.importar_cartera('[]')$$, 'IC1 La vendedora no importa cartera');
reset role;
set role authenticated; select pruebas.como('cobranza') \g /dev/null
select public.importar_cartera(format('[
  {"fila":2,"cliente":"Hospital Sur Importado","celular":"6693000001","folio":"F-1001","fecha":"%s","total":30000,"pagado":10000,"plazo":"60 días","vendedor":"vendedor1"},
  {"fila":3,"cliente":"Hospital Sur Importado","celular":"6693000001","folio":"F-1002","fecha":"%s","total":12000,"saldo":12000},
  {"fila":4,"cliente":"Clínica Liquidada","celular":"6693000002","folio":"F-1003","fecha":"2026-10-01","total":5000,"pagado":5000,"plazo":30},
  {"fila":5,"cliente":"Sin Celular","folio":"F-1004","fecha":"2026-11-01","total":8000},
  {"fila":6,"cliente":"Hospital Sur Importado","folio":"F-1005","fecha":"2026-11-01","total":8000,"pagado":9000}
]', (current_date - 70)::text, (current_date - 5)::text)::jsonb) as r1 \gset
select pruebas.ok((:'r1'::jsonb->>'importadas')::int = 3 and (:'r1'::jsonb->>'clientes_nuevos')::int = 2 and jsonb_array_length(:'r1'::jsonb->'errores') = 2,
  'IC2 Importa 3 adeudos, crea 2 clientes y reporta 2 renglones con error (sin celular, pagado > total)');
reset role;
select pruebas.ok((select estado = 'vencida' and saldo = 20000 and vendedor = (select nombre from public.perfiles where usuario = 'vendedor1') from public.v_cobranza_cuentas where folio = 'F-1001'),
  'IC3 F-1001: plazo 60 días desde hace 70 → vencida, saldo $20,000, con su vendedora');
select pruebas.ok((select estado = 'vigente' and plazo_dias = 30 and saldo = 12000 from public.v_cobranza_cuentas where folio = 'F-1002'),
  'IC4 F-1002 sin plazo: $12,000 → 30 días (R4), vigente');
select pruebas.ok((select estado = 'liquidada' from public.v_cobranza_cuentas where folio = 'F-1003'), 'IC5 F-1003 pagada completa → liquidada');
select pruebas.ok((select not prospecto from public.clientes where nombre = 'Hospital Sur Importado'), 'IC6 El cliente importado entra como cliente en base de datos (no prospecto)');
select pruebas.ok((select count(*) = 2 from public.cobranza_pagos where origen = 'importado'), 'IC7 Lo pagado antes queda como pago «importado»');
set role authenticated; select pruebas.como('cobranza') \g /dev/null
select pruebas.ok((public.importar_cartera('[{"fila":2,"cliente":"Hospital Sur Importado","folio":"f-1001","fecha":"2026-10-01","total":30000}]')->'omitidas'->0->>'motivo') = 'ya estaba importado',
  'IC8 Subir el mismo Excel otra vez no duplica');
select pruebas.ok(public.registrar_pago((select id from public.cobranza_cuentas where folio_externo = 'F-1002'), 'abono', 2000) is not null, 'IC9 Cobranza registra pagos en una cuenta importada');
reset role;
-- Clientes
set role authenticated; select pruebas.como('vendedor1') \g /dev/null
select public.importar_clientes('[
  {"fila":2,"nombre":"Dr. Cartera Uno","celular":"6694000001","direccion":"Calle Uno 1, Mazatlán","rfc":"CAUN800101AB1","direccion_fiscal":"Calle Uno 1","tipo_persona":"PF","vendedor":"vendedor2"},
  {"fila":3,"nombre":"Consultorio Dos","celular":"6694000002","direccion":"Calle Dos 2, Mazatlán"},
  {"fila":4,"nombre":"Consultorio Dos","celular":"6694000002","direccion":"Calle Dos 2, Mazatlán"},
  {"fila":5,"nombre":"Sin Dirección","celular":"6694000003"}
]') as r2 \gset
select pruebas.ok((:'r2'::jsonb->>'importados')::int = 2 and jsonb_array_length(:'r2'::jsonb->'omitidos') = 1 and jsonb_array_length(:'r2'::jsonb->'errores') = 1,
  'IK1 Importa 2 clientes, omite el repetido y avisa el que no trae dirección');
reset role;
select pruebas.ok((select bool_and(not prospecto and vendedor_id = pruebas.uid('vendedor1')) from public.clientes where nombre in ('Dr. Cartera Uno', 'Consultorio Dos')),
  'IK2 Entran como clientes en base de datos a nombre de la vendedora (no puede asignarlos a otra)');
set role authenticated; select pruebas.como('vendedor1') \g /dev/null
insert into public.clientes (nombre, telefono, direccion) values ('Ya Era Cliente', '6694000009', 'Calle Nueve 9, Mazatlán');
select pruebas.ok((public.marcar_cliente_existente(pruebas.cn('Ya Era Cliente'))).prospecto = false, 'IK3 Alta uno por uno: «Ya era cliente» lo deja como cliente');
reset role;
set role authenticated; select pruebas.como('vendedor2') \g /dev/null
insert into public.clientes (nombre, telefono, direccion) values ('Prospecto V2', '6694000010', 'Calle Diez 10, Mazatlán');
reset role;
set role authenticated; select pruebas.como('vendedor1') \g /dev/null
select pruebas.rechazo($$select public.marcar_cliente_existente(pruebas.cn('Prospecto V2'))$$, 'IK4 Otra vendedora no lo marca');
reset role;
