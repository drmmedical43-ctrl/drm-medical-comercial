-- =====================================================================
-- 32 · Stock mínimo al importar existencias y aviso de pedidos que no alcanzan
-- Correr después del 31. Se puede correr dos veces.
--   · importar_stock acepta una columna opcional de MÍNIMO por código: si viene, se pone ese
--     stock mínimo; si viene vacía, el producto conserva el que tenía. (La regla propuesta para
--     calcularlo está en public.minimo_sugerido y la usa la plantilla; almacén puede cambiarlo.)
--   · pedidos_sin_stock(): pedidos cuyo producto no alcanza.
--       - pendiente (aún no apartado): lo pedido es mayor que lo disponible (existencia − apartado).
--       - autorizada (ya apartado): el producto tiene más apartado que existencia (no alcanza a surtirse todo).
--     La vendedora ve solo los suyos; cobranza, almacén y dirección ven todos.
-- =====================================================================

-- Regla propuesta 2026-12-15: de 1 a 20 piezas → 35 % hacia arriba; más de 20 → 25 % hacia arriba, mínimo 7.
create or replace function public.minimo_sugerido(p_existencia integer) returns integer
language sql immutable set search_path = '' as $$
  select case when coalesce(p_existencia, 0) <= 0 then 0
              when p_existencia <= 20 then ceil(p_existencia * 0.35)::integer
              else greatest(7, ceil(p_existencia * 0.25)::integer) end;
$$;
grant execute on function public.minimo_sugerido(integer) to authenticated;

create or replace function public.importar_stock(p_filas jsonb, p_motivo text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare f jsonb; v_cod integer; v_stock integer; v_min integer; v_ant public.productos;
        n_act int := 0; n_igual int := 0; n_min int := 0; v_no jsonb := '[]'::jsonb;
begin
  if not public.tiene_rol('almacen', 'director', 'gerente_comercial') then
    raise exception 'Solo almacén o dirección importan existencias.';
  end if;
  if coalesce(trim(p_motivo), '') = '' then raise exception 'El motivo es obligatorio.'; end if;
  if jsonb_typeof(p_filas) <> 'array' or jsonb_array_length(p_filas) = 0 then raise exception 'El archivo no trae renglones.'; end if;
  for f in select * from jsonb_array_elements(p_filas) loop
    v_cod := (f ->> 'codigo')::integer;
    if (f ->> 'stock') is null or (f ->> 'stock')::numeric <> trunc((f ->> 'stock')::numeric) or (f ->> 'stock')::numeric < 0 then
      raise exception 'Existencia inválida en el código % («%»): debe ser un entero de 0 o más.', v_cod, f ->> 'stock';
    end if;
    if nullif(f ->> 'minimo', '') is not null and ((f ->> 'minimo')::numeric <> trunc((f ->> 'minimo')::numeric) or (f ->> 'minimo')::numeric < 0) then
      raise exception 'Mínimo inválido en el código % («%»): debe ser un entero de 0 o más.', v_cod, f ->> 'minimo';
    end if;
    v_stock := (f ->> 'stock')::integer;
    v_min := nullif(f ->> 'minimo', '')::integer;
    select * into v_ant from public.productos where codigo = v_cod for update;
    if not found then v_no := v_no || to_jsonb(v_cod); continue; end if;
    if v_min is not null and v_min <> v_ant.stock_minimo then
      update public.productos set stock_minimo = v_min where codigo = v_cod;
      n_min := n_min + 1;
    end if;
    if v_ant.stock = v_stock then n_igual := n_igual + 1; continue; end if;
    update public.productos set stock = v_stock where codigo = v_cod;
    insert into public.movimientos_stock (producto_codigo, tipo, cantidad, stock_resultante, motivo)
    values (v_cod, 'importacion', v_stock - v_ant.stock, v_stock, p_motivo);
    n_act := n_act + 1;
  end loop;
  return jsonb_build_object('actualizados', n_act, 'sin_cambio', n_igual, 'minimos', n_min, 'no_encontrados', v_no,
    'en_cero', coalesce((select jsonb_agg(jsonb_build_object('codigo', codigo, 'nombre', nombre) order by codigo)
                           from public.productos where activo and stock = 0), '[]'::jsonb));
end $$;
revoke all on function public.importar_stock(jsonb, text) from public, anon;
grant execute on function public.importar_stock(jsonb, text) to authenticated;

-- Pedidos que no alcanzan por falta de stock o porque lo que hay ya está apartado.
create or replace function public.pedidos_sin_stock()
returns table (solicitud_id bigint, folio text, estado text, vendedor_id uuid, cliente_id bigint,
               codigo integer, nombre text, pedido integer, stock integer, apartado integer, disponible integer)
language sql stable security definer set search_path = '' as $$
  select s.id, s.folio, s.estado, s.vendedor_id, s.cliente_id, p.codigo, p.nombre,
         sum(si.cantidad)::integer, d.stock, d.apartado, d.disponible
    from public.solicitudes s
    join public.solicitud_items si on si.solicitud_id = s.id
    join public.productos p on p.codigo = si.producto_codigo
    join public.stock_disponible() d on d.codigo = p.codigo
   where s.estado in ('pendiente', 'autorizada')
     and (s.vendedor_id = auth.uid() or public.tiene_rol('cobranza', 'almacen', 'director', 'gerente_comercial'))
   group by s.id, s.folio, s.estado, s.vendedor_id, s.cliente_id, p.codigo, p.nombre, d.stock, d.apartado, d.disponible
  having (s.estado = 'pendiente' and sum(si.cantidad) > d.disponible)
      or (s.estado = 'autorizada' and d.disponible < 0)
   order by s.id, p.codigo;
$$;
revoke all on function public.pedidos_sin_stock() from public, anon;
grant execute on function public.pedidos_sin_stock() to authenticated;
