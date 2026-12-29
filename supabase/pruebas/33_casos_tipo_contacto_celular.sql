-- Clínica/hospital o persona física, contacto y alta sin celular (scripts 37 y 38). Correr después de 32_casos_prospecto_cliente.sql.
\set QUIET on
\pset footer off
\echo '================ Tipo de cliente, contacto y alta sin celular ================'
set role authenticated; select pruebas.como('vendedor1') \g /dev/null
insert into public.clientes (nombre, telefono, direccion, tipo_cliente, contacto_nombre, contacto_puesto)
  values ('TC Betesda', null, 'Calle TC 1, Mazatlán', 'clinica', ' Raúl Camacho ', 'Doctor(a)'),
         ('TC Persona', '', 'Calle TC 2, Mazatlán', 'persona', 'No va', 'Ventas'),
         ('TC Anterior', '6692000081', 'Calle TC 3, Mazatlán', null, null, null);
select pruebas.ok((select telefono is null and contacto_nombre = 'Raúl Camacho' and contacto_puesto = 'Doctor(a)' and prospecto from public.clientes where nombre = 'TC Betesda'), 'CC1 Clínica con contacto y puesto se guarda sin celular');
select pruebas.ok((select telefono is null and contacto_nombre is null and contacto_puesto is null from public.clientes where nombre = 'TC Persona'), 'CC2 Persona física sin celular; no lleva contacto');
select pruebas.ok((select tipo_cliente is null from public.clientes where nombre = 'TC Anterior'), 'CC3 Un alta sin tipo (Excel) sigue entrando');
select pruebas.rechazo($$insert into public.clientes (nombre, telefono, direccion, tipo_cliente) values ('TC Mal', '6692000082', 'Calle TC 4', 'clinica')$$, 'CC4 Clínica sin contacto no se guarda');
select pruebas.rechazo($$insert into public.clientes (nombre, telefono, direccion, tipo_cliente, contacto_nombre, contacto_puesto) values ('TC Mal', '6692000082', 'Calle TC 4', 'clinica', 'Raúl', ' ')$$, 'CC5 Clínica con contacto sin puesto no se guarda');
select pruebas.rechazo($$insert into public.clientes (nombre, telefono, direccion) values ('TC Mal', '669', 'Calle TC 4')$$, 'CC6 Un celular incompleto sigue sin aceptarse');
select pruebas.ok((public.marcar_cliente_existente(pruebas.cn('TC Persona'))).prospecto = false, 'CC7 «Ya era cliente» también puede quedar sin celular');

select pruebas.rechazo($$select public.guardar_cotizacion(null, pruebas.cn('TC Betesda'), true, '[{"codigo":620,"cantidad":1,"precio_aplicado":400}]', 'en_espera')$$, 'CC8 Sin celular no se hace la cotización');
select pruebas.rechazo($$select public.crear_solicitud('remision', 'venta_directa', pruebas.cn('TC Persona'), null, '[{"codigo":620,"cantidad":1}]', 'Contado', null, '01 Efectivo', false, false, 0)$$, 'CC9 Sin celular no se hace la remisión');
update public.clientes set rfc = 'PEPJ800101TC1', direccion_fiscal = 'Calle fiscal 1', tipo_persona = 'PF' where nombre = 'TC Persona';
select pruebas.rechazo($$select public.crear_solicitud('factura', 'venta_directa', pruebas.cn('TC Persona'), null, '[{"codigo":620,"cantidad":1}]', 'PUE', 'G03', '01 Efectivo', false, false, 0)$$, 'CC10 Sin celular no se hace la factura');

update public.clientes set telefono = '6692000083' where nombre in ('TC Betesda', 'TC Persona');
select pruebas.ok((public.guardar_cotizacion(null, pruebas.cn('TC Betesda'), true, '[{"codigo":620,"cantidad":1,"precio_aplicado":400}]', 'en_espera')).folio is not null, 'CC11 Con el celular agregado ya se cotiza');
select pruebas.ok((public.crear_solicitud('factura', 'venta_directa', pruebas.cn('TC Persona'), null, '[{"codigo":620,"cantidad":1}]', 'PUE', 'G03', '01 Efectivo', false, false, 0)).folio is not null, 'CC12 Y ya se factura');
update public.clientes set telefono = null where nombre = 'TC Betesda';
select pruebas.ok((select telefono is null from public.clientes where nombre = 'TC Betesda'), 'CC13 Un cliente que ya tenía celular se puede guardar sin él (script 38)');
select c.id as ccc, c.cliente_id as cccl from public.cotizaciones c where c.cliente_id = pruebas.cn('TC Betesda') \gset
select pruebas.rechazo(format('select public.guardar_cotizacion(%s, %s, true, ''[{"codigo":620,"cantidad":1,"precio_aplicado":400}]'', ''confirmada'')', :ccc, :cccl), 'CC16 Sin celular no se confirma la cotización que estaba en espera');
select pruebas.ok((public.guardar_cotizacion(:ccc, :cccl, true, '[{"codigo":620,"cantidad":1,"precio_aplicado":400}]', 'cancelada')).estado = 'cancelada', 'CC17 Pero sí se cancela');
update public.clientes set telefono = '6692000084' where nombre = 'TC Betesda';
select pruebas.ok((select telefono = '6692000084' from public.clientes where nombre = 'TC Betesda'), 'CC14 Se vuelve a poner el celular');
update public.clientes set tipo_cliente = 'persona' where nombre = 'TC Betesda';
select pruebas.ok((select contacto_nombre is null from public.clientes where nombre = 'TC Betesda'), 'CC15 Al cambiar a persona física se quita el contacto');
reset role;
