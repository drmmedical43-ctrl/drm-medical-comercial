-- Casos de la Fase 4 (crédito y cobranza). Correr después de 05, 06 y 07 (usa sus usuarios, catálogo y helpers).
\set QUIET on
\pset footer off
create or replace function pruebas.cn(p_nombre text) returns bigint language sql as $$ select id from public.clientes where nombre = p_nombre $$;
create or replace function pruebas.ult() returns bigint language sql as $$ select max(id) from public.solicitudes $$;
create or replace function pruebas.cred() returns bigint language sql as $$ select id from public.creditos where solicitud_id = (select max(id) from public.solicitudes) $$;
grant execute on all functions in schema pruebas to authenticated;

\echo '================ Preparación: productos de PRUEBA con totales exactos y clientes con papelería ================'
-- Productos ficticios (solo en esta base de prueba) para que el total con IVA dé exactamente $30,000, $60,000, $12,000, $20,000 y $2,436
set role authenticated; select pruebas.como('director') \g /dev/null
select p.codigo, p.precio_lista, round(p.precio_lista * 1.16, 2) as con_iva from (values
  (9001, 25862.07), (9002, 51724.14), (9003, 10344.83), (9004, 17241.38), (9005, 2100.00)) v(c, precio),
  lateral public.guardar_producto(v.c, 'PRODUCTO DE PRUEBA ' || v.c, v.precio, null, null, true, 'Solo pruebas Fase 4') p;
reset role;
set role authenticated; select pruebas.como('vendedor1') \g /dev/null
insert into public.clientes (nombre, tipo_persona, telefono, direccion, rfc, direccion_fiscal) values
  ('Clínica R2', 'PF', '6691000001', 'Calle R2 #1, Mazatlán', 'RDOS800101AB1', 'Calle R2 #1, Mazatlán'),
  ('Hospital R3', 'PF', '6691000002', 'Calle R3 #2, Mazatlán', 'RTRE800101AB1', 'Calle R3 #2, Mazatlán'),
  ('Clínica Monto Menor', 'PF', '6691000003', 'Calle MM #3, Mazatlán', 'MMEN800101AB1', 'Calle MM #3, Mazatlán'),
  ('Clínica Recorte', 'PF', '6691000004', 'Calle RC #4, Mazatlán', 'RCOR800101AB1', 'Calle RC #4, Mazatlán'),
  ('Cirugía Saldo a Favor', 'PF', '6691000005', 'Calle SF #5, Mazatlán', 'SFAV800101AB1', 'Calle SF #5, Mazatlán'),
  ('Caso v10 FACT-0002', 'PF', '6691000006', 'Calle V10 #6, Mazatlán', 'VDIE800101AB1', 'Calle V10 #6, Mazatlán');
reset role;
-- Papelería PF completa (como administrador: el flujo de subida ya se probó en la Fase 2)
insert into public.cliente_documentos (cliente_id, tipo, storage_path)
select c.id, t::public.tipo_documento, c.id || '/' || t || '.jpg'
  from public.clientes c, unnest(array['ine_frente','ine_reverso','constancia_fiscal','comprobante_domicilio']) t
 where c.nombre in ('Clínica R2','Hospital R3','Clínica Monto Menor','Clínica Recorte','Cirugía Saldo a Favor','Caso v10 FACT-0002');
select codigo, stock from public.productos where codigo in (2) \g /dev/null

\echo '================ R4: rangos exactos sin hueco (función única nivel_credito) ================'
select v as financiado, public.nivel_credito(v) as nivel, public.plazo_nivel(public.nivel_credito(v)) as plazo
  from unnest(array[10000.00, 10000.01, 25000.00, 25000.01, 50000.00, 50000.50]::numeric[]) v;
select pruebas.ok(public.nivel_credito(10000.00) = 'contado', 'R4-1 $10,000.00 → contado, sin crédito');
select pruebas.ok(public.nivel_credito(10000.01) = 'C' and public.plazo_nivel('C') = 30, 'R4-2 $10,000.01 → C (30 días)');
select pruebas.ok(public.nivel_credito(50000.00) = 'B' and public.plazo_nivel('B') = 60, 'R4-3 $50,000.00 → B (60 días)');
select pruebas.ok(public.nivel_credito(50000.50) = 'A' and public.plazo_nivel('A') = 90, 'R4-4 $50,000.50 → A (90 días)');

\echo '================ R2: anticipo capturado en la solicitud; nivel sobre el financiado ================'
set role authenticated; select pruebas.como('vendedor1') \g /dev/null
select s.folio, s.total, s.anticipo, s.monto_financiado, c.nivel, c.plazo_dias
  from public.crear_solicitud('factura','venta_directa', pruebas.cn('Clínica R2'), null, '[{"codigo":9001,"cantidad":1}]', 'PPD','G03','99 Por definir', true, true, 8000) s
  left join public.creditos c on c.solicitud_id = s.id;
select pruebas.ok((select s.total = 30000 and s.monto_financiado = 22000 and c.nivel = 'C' and c.plazo_dias = 30
                     from public.solicitudes s join public.creditos c on c.solicitud_id = s.id where s.id = pruebas.ult()),
                  'R2-1 Total $30,000 − anticipo $8,000 = financiado $22,000 → solo nivel C (30 días)');
select s.folio, s.total, s.anticipo, s.monto_financiado, c.nivel, c.plazo_dias
  from public.crear_solicitud('factura','venta_directa', pruebas.cn('Clínica R2'), null, '[{"codigo":9002,"cantidad":1}]', 'PPD','G03','99 Por definir', true, true, 15000) s
  left join public.creditos c on c.solicitud_id = s.id;
select pruebas.ok((select s.total = 60000 and s.monto_financiado = 45000 and c.nivel = 'B' and c.plazo_dias = 60
                     from public.solicitudes s join public.creditos c on c.solicitud_id = s.id where s.id = pruebas.ult()),
                  'R2-2 Total $60,000 − anticipo $15,000 = financiado $45,000 → solo nivel B (60 días)');
select s.folio, s.total, s.anticipo, s.monto_financiado
  from public.crear_solicitud('factura','venta_directa', pruebas.cn('Clínica R2'), null, '[{"codigo":9003,"cantidad":1}]', 'PPD','G03','99 Por definir', true, true, 3000) s;
select pruebas.ok((select s.total = 12000 and s.monto_financiado = 9000 and not exists (select 1 from public.creditos where solicitud_id = s.id)
                     from public.solicitudes s where s.id = pruebas.ult()),
                  'R2-3 Total $12,000 − anticipo $3,000 = financiado $9,000 → sin crédito (contado)');
select s.folio, s.total, s.anticipo, s.monto_financiado
  from public.crear_solicitud('factura','venta_directa', pruebas.cn('Caso v10 FACT-0002'), null, '[{"codigo":9005,"cantidad":1}]', 'PPD','G03','99 Por definir', true, true, 436) s;
select pruebas.ok((select s.total = 2436 and s.monto_financiado = 2000 and not exists (select 1 from public.creditos where solicitud_id = s.id)
                     from public.solicitudes s where s.id = pruebas.ult()),
                  'R2-4 Caso v10: $2,436 con anticipo $436 → financiado $2,000 = contado (confirmado 2026-12-08)');
reset role;
set role authenticated; select pruebas.como('gerente') \g /dev/null
select (public.autorizar_solicitud(pruebas.ult())).estado \g /dev/null
select pruebas.ok(not exists (select 1 from public.cobranza_cuentas where solicitud_id = pruebas.ult()), 'R2-5 El caso v10 de $2,000 financiado no abre cuenta en Cobranza');
reset role;

\echo '================ «Créditos nuevos»: respuestas y reglas de la decisión ================'
set role authenticated; select pruebas.como('cobranza') \g /dev/null
select c.id, s.folio, c.monto_financiado, c.nivel, c.estado from public.creditos c join public.solicitudes s on s.id = c.solicitud_id
 where s.cliente_id = pruebas.cn('Clínica R2') order by c.id;
select pruebas.rechazo($$select public.decidir_credito((select c.id from public.creditos c join public.solicitudes s on s.id = c.solicitud_id where s.cliente_id = pruebas.cn('Clínica R2') order by c.id limit 1), 'no_aceptado', null, '')$$, 'CN1 «No aceptado» sin nota para el vendedor');
select pruebas.rechazo($$select public.decidir_credito((select c.id from public.creditos c join public.solicitudes s on s.id = c.solicitud_id where s.cliente_id = pruebas.cn('Clínica R2') order by c.id limit 1), 'aceptado_monto_menor', 9000, 'Solo $9,000')$$, 'CN2 Monto menor de $10,000 o menos (sería contado)');
select pruebas.rechazo($$select public.decidir_credito((select c.id from public.creditos c join public.solicitudes s on s.id = c.solicitud_id where s.cliente_id = pruebas.cn('Clínica R2') order by c.id limit 1), 'aceptado_monto_menor', 22000, 'Igual')$$, 'CN3 «Monto menor» igual a lo pedido');
select (public.decidir_credito((select c.id from public.creditos c join public.solicitudes s on s.id = c.solicitud_id where s.cliente_id = pruebas.cn('Clínica R2') order by c.id limit 1),
        'no_aceptado', null, 'Falta comprobante de domicilio reciente (menos de 3 meses)', true)).estado;
select (public.decidir_credito((select c.id from public.creditos c join public.solicitudes s on s.id = c.solicitud_id where s.cliente_id = pruebas.cn('Clínica R2') order by c.id desc limit 1),
        'aceptado', null, null)).estado;
select pruebas.rechazo($$select public.decidir_credito((select c.id from public.creditos c join public.solicitudes s on s.id = c.solicitud_id where s.cliente_id = pruebas.cn('Clínica R2') order by c.id desc limit 1), 'no_aceptado', null, 'cambio')$$, 'CN4 Cambiar una decisión ya tomada');
reset role;
set role authenticated; select pruebas.como('gerente') \g /dev/null
select pruebas.rechazo($$select public.autorizar_solicitud((select c.solicitud_id from public.creditos c join public.solicitudes s on s.id = c.solicitud_id where s.cliente_id = pruebas.cn('Clínica R2') order by c.id limit 1))$$, 'CN5 Autorizar con crédito no aceptado');
select (public.autorizar_solicitud((select c.solicitud_id from public.creditos c join public.solicitudes s on s.id = c.solicitud_id where s.cliente_id = pruebas.cn('Clínica R2') order by c.id desc limit 1))).estado \g /dev/null
reset role;
set role authenticated; select pruebas.como('vendedor1') \g /dev/null
-- «Flujo de trabajo» del vendedor: ve en revisión y las respuestas con algo faltante o aviso importante
select s.folio, c.estado, c.notas_para_vendedor, c.aviso_importante from public.creditos c join public.solicitudes s on s.id = c.solicitud_id
 where s.cliente_id = pruebas.cn('Clínica R2') order by c.id;
select public.marcar_aviso_credito_visto((select c.id from public.creditos c join public.solicitudes s on s.id = c.solicitud_id where s.cliente_id = pruebas.cn('Clínica R2') order by c.id limit 1));
select pruebas.ok((select vendedor_visto_en is not null from public.creditos c join public.solicitudes s on s.id = c.solicitud_id where s.cliente_id = pruebas.cn('Clínica R2') order by c.id limit 1), 'CN6 El vendedor ve la nota de «no aceptado» y la marca como vista');
select pruebas.rechazo($$update public.creditos set estado = 'aceptado'$$, 'CN7 El vendedor edita un crédito directamente');
reset role;
set role authenticated; select pruebas.como('vendedor2') \g /dev/null
select pruebas.rechazo($$select public.marcar_aviso_credito_visto((select min(id) from public.creditos where estado = 'no_aceptado'))$$, 'CN8 Otro vendedor marca el aviso ajeno');
select pruebas.ok((select count(*) = 0 from public.creditos c join public.solicitudes s on s.id = c.solicitud_id where s.cliente_id = pruebas.cn('Clínica R2')), 'CN9 Otro vendedor no ve los créditos ajenos');
reset role;

\echo '================ Restructurar plazo (v10): 60 → 90 y 90 → 30, gerente rechazado ================'
set role authenticated; select pruebas.como('cobranza') \g /dev/null
select folio, total, anticipo, saldo, plazo_dias, seccion from public.v_cobranza_cuentas where cliente_id = pruebas.cn('Clínica R2');
reset role;
set role authenticated; select pruebas.como('gerente') \g /dev/null
select pruebas.rechazo($$select public.restructurar_plazo((select id from public.cobranza_cuentas where cliente_id = pruebas.cn('Clínica R2')), 90, 'Cliente pidió más tiempo')$$, 'RE1 gerente_comercial restructura 60 → 90');
reset role;
set role authenticated; select pruebas.como('cobranza') \g /dev/null
select pruebas.rechazo($$select public.restructurar_plazo((select id from public.cobranza_cuentas where cliente_id = pruebas.cn('Clínica R2')), 90, '  ')$$, 'RE2 Restructura sin motivo');
select r.plazo_anterior, r.plazo_nuevo from public.restructurar_plazo((select id from public.cobranza_cuentas where cliente_id = pruebas.cn('Clínica R2')), 90, 'Cliente pidió más tiempo por cierre de año') r;
reset role;
set role authenticated; select pruebas.como('director') \g /dev/null
select r.plazo_anterior, r.plazo_nuevo from public.restructurar_plazo((select id from public.cobranza_cuentas where cliente_id = pruebas.cn('Clínica R2')), 30, 'Se acordó pago en 30 días') r;
reset role;
set role authenticated; select pruebas.como('cobranza') \g /dev/null
select plazo_anterior, plazo_nuevo, motivo from public.cobranza_restructuras where cuenta_id = (select id from public.cobranza_cuentas where cliente_id = pruebas.cn('Clínica R2')) order by id;
select pruebas.ok((select plazo_dias = 30 and seccion = '30' from public.v_cobranza_cuentas where cliente_id = pruebas.cn('Clínica R2'))
              and (select count(*) = 2 from public.cobranza_restructuras where cuenta_id = (select id from public.cobranza_cuentas where cliente_id = pruebas.cn('Clínica R2'))),
                  'RE3 Historial 60 → 90 → 30 y la cuenta cambia de sección');
select pruebas.rechazo($$update public.cobranza_cuentas set plazo_dias = 120$$, 'RE4 Cambiar el plazo sin restructura');
reset role;
select pruebas.ok((select count(*) = 2 from public.bitacora where accion = 'restructura' and entidad_id = (select id from public.cobranza_cuentas where cliente_id = pruebas.cn('Clínica R2'))::text), 'RE5 Las dos restructuras quedan en bitácora');

\echo '================ R3: cliente con $69,600 abierto pide un crédito nuevo de $20,000 ================'
set role authenticated; select pruebas.como('vendedor1') \g /dev/null
select s.folio, s.total, c.nivel, c.requiere_autorizacion_especial from public.crear_solicitud('factura','venta_directa', pruebas.cn('Hospital R3'), null, '[{"codigo":2,"cantidad":40}]', 'PPD','G03','99 Por definir', true, false, 0) s join public.creditos c on c.solicitud_id = s.id;
reset role;
set role authenticated; select pruebas.como('cobranza') \g /dev/null
select (public.decidir_credito(pruebas.cred(), 'aceptado', null, null)).estado \g /dev/null
reset role;
set role authenticated; select pruebas.como('director') \g /dev/null
select (public.autorizar_solicitud(pruebas.ult())).estado \g /dev/null
reset role;
set role authenticated; select pruebas.como('vendedor1') \g /dev/null
select s.folio, s.total, c.monto_financiado, c.nivel, c.saldo_abierto_al_solicitar, c.requiere_autorizacion_especial
  from public.crear_solicitud('factura','venta_directa', pruebas.cn('Hospital R3'), null, '[{"codigo":9004,"cantidad":1}]', 'PPD','G03','99 Por definir', true, false, 0) s join public.creditos c on c.solicitud_id = s.id;
select pruebas.ok((select requiere_autorizacion_especial and saldo_abierto_al_solicitar = 69600 and monto_financiado = 20000 from public.creditos where id = pruebas.cred()),
                  'R3-1 Con $69,600 abierto, el crédito nuevo de $20,000 nace marcado «requiere autorización especial»');
reset role;
set role authenticated; select pruebas.como('gerente') \g /dev/null
select pruebas.rechazo($$select public.autorizar_especial(pruebas.cred(), 'Lo conozco, es buen cliente')$$, 'R3-2 El gerente_comercial da la autorización especial');
select pruebas.rechazo($$select public.autorizar_solicitud(pruebas.ult())$$, 'R3-3 Autorizar la solicitud sin la autorización especial');
reset role;
set role authenticated; select pruebas.como('cobranza') \g /dev/null
select pruebas.rechazo($$select public.decidir_credito(pruebas.cred(), 'aceptado', null, null)$$, 'R3-4 Cobranza acepta sin dar antes la autorización especial');
select pruebas.rechazo($$select public.autorizar_especial(pruebas.cred(), '')$$, 'R3-5 Autorización especial sin motivo');
select (public.autorizar_especial(pruebas.cred(), 'Cliente con 5 años de pagos puntuales; la cuenta abierta aún no vence')).autorizacion_especial_en is not null as autorizada;
select (public.decidir_credito(pruebas.cred(), 'aceptado', null, 'Aceptado con autorización especial')).estado;
reset role;
select b.fecha::date = current_date as hoy, p.nombre as quien, b.rol, b.motivo, b.datos ->> 'saldo_abierto' as saldo_abierto, b.datos ->> 'monto_financiado' as monto
  from public.bitacora b join public.perfiles p on p.id = b.usuario_id where b.accion = 'autorizacion_especial' and b.entidad_id = pruebas.cred()::text;
select pruebas.ok((select count(*) = 1 from public.bitacora b where b.accion = 'autorizacion_especial' and b.entidad_id = pruebas.cred()::text
                     and b.rol = 'cobranza' and b.motivo like 'Cliente con 5 años%' and (b.datos ->> 'saldo_abierto')::numeric = 69600 and (b.datos ->> 'monto_financiado')::numeric = 20000),
                  'R3-6 Bitácora: quién (Cobranza), cuándo, motivo, saldo abierto $69,600 y monto $20,000');
set role authenticated; select pruebas.como('gerente') \g /dev/null
select (public.autorizar_solicitud(pruebas.ult())).estado as sigue_su_flujo;
select pruebas.ok((select estado = 'autorizada' from public.solicitudes where id = pruebas.ult()), 'R3-7 Con la autorización especial la solicitud sigue su flujo (autorizada y con cuenta)');
reset role;

\echo '================ Historial y recomendación: solo cuentas realmente liquidadas ================'
set role authenticated; select pruebas.como('cobranza') \g /dev/null
select public.historial_credito_cliente(pruebas.cn('Hospital R3')) - 'saldo_a_favor' as historial;
select pruebas.ok((select (h ->> 'liquidadas')::int = 0 and (h ->> 'saldo_abierto')::numeric = 89600 and h ->> 'recomendacion' = 'precaucion'
                     from public.historial_credito_cliente(pruebas.cn('Hospital R3')) h),
                  'H1 $69,600 abierto con $0 pagados NO cuenta como liquidado: recomendación «precaución»');
reset role;
set role authenticated; select pruebas.como('vendedor1') \g /dev/null
select pruebas.rechazo($$select public.historial_credito_cliente(pruebas.cn('Hospital R3'))$$, 'H2 El vendedor consulta el historial de crédito');
reset role;

\echo '================ Saldo y EXTREMA: cuenta de $20,000 vencida, abono de $5,000 ================'
-- Se entrega hace 40 días (plazo 30): vencida desde hace 10 días y sin ningún pago
update public.cobranza_cuentas set fecha_inicio = public.hoy_mx() - 40 where solicitud_id = pruebas.ult();
set role authenticated; select pruebas.como('cobranza') \g /dev/null
select folio, total, anticipo, saldo, estado, alerta_vencida, alerta_extrema, dias_vencida from public.v_cobranza_cuentas where solicitud_id = pruebas.ult();
select pruebas.ok((select alerta_extrema and alerta_vencida and saldo = 20000 from public.v_cobranza_cuentas where solicitud_id = pruebas.ult()), 'S1 Vencida sin ningún pago: alerta EXTREMA');
select (public.registrar_pago((select id from public.cobranza_cuentas where solicitud_id = pruebas.ult()), 'abono', 5000)).monto as abono;
select folio, total, saldo, estado, alerta_vencida, alerta_extrema from public.v_cobranza_cuentas where solicitud_id = pruebas.ult();
select pruebas.ok((select saldo = 15000 and not alerta_extrema and alerta_vencida from public.v_cobranza_cuentas where solicitud_id = pruebas.ult()),
                  'S2 Abono de $5,000 → saldo $15,000, la EXTREMA deja de existir y la alerta de vencida sigue');
select pruebas.rechazo($$select public.registrar_pago((select id from public.cobranza_cuentas where solicitud_id = pruebas.ult()), 'liquidacion', 14000)$$, 'S3 Liquidación por monto distinto al saldo');
select pruebas.rechazo($$select public.registrar_pago((select id from public.cobranza_cuentas where solicitud_id = pruebas.ult()), 'abono', 15000)$$, 'S4 Abono que liquida (debe registrarse como liquidación)');
select (public.kpi_cobranza(public.hoy_mx(), public.hoy_mx())) -> 'clientes_que_liquidaron' as liquidaron_antes, (public.kpi_cobranza(public.hoy_mx(), public.hoy_mx())) -> 'cobrado' as cobrado_antes;
select pruebas.ok((select (k ->> 'clientes_que_liquidaron')::int = 0 and (k ->> 'cobrado')::numeric = 5000 from public.kpi_cobranza(public.hoy_mx(), public.hoy_mx()) k),
                  'K1 Antes de liquidar: «Clientes que liquidaron» = 0 y el abono suma $5,000 al cobrado');
select (public.registrar_pago((select id from public.cobranza_cuentas where solicitud_id = pruebas.ult()), 'liquidacion', 15000)).tipo;
select folio, saldo, estado, liquidada_en = public.hoy_mx() as liquidada_hoy from public.v_cobranza_cuentas where solicitud_id = pruebas.ult();
select pruebas.ok((select saldo = 0 and estado = 'liquidada' and not alerta_vencida from public.v_cobranza_cuentas where solicitud_id = pruebas.ult()), 'S5 Liquidación por el saldo exacto ($15,000): cuenta liquidada, sin alertas');
select pruebas.rechazo($$select public.registrar_pago((select id from public.cobranza_cuentas where solicitud_id = pruebas.ult()), 'abono', 1)$$, 'S6 Pago a cuenta ya liquidada');
select pruebas.ok((select (k ->> 'clientes_que_liquidaron')::int = 1 and (k ->> 'cobrado')::numeric = 20000 and (k ->> 'cuentas_liquidadas')::int = 1 from public.kpi_cobranza(public.hoy_mx(), public.hoy_mx()) k),
                  'K2 Al liquidar: «Clientes que liquidaron» = 1 y cobrado del día $20,000');
select pruebas.ok((select (k ->> 'clientes_que_liquidaron')::int = 0 and (k ->> 'cobrado')::numeric = 0 from public.kpi_cobranza(public.hoy_mx() - 30, public.hoy_mx() - 1) k),
                  'K3 Periodo personalizado sin movimientos (los 30 días anteriores): todo en 0');
select pruebas.rechazo($$select public.kpi_cobranza(public.hoy_mx(), public.hoy_mx() - 1)$$, 'K4 Periodo con fecha final antes de la inicial');
select public.historial_credito_cliente(pruebas.cn('Hospital R3')) ->> 'recomendacion' as recomendacion_tras_liquidar_tarde;
reset role;
set role authenticated; select pruebas.como('vendedor1') \g /dev/null
select pruebas.rechazo($$select public.kpi_cobranza(public.hoy_mx(), public.hoy_mx())$$, 'K5 El vendedor consulta los KPI de cobranza');
select pruebas.ok((select count(*) = 0 from public.v_cobranza_cuentas), 'K6 El vendedor no ve cuentas de cobranza');
reset role;

\echo '================ Crédito aceptado por MONTO MENOR: se cubre con más anticipo ================'
set role authenticated; select pruebas.como('vendedor1') \g /dev/null
select s.folio, s.total, s.monto_financiado, c.nivel from public.crear_solicitud('factura','venta_directa', pruebas.cn('Clínica Monto Menor'), null, '[{"codigo":9001,"cantidad":1}]', 'PPD','G03','99 Por definir', true, false, 0) s join public.creditos c on c.solicitud_id = s.id;
reset role;
set role authenticated; select pruebas.como('cobranza') \g /dev/null
select c.estado, c.monto_aprobado, c.nivel_aprobado, c.plazo_aprobado from public.decidir_credito(pruebas.cred(), 'aceptado_monto_menor', 22000, 'Aprobamos $22,000: completa con anticipo o recorta') c;
reset role;
set role authenticated; select pruebas.como('gerente') \g /dev/null
select pruebas.rechazo($$select public.autorizar_solicitud(pruebas.ult())$$, 'MM1 Autorizar sin cubrir la diferencia');
reset role;
set role authenticated; select pruebas.como('vendedor2') \g /dev/null
select pruebas.rechazo($$select public.cubrir_monto_menor(pruebas.ult(), 8000, null, 'x')$$, 'MM2 Otro vendedor cubre la diferencia');
reset role;
set role authenticated; select pruebas.como('vendedor1') \g /dev/null
select pruebas.rechazo($$select public.cubrir_monto_menor(pruebas.ult(), 5000, null, 'Cliente da $5,000')$$, 'MM3 Anticipo de $5,000 no alcanza (financiado $25,000 > $22,000)');
select pruebas.rechazo($$select public.cubrir_monto_menor(pruebas.ult(), null, null, 'nada')$$, 'MM4 Sin subir anticipo ni recortar');
select c.ajuste_forma, c.financiado_final, c.nivel_final, c.plazo_final from public.cubrir_monto_menor(pruebas.ult(), 8000, null, 'El cliente completa con $8,000 de anticipo') c;
select pruebas.ok((select s.anticipo = 8000 and s.monto_financiado = 22000 and c.nivel_final = 'C' and c.plazo_final = 30
                     from public.solicitudes s join public.creditos c on c.solicitud_id = s.id where s.id = pruebas.ult()),
                  'MM5 Anticipo sube a $8,000 → financiado $22,000 = monto aprobado, nivel C (30 días)');
select pruebas.rechazo($$select public.cubrir_monto_menor(pruebas.ult(), 9000, null, 'otra vez')$$, 'MM6 Cubrir dos veces');
reset role;
set role authenticated; select pruebas.como('gerente') \g /dev/null
select (public.autorizar_solicitud(pruebas.ult())).estado \g /dev/null
reset role;
set role authenticated; select pruebas.como('cobranza') \g /dev/null
select folio, total, anticipo, saldo, plazo_dias from public.v_cobranza_cuentas where solicitud_id = pruebas.ult();
select pruebas.ok((select total = 30000 and anticipo = 8000 and saldo = 22000 and plazo_dias = 30 from public.v_cobranza_cuentas where solicitud_id = pruebas.ult()),
                  'MM7 La cuenta nace con $30,000 − anticipo $8,000 = $22,000 a 30 días');
reset role;
select pruebas.ok((select count(*) = 1 from public.bitacora where accion = 'cubrir_monto_menor' and entidad_id = pruebas.ult()::text), 'MM8 Cómo se cubrió la diferencia queda en bitácora');

\echo '================ Crédito aceptado por MONTO MENOR: si no hay más anticipo, se recorta ================'
set role authenticated; select pruebas.como('vendedor1') \g /dev/null
select s.folio, s.total, s.monto_financiado, c.nivel from public.crear_solicitud('factura','venta_directa', pruebas.cn('Clínica Recorte'), null, '[{"codigo":2,"cantidad":20}]', 'PPD','G03','99 Por definir', true, false, 0) s join public.creditos c on c.solicitud_id = s.id;
reset role;
set role authenticated; select pruebas.como('director') \g /dev/null
select (public.decidir_credito(pruebas.cred(), 'aceptado_monto_menor', 20000, 'Aprobamos $20,000')).estado \g /dev/null
reset role;
set role authenticated; select pruebas.como('vendedor1') \g /dev/null
select pruebas.rechazo($$select public.cubrir_monto_menor(pruebas.ult(), null, jsonb_build_array(jsonb_build_object('solicitud_item_id', (select max(id) from public.solicitud_items), 'cantidad', 25)), 'subir')$$, 'MM9 El «recorte» sube la cantidad');
select pruebas.rechazo($$select public.cubrir_monto_menor(pruebas.ult(), null, jsonb_build_array(jsonb_build_object('solicitud_item_id', (select max(id) from public.solicitud_items), 'cantidad', 12)), 'recorte a 12')$$, 'MM10 Recorte a 12 piezas no alcanza ($20,880 > $20,000)');
select c.ajuste_forma, c.financiado_final, c.nivel_final from public.cubrir_monto_menor(pruebas.ult(), null, jsonb_build_array(jsonb_build_object('solicitud_item_id', (select max(id) from public.solicitud_items), 'cantidad', 11)), 'El cliente no da anticipo: se recorta a 11 piezas') c;
select pruebas.ok((select s.total = 19140 and s.monto_financiado = 19140 and i.cantidad = 11 and i.precio_unitario = 1500
                     from public.solicitudes s join public.solicitud_items i on i.solicitud_id = s.id where s.id = pruebas.ult()),
                  'MM11 Recorte a 11 piezas: 11 × $1,500 + IVA = $19,140 ≤ $20,000, mismo precio congelado');
reset role;

\echo '================ Cirugía: el anticipo cubre todo el consumo → cuenta sin saldo y saldo a favor ================'
set role authenticated; select pruebas.como('vendedor1') \g /dev/null
select s.folio, s.total as estimado, s.anticipo, s.monto_financiado, c.nivel from public.crear_solicitud('factura','cirugia_programada', pruebas.cn('Cirugía Saldo a Favor'), null, '[{"codigo":2,"cantidad":10}]',
  'PPD','G03','99 Por definir', true, true, 6000, public.hoy_mx() + 3, 'Artroscopía') s join public.creditos c on c.solicitud_id = s.id;
reset role;
set role authenticated; select pruebas.como('cobranza') \g /dev/null
select (public.decidir_credito(pruebas.cred(), 'aceptado', null, null)).estado \g /dev/null
reset role;
set role authenticated; select pruebas.como('director') \g /dev/null
select (public.autorizar_solicitud(pruebas.ult())).estado \g /dev/null
reset role;
set role authenticated; select pruebas.como('almacen') \g /dev/null
select public.ajustar_stock(2, (select stock from public.productos where codigo = 2) + 10, 5, 'Reposición de prueba') \g /dev/null
select (public.surtir_solicitud(pruebas.ult())).estado \g /dev/null
reset role;
set role authenticated; select pruebas.como('entrega') \g /dev/null
insert into storage.objects (bucket_id, name) select 'evidencias', 'envios/' || id || '/sf.jpg' from public.envios order by id desc limit 1;
select (public.marcar_entregado((select id from public.envios order by id desc limit 1), 'envios/' || (select id from public.envios order by id desc limit 1) || '/sf.jpg')).estado \g /dev/null
reset role;
set role authenticated; select pruebas.como('almacen') \g /dev/null
select (public.registrar_consumo(pruebas.ult(), jsonb_build_array(jsonb_build_object('solicitud_item_id', (select max(id) from public.solicitud_items), 'consumida', 2, 'buen_estado', 8, 'danada', 0)))).estado \g /dev/null
reset role;
set role authenticated; select pruebas.como('gerente') \g /dev/null
select pruebas.rechazo($$select public.reutilizar(pruebas.ult(), 'x')$$, 'RU1 El gerente_comercial usa «Re-utilizar»');
reset role;
set role authenticated; select pruebas.como('cobranza') \g /dev/null
select pruebas.rechazo($$select public.reutilizar(pruebas.ult(), 'no hace falta')$$, 'RU2 «Re-utilizar» cuando el consumo no supera lo autorizado');
select d.folio, d.es_a8, d.total from public.generar_a8(pruebas.ult()) d;
select folio, total, anticipo, saldo, estado, provisional, alerta_extrema from public.v_cobranza_cuentas where solicitud_id = pruebas.ult();
select pruebas.ok((select total = 3480 and anticipo = 3480 and saldo = 0 and estado = 'liquidada' and not provisional from public.v_cobranza_cuentas where solicitud_id = pruebas.ult()),
                  'SF1 Consumo 2 × $1,500 + IVA = $3,480 con anticipo de $6,000: la cuenta se cierra sin saldo');
select monto from public.saldos_favor where solicitud_id = pruebas.ult();
select pruebas.ok((select monto = 2520 from public.saldos_favor where solicitud_id = pruebas.ult()), 'SF2 El sobrante de $2,520 queda como saldo a favor del cliente');
select pruebas.ok((select (h ->> 'saldo_a_favor')::numeric = 2520 and (h ->> 'liquidadas')::int = 1 from public.historial_credito_cliente(pruebas.cn('Cirugía Saldo a Favor')) h), 'SF3 El historial del cliente muestra el saldo a favor');
select pruebas.ok((select (k ->> 'clientes_que_liquidaron')::int = 2 from public.kpi_cobranza(public.hoy_mx(), public.hoy_mx()) k), 'SF4 La cuenta cerrada por anticipo cuenta en «Clientes que liquidaron»');
select pruebas.rechazo($$select public.registrar_pago((select id from public.cobranza_cuentas where solicitud_id = pruebas.ult()), 'abono', 100)$$, 'SF5 Pago a una cuenta cerrada por anticipo');
reset role;
select pruebas.rechazo($$update public.saldos_favor set monto = 1$$, 'SF6 Editar un saldo a favor');
set role authenticated; select pruebas.como('vendedor1') \g /dev/null
select pruebas.ok((select count(*) = 1 from public.saldos_favor), 'SF7 El vendedor ve el saldo a favor de su cliente');
reset role;

\echo '================ KPI y alertas del día (Cobranza) ================'
update public.cobranza_cuentas set fecha_inicio = public.hoy_mx() - 28 where cliente_id = pruebas.cn('Clínica Monto Menor');
set role authenticated; select pruebas.como('cobranza') \g /dev/null
select pruebas.ok((select alerta_por_vencer and not alerta_vencida from public.v_cobranza_cuentas where cliente_id = pruebas.cn('Clínica Monto Menor')), 'AL1 Plazo de 30 días con 28 transcurridos: «por vencer» (3 días antes)');
select seccion, count(*) as cuentas, sum(saldo) as saldo from public.v_cobranza_cuentas where saldo > 0 and not provisional group by seccion order by seccion;
select public.kpi_cobranza(public.hoy_mx(), public.hoy_mx()) as kpi_dia;
reset role;

\echo '================ CONTPAQi: solo dirección y gerente_comercial ================'
set role authenticated; select pruebas.como('cobranza') \g /dev/null
select pruebas.rechazo($$select public.capturar_contpaqi((select max(id) from public.documentos_venta), 'B-1', null)$$, 'CQ1 Cobranza captura CONTPAQi');
reset role;
set role authenticated; select pruebas.como('gerente') \g /dev/null
select d.folio, d.contpaqi_folio from public.capturar_contpaqi((select max(id) from public.documentos_venta), 'B-1', null) d;
select pruebas.ok((select contpaqi_folio = 'B-1' from public.documentos_venta where id = (select max(id) from public.documentos_venta)), 'CQ2 gerente_comercial captura el folio CONTPAQi');
reset role;

\echo '================ Seguridad (repaso en la base de la Fase 4) ================'
set role authenticated; select pruebas.como('vendedor1') \g /dev/null
select pruebas.ok((select count(*) = 0 from public.producto_costos), 'SG1 Vendedor lee producto_costos: 0 renglones (RLS)');
select pruebas.ok((select count(*) = 0 from storage.objects where bucket_id = 'expediente'), 'SG2 Vendedor no ve las fotos del expediente');
select pruebas.rechazo($$select public.restructurar_plazo(1, 90, 'x')$$, 'SG3 Vendedor restructura');
select pruebas.rechazo($$select public.registrar_pago(1, 'abono', 1)$$, 'SG4 Vendedor registra un pago');
reset role;
