-- =====================================================================
-- DRM Medical v12 · Script 19 · Alta de usuarios desde la app
--   La Edge Function «crear-usuario» (servidor de Supabase, con service_role) crea la cuenta solo si
--   quien la llama es director o gerente_comercial activo; para eso lee public.perfiles.
--   En proyectos nuevos de Supabase la service_role no recibe permisos sobre tablas creadas por SQL.
--   Nombre, puesto y activación los sigue poniendo admin_guardar_usuario (reglas y bitácora en la base).
-- Correr después del 18. Se puede volver a correr sin error.
-- =====================================================================
grant usage on schema public to service_role;
grant select on public.perfiles to service_role;
