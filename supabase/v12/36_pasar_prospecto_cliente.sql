-- =====================================================================
-- DRM Medical v12 · Script 36 · Pasar un cliente a prospectos, o un prospecto a clientes
-- Pegar en Supabase > SQL Editor > New query > Run. Correr después del 35.
-- Se puede correr más de una vez sin problema.
--
--   Pedido del usuario (2026-12-22): si se capturó en la lista equivocada, corregirlo con un botón en «Editar datos».
--   · La vendedora lo pide con un motivo y no se mueve hasta que gerente_comercial (o el director) lo confirma.
--   · Si quien lo pide ya es gerente_comercial o director, el cambio se aplica en ese momento.
--   · Un cliente con pedidos autorizados, rentas, cuentas por cobrar o saldo a favor no regresa a prospectos.
--   · Lo de siempre no cambia: al confirmarse un pedido, el prospecto pasa solo a clientes (y si había una
--     petición pendiente, se cierra).
--   · Cada petición, confirmación y rechazo queda en bitácora.
-- =====================================================================

create table if not exists public.cliente_cambios_tipo (
  id              bigint generated always as identity primary key,
  cliente_id      bigint not null references public.clientes(id) on delete cascade,
  a_prospecto     boolean not null,          -- true = pasar a prospectos · false = pasar a clientes
  motivo          text not null check (trim(motivo) <> ''),
  estado          text not null default 'pendiente'
                    check (estado in ('pendiente', 'aprobado', 'rechazado', 'retirado', 'sin_efecto')),
  solicitado_por  uuid references public.perfiles(id),
  solicitado_en   timestamptz not null default now(),
  resuelto_por    uuid references public.perfiles(id),
  resuelto_en     timestamptz,
  nota            text
);
create unique index if not exists cliente_cambio_pendiente_uno on public.cliente_cambios_tipo (cliente_id) where estado = 'pendiente';
create index if not exists cliente_cambios_cliente_idx on public.cliente_cambios_tipo (cliente_id);

-- La app solo la lee; se escribe con las funciones de abajo.
alter table public.cliente_cambios_tipo enable row level security;
revoke all on public.cliente_cambios_tipo from anon, authenticated;
grant select on public.cliente_cambios_tipo to authenticated;
drop policy if exists cambios_tipo_sel on public.cliente_cambios_tipo;
create policy cambios_tipo_sel on public.cliente_cambios_tipo for select to authenticated
  using (public.es_direccion() or exists (select 1 from public.clientes c where c.id = cliente_id and c.vendedor_id = auth.uid()));

-- Agrega la acción a bitácora conservando las que ya haya.
do $$
declare v_acc text[];
begin
  select array_agg(distinct m[1]) into v_acc
    from pg_constraint c, regexp_matches(pg_get_constraintdef(c.oid), '''([a-z0-9_]+)''', 'g') m
   where c.conrelid = 'public.bitacora'::regclass and c.conname = 'bitacora_accion_check';
  if v_acc is null then raise exception 'No se encontró bitacora_accion_check: corre antes los scripts anteriores.'; end if;
  if not 'cambio_tipo_cliente' = any (v_acc) then
    alter table public.bitacora drop constraint bitacora_accion_check;
    execute 'alter table public.bitacora add constraint bitacora_accion_check check (accion in ('
      || (select string_agg(quote_literal(x), ', ' order by x) from unnest(v_acc || 'cambio_tipo_cliente'::text) x) || '))';
  end if;
end $$;

-- Lo que impide regresar un cliente a prospectos (vacío = se puede).
create or replace function public._operacion_cliente(p_id bigint) returns text
language sql stable security definer set search_path = '' as $$
  select concat_ws(', ',
    case when exists (select 1 from public.solicitudes where cliente_id = p_id and estado not in ('pendiente', 'cancelada')) then 'pedidos autorizados' end,
    case when exists (select 1 from public.rentas where cliente_id = p_id and estado in ('en_curso', 'regresada')) then 'rentas' end,
    case when exists (select 1 from public.cobranza_cuentas where cliente_id = p_id) then 'cuentas por cobrar' end,
    case when exists (select 1 from public.saldos_favor where cliente_id = p_id) then 'saldo a favor' end)
$$;
revoke all on function public._operacion_cliente(bigint) from public, anon, authenticated;

-- Aplica el cambio ya confirmado (el cliente llega bloqueado por quien llama).
create or replace function public._aplicar_cambio_tipo(p_cambio bigint, p_nota text)
returns public.cliente_cambios_tipo language plpgsql security definer set search_path = '' as $$
declare k public.cliente_cambios_tipo; c public.clientes; v_uso text;
begin
  select * into k from public.cliente_cambios_tipo where id = p_cambio;
  select * into c from public.clientes where id = k.cliente_id;
  if k.a_prospecto then
    v_uso := public._operacion_cliente(c.id);
    if v_uso <> '' then raise exception 'No puede pasar a prospectos: % ya tiene %.', c.nombre, v_uso; end if;
  end if;
  update public.cliente_cambios_tipo set estado = 'aprobado', resuelto_por = auth.uid(), resuelto_en = now(), nota = nullif(trim(p_nota), '')
   where id = k.id returning * into k;
  update public.clientes set prospecto = k.a_prospecto where id = c.id;
  perform public._bitacora('cambio_tipo_cliente', 'clientes', c.id::text, k.motivo,
    jsonb_build_object('paso', 'confirmado', 'cliente', c.nombre, 'de', case when c.prospecto then 'prospecto' else 'cliente' end,
      'a', case when k.a_prospecto then 'prospecto' else 'cliente' end, 'solicitado_por', k.solicitado_por, 'nota', k.nota));
  return k;
end $$;
revoke all on function public._aplicar_cambio_tipo(bigint, text) from public, anon, authenticated;

-- Botón de «Editar datos». Devuelve la petición: 'pendiente' (vendedora) o 'aprobado' (dirección, ya aplicado).
create or replace function public.solicitar_cambio_tipo_cliente(p_cliente bigint, p_a_prospecto boolean, p_motivo text)
returns public.cliente_cambios_tipo language plpgsql security definer set search_path = '' as $$
declare c public.clientes; k public.cliente_cambios_tipo; v_uso text; v_dir boolean := public.es_direccion();
begin
  if p_a_prospecto is null then raise exception 'Indica a dónde pasa.'; end if;
  if coalesce(trim(p_motivo), '') = '' then raise exception 'Escribe el motivo del cambio.'; end if;
  select * into c from public.clientes where id = p_cliente for update;
  if not found or not (v_dir or (public.tiene_rol('vendedor') and c.vendedor_id is not distinct from auth.uid())) then
    raise exception 'Solo su vendedora (o dirección) pide este cambio.';
  end if;
  if c.prospecto = p_a_prospecto then
    raise exception '% ya está en %.', c.nombre, case when p_a_prospecto then 'prospectos' else 'clientes' end;
  end if;
  if exists (select 1 from public.cliente_cambios_tipo where cliente_id = c.id and estado = 'pendiente') then
    raise exception 'Este cambio ya está pedido y espera la confirmación del gerente.';
  end if;
  if p_a_prospecto then
    v_uso := public._operacion_cliente(c.id);
    if v_uso <> '' then raise exception 'No puede pasar a prospectos: % ya tiene %.', c.nombre, v_uso; end if;
  end if;
  insert into public.cliente_cambios_tipo (cliente_id, a_prospecto, motivo, solicitado_por)
    values (c.id, p_a_prospecto, trim(p_motivo), auth.uid()) returning * into k;
  if v_dir then return public._aplicar_cambio_tipo(k.id, null); end if;
  perform public._bitacora('cambio_tipo_cliente', 'clientes', c.id::text, k.motivo,
    jsonb_build_object('paso', 'pedido', 'cliente', c.nombre, 'a', case when p_a_prospecto then 'prospecto' else 'cliente' end));
  return k;
end $$;
revoke all on function public.solicitar_cambio_tipo_cliente(bigint, boolean, text) from public, anon;
grant execute on function public.solicitar_cambio_tipo_cliente(bigint, boolean, text) to authenticated;

-- gerente_comercial (o director): confirma, o no lo acepta y dice por qué.
create or replace function public.resolver_cambio_tipo_cliente(p_cambio bigint, p_confirmar boolean, p_nota text default null)
returns public.cliente_cambios_tipo language plpgsql security definer set search_path = '' as $$
declare k public.cliente_cambios_tipo; v_cli bigint;
begin
  if not public.es_direccion() then raise exception 'Solo gerente_comercial o director confirma este cambio.'; end if;
  if p_confirmar is null then raise exception 'Indica si se confirma o no.'; end if;
  -- Siempre se bloquea primero al cliente (igual que al pedir el cambio o confirmarse un pedido).
  select cliente_id into v_cli from public.cliente_cambios_tipo where id = p_cambio;
  perform 1 from public.clientes where id = v_cli for update;
  select * into k from public.cliente_cambios_tipo where id = p_cambio for update;
  if not found then raise exception 'Petición no encontrada.'; end if;
  if k.estado <> 'pendiente' then raise exception 'Esta petición ya no está pendiente.'; end if;
  if p_confirmar then return public._aplicar_cambio_tipo(k.id, p_nota); end if;
  if coalesce(trim(p_nota), '') = '' then raise exception 'Escribe por qué no se acepta, para que la vendedora lo sepa.'; end if;
  update public.cliente_cambios_tipo set estado = 'rechazado', resuelto_por = auth.uid(), resuelto_en = now(), nota = trim(p_nota)
   where id = k.id returning * into k;
  perform public._bitacora('cambio_tipo_cliente', 'clientes', k.cliente_id::text, k.nota,
    jsonb_build_object('paso', 'rechazado', 'a', case when k.a_prospecto then 'prospecto' else 'cliente' end,
      'motivo_pedido', k.motivo, 'solicitado_por', k.solicitado_por));
  return k;
end $$;
revoke all on function public.resolver_cambio_tipo_cliente(bigint, boolean, text) from public, anon;
grant execute on function public.resolver_cambio_tipo_cliente(bigint, boolean, text) to authenticated;

-- La vendedora se arrepiente antes de que se confirme.
create or replace function public.retirar_cambio_tipo_cliente(p_cambio bigint)
returns void language plpgsql security definer set search_path = '' as $$
declare k public.cliente_cambios_tipo;
begin
  update public.cliente_cambios_tipo set estado = 'retirado', resuelto_por = auth.uid(), resuelto_en = now()
   where id = p_cambio and estado = 'pendiente' and solicitado_por = auth.uid() returning * into k;
  if not found then raise exception 'Esta petición ya no está pendiente.'; end if;
  perform public._bitacora('cambio_tipo_cliente', 'clientes', k.cliente_id::text, k.motivo, jsonb_build_object('paso', 'retirado'));
end $$;
revoke all on function public.retirar_cambio_tipo_cliente(bigint) from public, anon;
grant execute on function public.retirar_cambio_tipo_cliente(bigint) to authenticated;

-- Si el cliente cambió de lista por otro camino (se confirmó su pedido), la petición pendiente se cierra sola.
create or replace function public.trg_cierra_cambio_tipo() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  update public.cliente_cambios_tipo set estado = 'sin_efecto', resuelto_en = now() where cliente_id = new.id and estado = 'pendiente';
  return new;
end $$;
drop trigger if exists clientes_cierra_cambio_tipo on public.clientes;
create trigger clientes_cierra_cambio_tipo after update of prospecto on public.clientes
  for each row when (new.prospecto is distinct from old.prospecto) execute function public.trg_cierra_cambio_tipo();

-- «Ya era cliente» solo sirve en el alta: después, el cambio se pide con el botón y lo confirma el gerente.
create or replace function public.marcar_cliente_existente(p_id bigint)
returns public.clientes language plpgsql security definer set search_path = '' as $$
declare c public.clientes;
begin
  select * into c from public.clientes where id = p_id for update;
  if not found then raise exception 'Cliente no encontrado.'; end if;
  if c.vendedor_id is distinct from auth.uid() and not public.es_direccion() then raise exception 'Solo su vendedora (o dirección) lo marca.'; end if;
  if c.creado_en < now() - interval '10 minutes' or exists (select 1 from public.cliente_cambios_tipo where cliente_id = p_id) then
    raise exception 'Solo al darlo de alta se marca como cliente que ya se tenía. Usa «Pasar a clientes» en Editar datos.';
  end if;
  update public.clientes set prospecto = false where id = p_id returning * into c;
  return c;
end $$;
revoke all on function public.marcar_cliente_existente(bigint) from public, anon;
grant execute on function public.marcar_cliente_existente(bigint) to authenticated;

-- Punto automático en la checklist del gerente; se marca solo al resolver las peticiones.
-- Se agrega sobre la versión instalada (el 34 ya la había ajustado).
do $$
declare v_def text; v_ancla constant text := $q$if p_rol = 'gerente_comercial' then$q$;
begin
  select pg_get_functiondef(p.oid) into strict v_def from pg_proc p
   where p.pronamespace = 'public'::regnamespace and p.proname = '_puntos_auto';
  if position('cliente_cambios_tipo' in v_def) = 0 then
    if (length(v_def) - length(replace(v_def, v_ancla, ''))) / length(v_ancla) <> 1 then
      raise exception 'La función _puntos_auto no es la versión esperada. Avísame antes de seguir.';
    end if;
    execute replace(v_def, v_ancla, v_ancla || $q$
      select count(*) into n from public.cliente_cambios_tipo where estado = 'pendiente';
      if n > 0 then clave := 'cambio_tipo'; texto := format('Confirmar %s cambio(s) entre prospectos y clientes en Flujo de trabajo', n); orden := 1002; return next; end if;$q$);
  end if;
end $$;
