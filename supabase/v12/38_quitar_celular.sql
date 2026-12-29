-- =====================================================================
-- DRM Medical v12 · Script 38 · Guardar sin celular también a un cliente que ya tenía uno
-- Pegar en Supabase > SQL Editor > New query > Run. Correr después del 37 (no volver a correr el 37 después).
-- Se puede correr más de una vez sin problema.
--
--   Pedido del usuario (2026-12-29): la opción de guardar sin celular debe estar siempre, con la alerta de que
--   hay que registrarlo para hacer cotizaciones y solicitudes.
--   · El 37 no dejaba quitar un celular ya capturado; ahora sí.
--   · Como una cotización en espera puede quedarse sin celular, tampoco se confirma hasta agregarlo.
-- =====================================================================

create or replace function public.trg_clientes_contacto() returns trigger
language plpgsql set search_path = '' as $$
begin
  new.telefono := nullif(trim(new.telefono), '');
  new.contacto_nombre := nullif(trim(new.contacto_nombre), '');
  new.contacto_puesto := nullif(trim(new.contacto_puesto), '');
  if new.tipo_cliente is distinct from 'clinica' then
    new.contacto_nombre := null; new.contacto_puesto := null;
  end if;
  return new;
end $$;

drop trigger if exists cotizacion_confirma_celular on public.cotizaciones;
create trigger cotizacion_confirma_celular before update of estado on public.cotizaciones
  for each row when (new.estado = 'confirmada' and old.estado is distinct from new.estado)
  execute function public.trg_exige_celular();
