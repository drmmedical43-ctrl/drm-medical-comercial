-- =====================================================================
-- DRM Medical v12 · Script 01 de 08 · Base, perfiles, roles y bitácora
-- Pegar en Supabase > SQL Editor > New query > Run. Correr en orden 01→08.
-- =====================================================================

-- Protección: estos scripts son para un proyecto limpio. Si ya corriste los
-- scripts de la versión anterior (v1), se detiene aquí para no mezclar esquemas.
do $$
begin
  if to_regclass('public.productos_costos') is not null
     or to_regclass('public.cobranza_estado') is not null then
    raise exception 'Este proyecto tiene el esquema anterior (v1). Avísame antes de seguir: hay que respaldarlo y limpiarlo primero.';
  end if;
end $$;

create extension if not exists btree_gist with schema extensions;  -- para impedir traslapes de renta

-- ---------------------------------------------------------------------
-- Roles de la app (el rol de gerencia se llama exactamente gerente_comercial)
-- ---------------------------------------------------------------------
create type public.rol_usuario as enum
  ('director', 'gerente_comercial', 'vendedor', 'almacen', 'entrega', 'cobranza');

-- Fecha de negocio (zona horaria de la operación)
create or replace function public.hoy_mx() returns date
language sql stable set search_path = '' as
$$ select (now() at time zone 'America/Mazatlan')::date $$;

-- ---------------------------------------------------------------------
-- Perfiles: 1 a 1 con Supabase Auth. Los usuarios no se borran, se desactivan.
-- ---------------------------------------------------------------------
create table public.perfiles (
  id          uuid primary key references auth.users(id) on delete restrict,
  nombre      text not null default '',
  usuario     text unique,
  rol         public.rol_usuario,            -- null = pendiente de asignar por director/gerente
  activo      boolean not null default false,
  creado_en   timestamptz not null default now(),
  constraint perfil_activo_con_rol check (not activo or rol is not null)
);

-- Cada usuario nuevo de Auth nace con perfil inactivo y sin rol (nadie entra solo).
create or replace function public.trg_auth_nuevo_usuario() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.perfiles (id, nombre, usuario)
  values (new.id,
          coalesce(new.raw_user_meta_data ->> 'nombre', ''),
          lower(split_part(coalesce(new.email, new.id::text), '@', 1)))
  on conflict (id) do nothing;
  return new;
end $$;

create trigger auth_nuevo_usuario after insert on auth.users
  for each row execute function public.trg_auth_nuevo_usuario();

-- Rol del usuario actual, siempre leído de perfiles (null si no está activo)
create or replace function public.mi_rol() returns public.rol_usuario
language sql stable security definer set search_path = '' as
$$ select rol from public.perfiles where id = auth.uid() and activo $$;

create or replace function public.tiene_rol(variadic roles public.rol_usuario[]) returns boolean
language sql stable security definer set search_path = '' as
$$ select coalesce(public.mi_rol() = any(roles), false) $$;

-- director o gerente_comercial
create or replace function public.es_direccion() returns boolean
language sql stable security definer set search_path = '' as
$$ select public.tiene_rol('director', 'gerente_comercial') $$;

-- ---------------------------------------------------------------------
-- Bitácora: SOLO INSERCIÓN. Nadie (ni el dueño) puede editarla ni borrarla.
-- ---------------------------------------------------------------------
create table public.bitacora (
  id          bigint generated always as identity primary key,
  fecha       timestamptz not null default now(),
  usuario_id  uuid references public.perfiles(id),
  rol         public.rol_usuario,
  accion      text not null check (accion in (
                'decision_credito', 'autorizacion_especial', 'reutilizar',
                'restructura', 'cambio_precio', 'alta_usuario', 'baja_usuario',
                'cambio_usuario', 'regreso_incompleto_renta')),
  entidad     text not null,
  entidad_id  text,
  motivo      text,
  datos       jsonb not null default '{}'::jsonb
);
create index bitacora_fecha_idx on public.bitacora (fecha desc);
create index bitacora_entidad_idx on public.bitacora (entidad, entidad_id);

create or replace function public.trg_bitacora_inmutable() returns trigger
language plpgsql set search_path = '' as $$
begin
  raise exception 'La bitácora es de solo inserción: no se puede modificar ni borrar.';
end $$;

create trigger bitacora_sin_update before update or delete on public.bitacora
  for each row execute function public.trg_bitacora_inmutable();
create trigger bitacora_sin_truncate before truncate on public.bitacora
  for each statement execute function public.trg_bitacora_inmutable();

-- Único camino para escribir en bitácora (lo usan las funciones y triggers)
create or replace function public._bitacora(
  p_accion text, p_entidad text, p_entidad_id text, p_motivo text, p_datos jsonb default '{}'::jsonb)
returns void language plpgsql security definer set search_path = '' as $$
begin
  insert into public.bitacora (usuario_id, rol, accion, entidad, entidad_id, motivo, datos)
  values (auth.uid(), public.mi_rol(), p_accion, p_entidad, p_entidad_id, p_motivo, coalesce(p_datos, '{}'::jsonb));
end $$;

-- ---------------------------------------------------------------------
-- Alta / baja / cambio de usuarios (con bitácora)
-- La cuenta se crea en Supabase > Authentication > Add user (o invitación);
-- aquí director o gerente_comercial le asignan nombre, rol y la activan.
-- Solo un director puede asignar o modificar a director o gerente_comercial.
-- ---------------------------------------------------------------------
create or replace function public.admin_guardar_usuario(
  p_id uuid, p_nombre text, p_rol public.rol_usuario, p_activo boolean, p_motivo text)
returns public.perfiles language plpgsql security definer set search_path = '' as $$
declare
  v_ant public.perfiles;
  v_new public.perfiles;
  v_accion text;
begin
  if not public.es_direccion() then
    raise exception 'Solo director o gerente_comercial administran usuarios.';
  end if;
  if coalesce(trim(p_motivo), '') = '' then
    raise exception 'El motivo es obligatorio.';
  end if;
  select * into v_ant from public.perfiles where id = p_id for update;
  if not found then raise exception 'Usuario no encontrado.'; end if;
  if (p_rol in ('director', 'gerente_comercial') or v_ant.rol in ('director', 'gerente_comercial'))
     and public.mi_rol() <> 'director' then
    raise exception 'Solo un director puede asignar o modificar a director o gerente_comercial.';
  end if;
  if p_id = auth.uid() and (p_rol is distinct from v_ant.rol or not p_activo) then
    raise exception 'No puedes cambiar tu propio rol ni darte de baja.';
  end if;

  update public.perfiles
     set nombre = coalesce(nullif(trim(p_nombre), ''), nombre), rol = p_rol, activo = p_activo
   where id = p_id returning * into v_new;

  v_accion := case
    when p_activo and not v_ant.activo then 'alta_usuario'
    when not p_activo and v_ant.activo then 'baja_usuario'
    else 'cambio_usuario' end;
  perform public._bitacora(v_accion, 'perfiles', p_id::text, p_motivo,
    jsonb_build_object('antes', to_jsonb(v_ant), 'despues', to_jsonb(v_new)));
  return v_new;
end $$;
