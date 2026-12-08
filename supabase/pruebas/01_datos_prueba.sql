-- Datos SOLO de prueba (usuarios ficticios por rol, 4 productos con precios del Excel, clientes ficticios)
insert into auth.users (id, email) values
 ('00000000-0000-0000-0000-0000000000d1','director@prueba.mx'),
 ('00000000-0000-0000-0000-0000000000a1','gerente@prueba.mx'),
 ('00000000-0000-0000-0000-0000000000b1','vendedor1@prueba.mx'),
 ('00000000-0000-0000-0000-0000000000b2','vendedor2@prueba.mx'),
 ('00000000-0000-0000-0000-0000000000c1','cobranza@prueba.mx'),
 ('00000000-0000-0000-0000-0000000000e1','almacen@prueba.mx'),
 ('00000000-0000-0000-0000-0000000000f1','entrega@prueba.mx');
update public.perfiles set activo = true, rol = case usuario
  when 'director' then 'director' when 'gerente' then 'gerente_comercial'
  when 'vendedor1' then 'vendedor' when 'vendedor2' then 'vendedor'
  when 'cobranza' then 'cobranza' when 'almacen' then 'almacen' when 'entrega' then 'entrega' end::public.rol_usuario;
insert into public.productos (codigo, nombre, precio_lista, stock) values
 (2,'Kit de trócares con empaque rígido',1500,50),(102,'Producto 102',950,50),
 (176,'Producto 176',59.28,50),(620,'Producto 620',400,50),(210,'Producto 210',0,0);
insert into public.producto_costos values (2,430,now()),(620,200,now());
insert into public.clientes (nombre, tipo_persona, telefono, direccion, rfc, direccion_fiscal, vendedor_id) values
 ('Cliente PF Uno','PF','6691234567','Calle 1 #100, Mazatlán','PEPJ800101AB1','Calle 1 #100, Mazatlán','00000000-0000-0000-0000-0000000000b1'),
 ('Cliente Dos','PM','6699876543','Av. 2 #200, Culiacán','ABC010101AB2','Av. 2 #200, Culiacán','00000000-0000-0000-0000-0000000000b2'),
 ('Cliente contado sin RFC',null,'6690000000','Calle 3 #3, Mazatlán',null,null,'00000000-0000-0000-0000-0000000000b1');
