-- =====================================================================
-- DRM Medical v12 · Script 10 · Activar al PRIMER director (una sola vez)
-- 1) Supabase › Authentication › Users › Add user: crea la cuenta (correo + contraseña, «Auto confirm»).
-- 2) Cambia el correo de abajo y corre este script. Después, los demás usuarios
--    se activan desde la app (menú Usuarios), con bitácora.
-- =====================================================================
update public.perfiles p
   set rol = 'director', activo = true, nombre = coalesce(nullif(p.nombre, ''), 'Director')
  from auth.users u
 where u.id = p.id and lower(u.email) = lower('CAMBIA-ESTE-CORREO@dominio.com')
returning p.id, p.usuario, p.rol, p.activo;
