-- =====================================================================
-- DRM Medical v12 · Script 37 · Clínica/hospital o persona física, contacto, y alta sin celular
-- Pegar en Supabase > SQL Editor > New query > Run. Correr después del 36 y ANTES de publicar la app.
-- Se puede correr más de una vez sin problema.
--
--   Pedido del usuario (2026-12-29):
--   · Al registrar un cliente o prospecto se elige clínica/hospital o persona física.
--   · Clínica/hospital guarda con quién se tiene contacto y su puesto (RH, doctor, dueño, ventas…).
--   · Se puede guardar «sin celular por ahora», pero hay que agregarlo para hacer una cotización,
--     factura o remisión.
--   Los clientes que ya estaban quedan sin tipo hasta que alguien los edite: no se adivina.
-- =====================================================================

alter table public.clientes add column if not exists tipo_cliente text;
alter table public.clientes add column if not exists contacto_nombre text;
alter table public.clientes add column if not exists contacto_puesto text;
alter table public.clientes drop constraint if exists clientes_tipo_cliente_check;
alter table public.clientes add constraint clientes_tipo_cliente_check check (tipo_cliente in ('clinica', 'persona'));
alter table public.clientes drop constraint if exists clientes_contacto_check;
alter table public.clientes add constraint clientes_contacto_check
  check (tipo_cliente is distinct from 'clinica' or (contacto_nombre is not null and contacto_puesto is not null));

-- Sin celular = null. Si se captura, sigue siendo de 10 a 13 dígitos (clientes_telefono_check).
alter table public.clientes alter column telefono drop not null;

create or replace function public.trg_clientes_contacto() returns trigger
language plpgsql set search_path = '' as $$
begin
  new.telefono := nullif(trim(new.telefono), '');
  new.contacto_nombre := nullif(trim(new.contacto_nombre), '');
  new.contacto_puesto := nullif(trim(new.contacto_puesto), '');
  if new.tipo_cliente is distinct from 'clinica' then
    new.contacto_nombre := null; new.contacto_puesto := null;
  end if;
  -- Ya con celular, se puede cambiar por otro pero no quitar: puede tener cotizaciones o pedidos en curso.
  if tg_op = 'UPDATE' and old.telefono is not null and new.telefono is null then
    raise exception 'Este cliente ya tiene celular: cámbialo por otro, no se puede dejar vacío.';
  end if;
  return new;
end $$;
drop trigger if exists clientes_contacto on public.clientes;
create trigger clientes_contacto before insert or update on public.clientes
  for each row execute function public.trg_clientes_contacto();

-- Sin celular no nace cotización ni solicitud (factura o remisión), venga de donde venga.
create or replace function public.trg_exige_celular() returns trigger
language plpgsql security definer set search_path = '' as $$
declare v_nombre text;
begin
  select nombre into v_nombre from public.clientes where id = new.cliente_id and telefono is null;
  if found then
    raise exception 'Falta el celular de %: agrégalo para hacer la %.', v_nombre,
      case when tg_table_name = 'cotizaciones' then 'cotización' else 'factura o remisión' end;
  end if;
  return new;
end $$;
revoke all on function public.trg_exige_celular() from public, anon, authenticated;
drop trigger if exists cotizacion_exige_celular on public.cotizaciones;
create trigger cotizacion_exige_celular before insert on public.cotizaciones
  for each row execute function public.trg_exige_celular();
drop trigger if exists solicitud_exige_celular on public.solicitudes;
create trigger solicitud_exige_celular before insert on public.solicitudes
  for each row execute function public.trg_exige_celular();
