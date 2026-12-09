-- =====================================================================
-- DRM Medical v12 · Script 24 · Importar existencias desde Excel y precio de los artículos sin precio
--   Pedido del usuario (2026-12-09):
--   · Almacén (o dirección) sube un Excel con código y existencia; la base actualiza el stock de cada código,
--     deja movimiento «importacion» y devuelve los códigos que no existen y los productos activos que quedaron en 0
--     para que almacén los corrobore (ajusta a mano o da de baja).
--   · Los artículos que llegan sin precio (621 y 1000) se quedan en blanco/inactivos y almacén les pone el precio:
--     solo se puede poner precio a un artículo que está en $0 (los cambios de precio siguen siendo de dirección).
--   · «Dar de baja» un producto = inactivo (no se borra para no perder cotizaciones, ventas y movimientos).
-- Correr después del 23. Se puede volver a correr sin error.
-- =====================================================================
create or replace function public.importar_stock(p_filas jsonb, p_motivo text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare f jsonb; v_cod integer; v_stock integer; v_ant public.productos;
        n_act int := 0; n_igual int := 0; v_no jsonb := '[]'::jsonb;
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
    v_stock := (f ->> 'stock')::integer;
    select * into v_ant from public.productos where codigo = v_cod for update;
    if not found then v_no := v_no || to_jsonb(v_cod); continue; end if;
    if v_ant.stock = v_stock then n_igual := n_igual + 1; continue; end if;
    update public.productos set stock = v_stock where codigo = v_cod;
    insert into public.movimientos_stock (producto_codigo, tipo, cantidad, stock_resultante, motivo)
    values (v_cod, 'importacion', v_stock - v_ant.stock, v_stock, p_motivo);
    n_act := n_act + 1;
  end loop;
  return jsonb_build_object('actualizados', n_act, 'sin_cambio', n_igual, 'no_encontrados', v_no,
    'en_cero', coalesce((select jsonb_agg(jsonb_build_object('codigo', codigo, 'nombre', nombre) order by codigo)
                           from public.productos where activo and stock = 0), '[]'::jsonb));
end $$;

create or replace function public.poner_precio_inicial(p_codigo integer, p_precio numeric, p_motivo text)
returns public.productos language plpgsql security definer set search_path = '' as $$
declare v public.productos;
begin
  if not public.tiene_rol('almacen', 'director', 'gerente_comercial') then raise exception 'Solo almacén o dirección ponen el precio.'; end if;
  if p_precio is null or p_precio <= 0 then raise exception 'El precio debe ser mayor a $0.'; end if;
  select * into v from public.productos where codigo = p_codigo for update;
  if not found then raise exception 'Producto % no existe.', p_codigo; end if;
  if v.precio_lista > 0 then raise exception 'El % ya tiene precio ($%): los cambios de precio los hace dirección.', p_codigo, v.precio_lista; end if;
  perform set_config('drm.motivo', coalesce(nullif(trim(p_motivo), ''), 'Precio inicial puesto por almacén'), true);
  update public.productos set precio_lista = round(p_precio, 2), activo = true where codigo = p_codigo returning * into v;
  perform set_config('drm.motivo', '', true);
  return v;
end $$;

create or replace function public.baja_producto(p_codigo integer, p_motivo text)
returns public.productos language plpgsql security definer set search_path = '' as $$
declare v public.productos;
begin
  if not public.tiene_rol('almacen', 'director', 'gerente_comercial') then raise exception 'Solo almacén o dirección dan de baja productos.'; end if;
  if coalesce(trim(p_motivo), '') = '' then raise exception 'El motivo es obligatorio.'; end if;
  update public.productos set activo = false where codigo = p_codigo returning * into v;
  if not found then raise exception 'Producto % no existe.', p_codigo; end if;
  insert into public.movimientos_stock (producto_codigo, tipo, cantidad, stock_resultante, motivo)
  values (p_codigo, 'ajuste', 0, v.stock, 'Baja del producto: ' || trim(p_motivo));
  return v;
end $$;

revoke all on function public.importar_stock(jsonb, text), public.poner_precio_inicial(integer, numeric, text), public.baja_producto(integer, text) from public, anon;
grant execute on function public.importar_stock(jsonb, text), public.poner_precio_inicial(integer, numeric, text), public.baja_producto(integer, text) to authenticated;
