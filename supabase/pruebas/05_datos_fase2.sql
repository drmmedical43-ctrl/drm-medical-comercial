-- Usuarios y clientes ficticios para la Fase 2 (sin productos: el catálogo entra por la importación)
insert into auth.users (id, email) values
 ('00000000-0000-0000-0000-0000000000d1','director@prueba.mx'),
 ('00000000-0000-0000-0000-0000000000a1','gerente@prueba.mx'),
 ('00000000-0000-0000-0000-0000000000b1','vendedor1@prueba.mx'),
 ('00000000-0000-0000-0000-0000000000b2','vendedor2@prueba.mx'),
 ('00000000-0000-0000-0000-0000000000c1','cobranza@prueba.mx'),
 ('00000000-0000-0000-0000-0000000000e1','almacen@prueba.mx');
update public.perfiles set activo = true, rol = case usuario
  when 'director' then 'director' when 'gerente' then 'gerente_comercial'
  when 'vendedor1' then 'vendedor' when 'vendedor2' then 'vendedor'
  when 'cobranza' then 'cobranza' when 'almacen' then 'almacen' end::public.rol_usuario;
