-- =====================================================================
-- DRM Medical v12 · Script 25 · Nota de la vendedora en el pedido (para cobranza)
--   Pedido del usuario (2026-12-09): que la vendedora pueda dejar una nota en el pedido (p. ej. «factura todo,
--   sin financiamiento, pide 15 días para pagar») y cobranza la vea para dar seguimiento.
-- Correr después del 24. Se puede volver a correr sin error.
-- =====================================================================
alter table public.solicitudes add column if not exists nota_vendedor text;

create or replace function public.guardar_nota_solicitud(p_id bigint, p_nota text)
returns public.solicitudes language plpgsql security definer set search_path = '' as $$
declare s public.solicitudes;
begin
  select * into s from public.solicitudes where id = p_id for update;
  if not found then raise exception 'Solicitud no encontrada.'; end if;
  if not (s.vendedor_id = auth.uid() or public.es_direccion()) then raise exception 'Solo quien hizo el pedido (o dirección) deja la nota.'; end if;
  if s.estado in ('cancelada', 'cerrada') then raise exception 'El pedido ya está %.', s.estado; end if;
  update public.solicitudes set nota_vendedor = nullif(trim(p_nota), '') where id = p_id returning * into s;
  return s;
end $$;
revoke all on function public.guardar_nota_solicitud(bigint, text) from public, anon;
grant execute on function public.guardar_nota_solicitud(bigint, text) to authenticated;
