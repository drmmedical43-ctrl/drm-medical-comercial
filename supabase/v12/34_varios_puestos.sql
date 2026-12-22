-- =====================================================================
-- DRM Medical v12 · Script 34 · Varios puestos por usuario
-- Pegar en Supabase > SQL Editor > New query > Run. Correr después del 33.
-- Se puede correr más de una vez sin problema.
--
--   · Un usuario tiene un puesto principal (perfiles.rol) y puede cubrir más (roles_extra).
--   · perfiles.puestos = todos juntos. tiene_rol() y es_direccion() revisan todos, así que
--     permisos, pantallas y checklist suman lo de cada puesto.
--   · mi_rol() sigue siendo el puesto principal (el que se guarda en bitácora).
--     Para permisos usar siempre tiene_rol(...), nunca mi_rol() = '...'.
--   · Si uno de los puestos es de dirección, ese queda como principal.
-- =====================================================================

alter table public.perfiles
  add column if not exists roles_extra public.rol_usuario[] not null default '{}';
alter table public.perfiles
  add column if not exists puestos public.rol_usuario[]
    generated always as (case when rol is null then '{}'::public.rol_usuario[] else array_prepend(rol, roles_extra) end) stored;

alter table public.perfiles drop constraint if exists perfil_extra_con_rol;
alter table public.perfiles add constraint perfil_extra_con_rol
  check (cardinality(roles_extra) = 0 or (rol is not null and not rol = any(roles_extra)));

-- ---------------------------------------------------------------------
-- 1) Permisos: cuenta cualquiera de los puestos del usuario activo
-- ---------------------------------------------------------------------
create or replace function public.tiene_rol(variadic roles public.rol_usuario[]) returns boolean
language sql stable security definer set search_path = '' as
$$ select exists (select 1 from public.perfiles p where p.id = auth.uid() and p.activo and p.puestos && roles) $$;

-- ---------------------------------------------------------------------
-- 2) Alta / cambio de usuarios con varios puestos
--    p_roles_extra null = conserva los puestos adicionales que ya tenía.
-- ---------------------------------------------------------------------
drop function if exists public.admin_guardar_usuario(uuid, text, public.rol_usuario, boolean, text);
create or replace function public.admin_guardar_usuario(
  p_id uuid, p_nombre text, p_rol public.rol_usuario, p_activo boolean, p_motivo text,
  p_roles_extra public.rol_usuario[] default null)
returns public.perfiles language plpgsql security definer set search_path = '' as $$
declare
  v_ant public.perfiles;
  v_new public.perfiles;
  v_accion text;
  v_rol public.rol_usuario := p_rol;
  v_todos public.rol_usuario[];
  v_extra public.rol_usuario[];
  v_dir constant public.rol_usuario[] := array['director', 'gerente_comercial'];
begin
  if not public.es_direccion() then
    raise exception 'Solo director o gerente_comercial administran usuarios.';
  end if;
  if coalesce(trim(p_motivo), '') = '' then
    raise exception 'El motivo es obligatorio.';
  end if;
  select * into v_ant from public.perfiles where id = p_id for update;
  if not found then raise exception 'Usuario no encontrado.'; end if;

  v_todos := array_remove(array_prepend(p_rol, coalesce(p_roles_extra, v_ant.roles_extra)), null);
  if p_rol is null and cardinality(v_todos) > 0 then raise exception 'Elige el puesto principal.'; end if;
  -- Un puesto de dirección siempre queda como principal
  if 'director' = any(v_todos) then v_rol := 'director';
  elsif 'gerente_comercial' = any(v_todos) then v_rol := 'gerente_comercial'; end if;
  select coalesce(array_agg(r order by i), '{}') into v_extra
    from (select r, min(i) as i from unnest(v_todos) with ordinality u(r, i) where r <> v_rol group by r) t;

  if (v_todos && v_dir or v_ant.puestos && v_dir) and not public.tiene_rol('director') then
    raise exception 'Solo un director puede asignar o modificar a director o gerente_comercial.';
  end if;
  if p_id = auth.uid() and (not p_activo or v_rol is distinct from v_ant.rol
       or not (v_extra @> v_ant.roles_extra and v_ant.roles_extra @> v_extra)) then
    raise exception 'No puedes cambiar tus propios puestos ni darte de baja.';
  end if;

  update public.perfiles
     set nombre = coalesce(nullif(trim(p_nombre), ''), nombre), rol = v_rol, roles_extra = v_extra, activo = p_activo
   where id = p_id returning * into v_new;

  v_accion := case
    when p_activo and not v_ant.activo then 'alta_usuario'
    when not p_activo and v_ant.activo then 'baja_usuario'
    else 'cambio_usuario' end;
  perform public._bitacora(v_accion, 'perfiles', p_id::text, p_motivo,
    jsonb_build_object('antes', to_jsonb(v_ant), 'despues', to_jsonb(v_new)));
  return v_new;
end $$;
revoke all on function public.admin_guardar_usuario(uuid, text, public.rol_usuario, boolean, text, public.rol_usuario[]) from public, anon;
grant execute on function public.admin_guardar_usuario(uuid, text, public.rol_usuario, boolean, text, public.rol_usuario[]) to authenticated;

-- ---------------------------------------------------------------------
-- 3) Funciones que comparaban con UN solo puesto. Se cambia únicamente esa condición sobre la
--    versión instalada; si alguna no coincide con lo esperado, el script se detiene sin cambiar nada.
-- ---------------------------------------------------------------------
do $$
declare x record; v_def text;
begin
  for x in select * from (values
    ('_puede_ver_cotizacion',     $q$p.rol in ('director', 'gerente_comercial')$q$, $q$p.puestos && array['director', 'gerente_comercial']::public.rol_usuario[]$q$),
    ('cliente_visible_operacion', $q$public.mi_rol() = 'almacen'$q$, $q$public.tiene_rol('almacen')$q$),
    ('registrar_documento',       $q$public.mi_rol() = 'vendedor'$q$, $q$public.tiene_rol('vendedor')$q$),
    -- Dirección y Cobranza (importar cartera) registran clientes de otra vendedora aunque también vendan
    ('trg_clientes_normaliza',    $q$if public.mi_rol() = 'vendedor' or$q$, $q$if (public.tiene_rol('vendedor') and not public.tiene_rol('director', 'gerente_comercial', 'cobranza')) or$q$),
    ('eliminar_cliente',          $q$public.mi_rol() is distinct from 'director'$q$, $q$not public.tiene_rol('director')$q$),
    ('eliminar_cotizacion',       $q$public.mi_rol() is distinct from 'director'$q$, $q$not public.tiene_rol('director')$q$),
    ('eliminar_solicitud',        $q$public.mi_rol() is distinct from 'director'$q$, $q$not public.tiene_rol('director')$q$),
    -- Vendedores: también quien cubre ventas como puesto adicional
    ('_puntos_auto',              $q$p.rol = 'vendedor'$q$, $q$'vendedor' = any(p.puestos)$q$),
    ('vendedores_activos',        $q$p.rol = 'vendedor'$q$, $q$'vendedor' = any(p.puestos)$q$),
    ('rendimiento',               $q$p.rol = 'vendedor'$q$, $q$'vendedor' = any(p.puestos)$q$),
    ('avance_metas',              $q$p.rol = 'vendedor'$q$, $q$'vendedor' = any(p.puestos)$q$),
    ('guardar_meta',              $q$and rol = 'vendedor'$q$, $q$and 'vendedor' = any(puestos)$q$),
    ('reasignar_clientes',        $q$and rol = 'vendedor'$q$, $q$and 'vendedor' = any(puestos)$q$),
    -- Dirección que también vende sigue viendo a todo el equipo
    ('rendimiento',               $q$if public.tiene_rol('vendedor') then$q$, $q$if public.tiene_rol('vendedor') and not public.es_direccion() then$q$),
    ('avance_metas',              $q$if public.tiene_rol('vendedor') then$q$, $q$if public.tiene_rol('vendedor') and not public.es_direccion() then$q$)
  ) as t(funcion, antes, despues) loop
    select pg_get_functiondef(p.oid) into strict v_def from pg_proc p
     where p.pronamespace = 'public'::regnamespace and p.proname = x.funcion;
    if position(x.antes in v_def) > 0 then
      execute replace(v_def, x.antes, x.despues);
    elsif position(x.despues in v_def) = 0 then
      raise exception 'La función % no es la versión esperada. Avísame antes de seguir.', x.funcion;
    end if;
  end loop;
end $$;

-- ---------------------------------------------------------------------
-- 4) Políticas que comparaban con un solo puesto
-- ---------------------------------------------------------------------
alter policy clientes_upd on public.clientes
  using ((public.tiene_rol('vendedor') and vendedor_id = auth.uid()) or public.es_direccion())
  with check ((public.tiene_rol('vendedor') and vendedor_id = auth.uid()) or public.es_direccion());

alter policy docs_ins on public.cliente_documentos
  with check (public.tiene_rol('director', 'gerente_comercial', 'cobranza')
    or (public.tiene_rol('vendedor') and exists (select 1 from public.clientes c
          where c.id = cliente_documentos.cliente_id and c.vendedor_id = auth.uid())));

alter policy avisos_sel on public.avisos using (public.tiene_rol(para_rol));
alter policy avisos_upd on public.avisos using (public.tiene_rol(para_rol)) with check (public.tiene_rol(para_rol));

alter policy expediente_ins on storage.objects
  with check (bucket_id = 'expediente' and (public.tiene_rol('director', 'gerente_comercial', 'cobranza')
    or (public.tiene_rol('vendedor') and exists (select 1 from public.clientes c
          where c.id::text = (storage.foldername(objects.name))[1] and c.vendedor_id = auth.uid()))));

alter policy expediente_del on storage.objects
  using (bucket_id = 'expediente' and public.tiene_rol('director')
    and not exists (select 1 from public.clientes c where c.id::text = (storage.foldername(objects.name))[1]));

-- ---------------------------------------------------------------------
-- 5) Checklist: una sola por persona, con los puntos de todos sus puestos
--    (si dos puestos generan el mismo punto, sale una vez)
-- ---------------------------------------------------------------------
create or replace function public._generar_checklist_usuario(p_fecha date, p_usuario uuid)
returns bigint language plpgsql security definer set search_path = '' as $$
declare v_rol public.rol_usuario; v_puestos public.rol_usuario[]; v_id bigint;
begin
  select rol, puestos into v_rol, v_puestos from public.perfiles where id = p_usuario and activo and rol is not null;
  if v_rol is null then return null; end if;
  insert into public.checklist_dia (fecha, rol, usuario_id) values (p_fecha, v_rol, p_usuario)
    on conflict (fecha, usuario_id) where usuario_id is not null do nothing returning id into v_id;
  if v_id is null then select id into v_id from public.checklist_dia where fecha = p_fecha and usuario_id = p_usuario; end if;
  -- Puntos de sus puestos y personales (los nuevos de hoy se agregan sin perder las marcas)
  insert into public.checklist_marcas (checklist_id, punto_id, texto, orden, origen)
    select v_id, p.id, p.texto, p.orden, case when p.usuario_id is null then 'puesto' else 'personal' end
      from public.checklist_puntos p
     where p.activo and ((p.usuario_id is null and p.rol = any(v_puestos)) or p.usuario_id = p_usuario)
       and not exists (select 1 from public.checklist_marcas m where m.checklist_id = v_id and m.punto_id = p.id);
  -- Automáticos (solo si es la de hoy o futura; no se reescriben los de días pasados)
  -- Cadena viva: cuando el puesto anterior termina, el punto aparece; cuando se resuelve, la app lo marca
  -- hecho sola; si cambia el número, se actualiza el texto; si vuelve a haber pendiente, se reabre.
  if p_fecha >= public.hoy_mx() then
    perform set_config('drm.checklist_auto', 'si', true);
    create temp table if not exists _auto (clave text primary key, texto text, orden int) on commit drop;
    delete from _auto;
    insert into _auto select a.clave, a.texto, a.orden
      from unnest(v_puestos) with ordinality u(puesto, i), lateral public._puntos_auto(p_usuario, u.puesto, p_fecha) a
     order by u.i on conflict do nothing;
    insert into public.checklist_marcas (checklist_id, texto, orden, origen, clave)
      select v_id, a.texto, a.orden, 'auto', a.clave from _auto a
      on conflict (checklist_id, clave) where clave is not null do nothing;
    -- (si la persona lo marcó, se respeta; si lo había cerrado la app y el pendiente volvió, se reabre)
    update public.checklist_marcas m set texto = a.texto,
           hecho = case when m.hecho and m.marcado_por is null then null else m.hecho end
      from _auto a where m.checklist_id = v_id and m.origen = 'auto' and m.clave = a.clave
       and (m.texto is distinct from a.texto or (m.hecho and m.marcado_por is null));
    update public.checklist_marcas m set hecho = true
     where m.checklist_id = v_id and m.origen = 'auto' and m.hecho is not true
       and not exists (select 1 from _auto a where a.clave = m.clave);
    perform set_config('drm.checklist_auto', '', true);
  end if;
  return v_id;
end $$;
revoke all on function public._generar_checklist_usuario(date, uuid) from public, anon, authenticated;
