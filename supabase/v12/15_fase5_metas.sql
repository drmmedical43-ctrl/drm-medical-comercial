-- =====================================================================
-- DRM Medical v12 · Script 15 · Fase 5: metas semanales y mensuales por vendedor (regla 2026-12-09)
--   · La meta la pone el gerente_comercial (monto de ventas con IVA, igual que «Ventas» en Rendimiento).
--   · Semana = lunes a domingo; mes = calendario. Una meta por vendedor, tipo y periodo (se puede corregir).
--   · Al vendedor le aparece cómo va y su crecimiento contra el mes pasado (mismos días transcurridos).
-- Correr después del 14. Se puede volver a correr completo sin error.
-- =====================================================================

create table if not exists public.metas_vendedor (
  id            bigint generated always as identity primary key,
  vendedor_id   uuid not null references public.perfiles(id),
  tipo          text not null check (tipo in ('semanal', 'mensual')),
  inicio        date not null,
  monto         numeric(12,2) not null check (monto > 0),
  puesta_por    uuid references public.perfiles(id) default auth.uid(),
  puesta_en     timestamptz not null default now(),
  unique (vendedor_id, tipo, inicio),
  constraint meta_inicio_valido check ((tipo = 'semanal' and extract(isodow from inicio) = 1)
                                    or (tipo = 'mensual' and extract(day from inicio) = 1))
);
alter table public.metas_vendedor enable row level security;

-- Ventas (con IVA) de un vendedor entre dos fechas: facturas, A8 y remisiones no canceladas
create or replace function public._ventas_vendedor(p_vendedor uuid, p_desde date, p_hasta date) returns numeric
language sql stable security definer set search_path = '' as $$
  select coalesce(sum(total), 0) from public.documentos_venta
   where not cancelado and vendedor_id = p_vendedor and fecha between p_desde and p_hasta $$;

-- p_inicio puede ser cualquier día: la base lo lleva al lunes de esa semana o al día 1 de ese mes.
create or replace function public.guardar_meta(p_vendedor uuid, p_tipo text, p_inicio date, p_monto numeric)
returns public.metas_vendedor language plpgsql security definer set search_path = '' as $$
declare v public.metas_vendedor; v_ini date;
begin
  if not public.tiene_rol('gerente_comercial') then raise exception 'Las metas las pone el gerente_comercial.'; end if;
  if p_tipo not in ('semanal', 'mensual') then raise exception 'La meta es semanal o mensual.'; end if;
  if coalesce(p_monto, 0) <= 0 then raise exception 'La meta debe ser mayor a $0.'; end if;
  if not exists (select 1 from public.perfiles where id = p_vendedor and rol = 'vendedor' and activo) then
    raise exception 'La meta es para un vendedor activo.';
  end if;
  v_ini := case p_tipo when 'semanal' then (p_inicio - (extract(isodow from p_inicio)::int - 1))
                       else date_trunc('month', p_inicio)::date end;
  insert into public.metas_vendedor (vendedor_id, tipo, inicio, monto) values (p_vendedor, p_tipo, v_ini, round(p_monto, 2))
  on conflict (vendedor_id, tipo, inicio)
  do update set monto = excluded.monto, puesta_por = auth.uid(), puesta_en = now()
  returning * into v;
  return v;
end $$;

-- Avance al día p_fecha. Vendedor: solo el suyo. Dirección: un vendedor o todos (p_vendedor null).
create or replace function public.avance_metas(p_vendedor uuid default null, p_fecha date default null)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_hoy date := coalesce(p_fecha, public.hoy_mx()); v_lunes date; v_mes date; v_fin_mes date;
        v_mes_ant date; v_dias int; v_corte_ant date; r jsonb;
begin
  if public.tiene_rol('vendedor') then p_vendedor := auth.uid();
  elsif not public.es_direccion() then raise exception 'Metas: para vendedores, director y gerente_comercial.';
  end if;
  v_lunes := v_hoy - (extract(isodow from v_hoy)::int - 1);
  v_mes := date_trunc('month', v_hoy)::date;
  v_fin_mes := (v_mes + interval '1 month - 1 day')::date;
  v_mes_ant := (v_mes - interval '1 month')::date;
  v_dias := v_hoy - v_mes;                                            -- días transcurridos del mes, menos uno
  v_corte_ant := least(v_mes_ant + v_dias, v_mes - 1);                -- mismo día del mes pasado (o su último día)

  select coalesce(jsonb_agg(x order by x ->> 'nombre'), '[]'::jsonb) into r from (
    select jsonb_build_object(
      'vendedor_id', p.id, 'nombre', coalesce(nullif(p.nombre, ''), p.usuario),
      'semana_inicio', v_lunes, 'semana_fin', v_lunes + 6,
      'meta_semanal', (select monto from public.metas_vendedor m where m.vendedor_id = p.id and m.tipo = 'semanal' and m.inicio = v_lunes),
      'vendido_semana', public._ventas_vendedor(p.id, v_lunes, v_hoy),
      'mes_inicio', v_mes, 'mes_fin', v_fin_mes,
      'meta_mensual', (select monto from public.metas_vendedor m where m.vendedor_id = p.id and m.tipo = 'mensual' and m.inicio = v_mes),
      'vendido_mes', public._ventas_vendedor(p.id, v_mes, v_hoy),
      'mes_pasado_al_dia', public._ventas_vendedor(p.id, v_mes_ant, v_corte_ant),
      'mes_pasado_total', public._ventas_vendedor(p.id, v_mes_ant, v_mes - 1),
      'crecimiento_pct', case when public._ventas_vendedor(p.id, v_mes_ant, v_corte_ant) > 0
        then round(100 * (public._ventas_vendedor(p.id, v_mes, v_hoy) / public._ventas_vendedor(p.id, v_mes_ant, v_corte_ant) - 1), 1) end,
      -- Gráfica: acumulado día por día de este mes (hasta hoy) contra el mes pasado
      'serie', (select jsonb_agg(jsonb_build_object(
                  'dia', g.d,
                  'actual', case when v_mes + g.d - 1 <= v_hoy then public._ventas_vendedor(p.id, v_mes, v_mes + g.d - 1) end,
                  'mes_pasado', case when v_mes_ant + g.d - 1 < v_mes then public._ventas_vendedor(p.id, v_mes_ant, v_mes_ant + g.d - 1) end) order by g.d)
                  from generate_series(1, extract(day from v_fin_mes)::int) g(d))
    ) as x
    from public.perfiles p
   where p.rol = 'vendedor' and p.activo and (p_vendedor is null or p.id = p_vendedor)) t;
  return jsonb_build_object('fecha', v_hoy, 'vendedores', r);
end $$;

grant select on public.metas_vendedor to authenticated;
drop policy if exists metas_sel on public.metas_vendedor;
create policy metas_sel on public.metas_vendedor for select to authenticated
  using (vendedor_id = auth.uid() or public.es_direccion());
revoke all on function public._ventas_vendedor(uuid, date, date) from public, anon, authenticated;
revoke all on function public.guardar_meta(uuid, text, date, numeric), public.avance_metas(uuid, date) from public, anon;
grant execute on function public.guardar_meta(uuid, text, date, numeric), public.avance_metas(uuid, date) to authenticated;
