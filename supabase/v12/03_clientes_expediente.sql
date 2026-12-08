-- =====================================================================
-- DRM Medical v12 · Script 03 de 08 · Clientes y expediente de papelería
-- =====================================================================

-- RFC: persona moral 3 letras, física 4, fecha AAMMDD real, homoclave de 3.
create or replace function public.valida_rfc(p text) returns boolean
language plpgsql immutable set search_path = '' as $$
declare m text[]; anio int;
begin
  if p is null then return false; end if;
  m := regexp_match(upper(trim(p)), '^([A-ZÑ&]{3,4})([0-9]{2})([0-9]{2})([0-9]{2})([A-Z0-9]{3})$');
  if m is null then return false; end if;
  anio := case when m[2]::int <= 49 then 2000 + m[2]::int else 1900 + m[2]::int end;
  begin
    perform make_date(anio, m[3]::int, m[4]::int);
  exception when others then return false;
  end;
  return true;
end $$;

-- Regla RFC 2026-12-08: el RFC solo es obligatorio para factura o financiamiento
-- (se exige en la solicitud, script 04/05). Cliente de contado: sin RFC ni dirección
-- fiscal, se vende con remisión. Si se captura un RFC, debe ser válido.
create table public.clientes (
  id                bigint generated always as identity primary key,
  nombre            text not null check (length(trim(nombre)) > 1),
  tipo_persona      text check (tipo_persona in ('PF', 'PM')),   -- obligatorio para crédito
  telefono          text not null check (length(regexp_replace(telefono, '\D', '', 'g')) between 10 and 13),
  correo            text check (correo is null or correo = '' or correo ~* '^[^@\s]+@[^@\s]+\.[^@\s]+$'),
  direccion         text not null check (length(trim(direccion)) > 4),
  rfc               text check (rfc is null or public.valida_rfc(rfc)),
  direccion_fiscal  text,
  vendedor_id       uuid references public.perfiles(id),
  activo            boolean not null default true,
  creado_en         timestamptz not null default now()
);
create unique index clientes_rfc_unico on public.clientes (upper(rfc)) where rfc is not null;
create index clientes_vendedor_idx on public.clientes (vendedor_id);

create or replace function public.trg_clientes_normaliza() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  new.rfc := nullif(upper(trim(new.rfc)), '');
  new.direccion_fiscal := nullif(trim(new.direccion_fiscal), '');
  new.nombre := trim(new.nombre);
  if tg_op = 'INSERT' then
    if public.mi_rol() = 'vendedor' or new.vendedor_id is null then
      new.vendedor_id := auth.uid();
    end if;
  elsif new.vendedor_id is distinct from old.vendedor_id and not public.es_direccion() then
    raise exception 'Solo director o gerente_comercial reasignan clientes.';
  end if;
  return new;
end $$;

create trigger clientes_normaliza before insert or update on public.clientes
  for each row execute function public.trg_clientes_normaliza();

-- ¿El cliente puede facturar o recibir crédito? (RFC y dirección fiscal)
create or replace function public.cliente_tiene_datos_fiscales(p_cliente bigint) returns boolean
language sql stable security definer set search_path = '' as
$$ select coalesce((select rfc is not null and direccion_fiscal is not null
                      from public.clientes where id = p_cliente), false) $$;

-- ---------------------------------------------------------------------
-- Expediente de papelería (archivos en bucket PRIVADO 'expediente', script 08)
-- PF: INE ambos lados, constancia de situación fiscal, comprobante de domicilio.
-- PM: INE del representante (ambos lados), constancia, comprobante, acta constitutiva.
-- Se reutiliza: la papelería vigente del expediente sirve para créditos nuevos.
-- ---------------------------------------------------------------------
create type public.tipo_documento as enum (
  'ine_frente', 'ine_reverso', 'constancia_fiscal', 'comprobante_domicilio', 'acta_constitutiva');

create table public.cliente_documentos (
  id            bigint generated always as identity primary key,
  cliente_id    bigint not null references public.clientes(id) on delete restrict,
  tipo          public.tipo_documento not null,
  storage_path  text not null unique,     -- debe ser '<cliente_id>/...' dentro del bucket expediente
  vigente       boolean not null default true,
  subido_por    uuid references public.perfiles(id) default auth.uid(),
  subido_en     timestamptz not null default now(),
  constraint doc_ruta_del_cliente check (split_part(storage_path, '/', 1) = cliente_id::text)
);
create index cliente_documentos_cliente_idx on public.cliente_documentos (cliente_id, tipo) where vigente;

-- Al subir un documento nuevo del mismo tipo, el anterior deja de estar vigente.
create or replace function public.trg_documento_reemplaza() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  update public.cliente_documentos set vigente = false
   where cliente_id = new.cliente_id and tipo = new.tipo and vigente and id <> new.id;
  return new;
end $$;
create trigger documento_reemplaza after insert on public.cliente_documentos
  for each row execute function public.trg_documento_reemplaza();

-- Estado de la papelería SIN exponer archivos: el vendedor lo usa para saber
-- qué falta (no ve ni descarga las fotos). Solo para sus clientes o roles de dirección/cobranza.
create or replace function public.papeleria_estado(p_cliente bigint)
returns table (tipo_persona text, faltantes text[], completa boolean)
language plpgsql stable security definer set search_path = '' as $$
declare v_tp text; v_req text[]; v_tiene text[];
begin
  select c.tipo_persona into v_tp from public.clientes c
   where c.id = p_cliente
     and (public.tiene_rol('director', 'gerente_comercial', 'cobranza') or c.vendedor_id = auth.uid());
  if not found then raise exception 'Sin acceso a este cliente.'; end if;
  v_req := case v_tp
    when 'PF' then array['ine_frente', 'ine_reverso', 'constancia_fiscal', 'comprobante_domicilio']
    when 'PM' then array['ine_frente', 'ine_reverso', 'constancia_fiscal', 'comprobante_domicilio', 'acta_constitutiva']
    else null end;
  select coalesce(array_agg(distinct d.tipo::text), '{}') into v_tiene
    from public.cliente_documentos d where d.cliente_id = p_cliente and d.vigente;
  tipo_persona := v_tp;
  faltantes := case when v_req is null then array['tipo_persona']
                    else array(select x from unnest(v_req) x where x <> all(v_tiene)) end;
  completa := cardinality(faltantes) = 0;
  return next;
end $$;
