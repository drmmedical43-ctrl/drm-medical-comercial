-- =====================================================================
-- DRM Medical v12 · Script 18 · Fase 7: tipo de cambio del dólar diario
--   Fuente oficial: Banxico FIX (serie SF43718), que trae la Edge Function «tipo-cambio».
--   Respaldo: el último dato oficial guardado; si nunca hubo uno, el 17.34 del Excel, etiquetado.
--   Siempre con fecha y fuente visibles.
-- Correr después del 17. Se puede volver a correr completo sin error.
-- =====================================================================

-- Tipo de cambio vigente para hoy (o para la fecha que se pida)
create or replace function public.tipo_cambio_vigente(p_fecha date default null)
returns table (fecha date, valor numeric, fuente text, es_respaldo boolean, dias_atraso integer)
language plpgsql stable security definer set search_path = '' as $$
declare v_hoy date := coalesce(p_fecha, public.hoy_mx());
begin
  if public.mi_rol() is null and auth.uid() is not null then raise exception 'Usuario sin puesto activo.'; end if;
  return query
    select t.fecha, t.valor, t.fuente, t.es_respaldo, (v_hoy - t.fecha)::int
      from public.tipo_cambio t where t.fecha <= v_hoy and not t.es_respaldo
     order by t.fecha desc limit 1;
  if not found then
    return query select null::date, 17.34::numeric, 'Respaldo del Excel (17.34): aún no hay dato oficial'::text, true, null::int;
  end if;
end $$;

-- La tabla solo la escribe la Edge Function (service_role); en la app es de solo lectura.
revoke insert, update, delete on public.tipo_cambio from authenticated, anon;
-- En proyectos nuevos de Supabase la service_role no recibe permisos sobre tablas creadas por SQL: se le dan aquí.
grant select, insert, update on public.tipo_cambio to service_role;
grant execute on function public.tipo_cambio_vigente(date) to authenticated;

-- Actualización diaria automática (12:30 de Mazatlán, de lunes a viernes; Banxico publica el FIX a las 12:00 de CDMX).
-- Requiere las extensiones pg_cron y pg_net activas y la función «tipo-cambio» publicada. Si no están, la app la pide
-- al abrir Catálogo o Cotizaciones cuando el dato no es del día.
do $$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') and exists (select 1 from pg_extension where extname = 'pg_net') then
    perform cron.unschedule(jobid) from cron.job where jobname = 'drm-tipo-cambio';
    perform cron.schedule('drm-tipo-cambio', '30 19 * * 1-5',
      $c$select net.http_post(url := 'https://zatoysspzhtpzfobzrzy.supabase.co/functions/v1/tipo-cambio', headers := '{"Content-Type": "application/json"}'::jsonb, body := '{}'::jsonb)$c$);
  else
    raise notice 'pg_cron o pg_net no están activos: el tipo de cambio se actualizará cuando alguien abra Catálogo o Cotizaciones.';
  end if;
end $$;
