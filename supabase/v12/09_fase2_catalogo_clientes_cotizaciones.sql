-- =====================================================================
-- DRM Medical v12 · Script 09 · Fase 2: catálogo (importación del Excel), clientes,
-- expediente de papelería y cotizaciones. Correr después de los scripts 01–08.
-- =====================================================================

-- ---------------------------------------------------------------------
-- CATÁLOGO
-- ---------------------------------------------------------------------

-- Importación del Excel (hojas «Datos (no mover)» y «ARTICULOS»). La app arma la vista
-- previa; aquí se aplica todo o nada. No toca existencias (el Excel no trae stock).
-- p_filas: [{codigo, nombre, precio_lista, venta_usd_ref, descuento_pct, costo}]
-- Un renglón con precio $0 entra INACTIVO (no se puede vender) y se reporta.
create or replace function public.importar_productos(p_filas jsonb, p_motivo text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  f jsonb; v_cod integer; v_nom text; v_precio numeric; v_costo numeric;
  v_ant public.productos;
  n_nuevos int := 0; n_act int := 0; n_igual int := 0;
  v_sin_precio jsonb := '[]'::jsonb;
begin
  if not public.es_direccion() then
    raise exception 'Solo director o gerente_comercial importan el catálogo.';
  end if;
  if coalesce(trim(p_motivo), '') = '' then raise exception 'El motivo es obligatorio.'; end if;
  if jsonb_typeof(p_filas) <> 'array' or jsonb_array_length(p_filas) = 0 then
    raise exception 'El archivo no trae renglones.';
  end if;
  perform set_config('drm.motivo', p_motivo, true);

  for f in select * from jsonb_array_elements(p_filas) loop
    v_cod := (f ->> 'codigo')::integer;
    v_nom := regexp_replace(trim(coalesce(f ->> 'nombre', '')), '\s+', ' ', 'g');
    v_precio := round((f ->> 'precio_lista')::numeric, 2);
    v_costo := round((f ->> 'costo')::numeric, 2);
    if v_cod is null or v_nom = '' or v_precio is null or v_precio < 0 then
      raise exception 'Renglón inválido (código %, «%»): código, nombre y precio son obligatorios.', v_cod, v_nom;
    end if;

    select * into v_ant from public.productos where codigo = v_cod;
    if not found then
      insert into public.productos (codigo, nombre, precio_lista, venta_usd_ref, descuento_distribuidores_pct, activo)
      values (v_cod, v_nom, v_precio, round((f ->> 'venta_usd_ref')::numeric, 2),
              (f ->> 'descuento_pct')::numeric, v_precio > 0);
      n_nuevos := n_nuevos + 1;
    elsif (v_ant.nombre, v_ant.precio_lista, v_ant.venta_usd_ref, v_ant.descuento_distribuidores_pct)
          is distinct from (v_nom, v_precio, round((f ->> 'venta_usd_ref')::numeric, 2), (f ->> 'descuento_pct')::numeric)
          or (v_costo is not null and v_costo is distinct from
              (select costo_unitario from public.producto_costos where codigo = v_cod)) then
      update public.productos
         set nombre = v_nom, precio_lista = v_precio, venta_usd_ref = round((f ->> 'venta_usd_ref')::numeric, 2),
             descuento_distribuidores_pct = (f ->> 'descuento_pct')::numeric,
             activo = case when v_precio = 0 then false else activo end
       where codigo = v_cod;
      n_act := n_act + 1;
    else
      n_igual := n_igual + 1;
    end if;

    if v_costo is not null then
      insert into public.producto_costos (codigo, costo_unitario) values (v_cod, v_costo)
      on conflict (codigo) do update set costo_unitario = excluded.costo_unitario, actualizado_en = now()
        where public.producto_costos.costo_unitario is distinct from excluded.costo_unitario;
    end if;
    if v_precio = 0 then
      v_sin_precio := v_sin_precio || jsonb_build_object('codigo', v_cod, 'nombre', v_nom);
    end if;
  end loop;
  perform set_config('drm.motivo', '', true);

  return jsonb_build_object(
    'nuevos', n_nuevos, 'actualizados', n_act, 'sin_cambio', n_igual,
    'sin_precio_inactivos', v_sin_precio,
    'alertas_stock', coalesce((select jsonb_agg(jsonb_build_object('codigo', codigo, 'nombre', nombre,
                                 'stock', stock, 'stock_minimo', stock_minimo) order by codigo)
                                 from public.productos where activo and stock_minimo > 0 and stock <= stock_minimo), '[]'::jsonb));
end $$;

-- Alta / edición manual de un insumo (precio con motivo → bitácora; costo en tabla aparte)
create or replace function public.guardar_producto(
  p_codigo integer, p_nombre text, p_precio numeric, p_descuento_pct numeric,
  p_costo numeric, p_activo boolean, p_motivo text)
returns public.productos language plpgsql security definer set search_path = '' as $$
declare v public.productos;
begin
  if not public.es_direccion() then raise exception 'Solo director o gerente_comercial editan el catálogo.'; end if;
  if coalesce(trim(p_nombre), '') = '' or p_precio is null or p_precio < 0 then
    raise exception 'Nombre y precio de lista son obligatorios.';
  end if;
  if p_activo and p_precio = 0 then raise exception 'Un insumo activo necesita precio de lista mayor a $0.'; end if;
  perform set_config('drm.motivo', coalesce(nullif(trim(p_motivo), ''), ''), true);
  insert into public.productos (codigo, nombre, precio_lista, descuento_distribuidores_pct, activo)
  values (p_codigo, trim(p_nombre), round(p_precio, 2), p_descuento_pct, p_activo)
  on conflict (codigo) do update
    set nombre = excluded.nombre, precio_lista = excluded.precio_lista,
        descuento_distribuidores_pct = excluded.descuento_distribuidores_pct, activo = excluded.activo
  returning * into v;
  if p_costo is not null then
    insert into public.producto_costos (codigo, costo_unitario) values (p_codigo, round(p_costo, 2))
    on conflict (codigo) do update set costo_unitario = excluded.costo_unitario, actualizado_en = now();
  end if;
  perform set_config('drm.motivo', '', true);
  return v;
end $$;

-- Ajuste de existencias y mínimo (almacén o dirección), con movimiento de stock
create or replace function public.ajustar_stock(p_codigo integer, p_stock integer, p_stock_minimo integer, p_motivo text)
returns public.productos language plpgsql security definer set search_path = '' as $$
declare v_ant public.productos; v public.productos;
begin
  if not public.tiene_rol('almacen', 'director', 'gerente_comercial') then
    raise exception 'Solo almacén o dirección ajustan existencias.';
  end if;
  if coalesce(trim(p_motivo), '') = '' then raise exception 'El motivo es obligatorio.'; end if;
  if p_stock < 0 or p_stock_minimo < 0 then raise exception 'Existencias y mínimo no pueden ser negativos.'; end if;
  select * into v_ant from public.productos where codigo = p_codigo for update;
  if not found then raise exception 'Producto % no existe.', p_codigo; end if;
  update public.productos set stock = p_stock, stock_minimo = p_stock_minimo where codigo = p_codigo returning * into v;
  if p_stock <> v_ant.stock then
    insert into public.movimientos_stock (producto_codigo, tipo, cantidad, stock_resultante, motivo)
    values (p_codigo, 'ajuste', p_stock - v_ant.stock, p_stock, p_motivo);
  end if;
  return v;
end $$;

-- ---------------------------------------------------------------------
-- CLIENTES
-- ---------------------------------------------------------------------

-- ¿Ya existe un cliente con este RFC? Evita duplicados sin exponer datos de clientes ajenos.
create or replace function public.buscar_cliente_rfc(p_rfc text)
returns table (id bigint, nombre text, es_mio boolean, vendedor text)
language sql stable security definer set search_path = '' as $$
  select c.id, c.nombre,
         (c.vendedor_id = auth.uid() or public.tiene_rol('director', 'gerente_comercial', 'cobranza')),
         p.nombre
    from public.clientes c left join public.perfiles p on p.id = c.vendedor_id
   where public.mi_rol() is not null and c.rfc = upper(trim(p_rfc)) $$;

-- Registrar un documento del expediente DESPUÉS de subir el archivo al bucket privado.
-- Verifica que el archivo exista y sea de ese cliente. Devuelve solo el id (el vendedor no lo consulta).
create or replace function public.registrar_documento(p_cliente bigint, p_tipo public.tipo_documento, p_path text)
returns bigint language plpgsql security definer set search_path = '' as $$
declare v_id bigint; v_tp text;
begin
  select c.tipo_persona into v_tp from public.clientes c
   where c.id = p_cliente
     and (public.tiene_rol('director', 'gerente_comercial', 'cobranza')
          or (public.mi_rol() = 'vendedor' and c.vendedor_id = auth.uid()));
  if not found then raise exception 'Sin acceso a este cliente.'; end if;
  if p_tipo = 'acta_constitutiva' and v_tp is distinct from 'PM' then
    raise exception 'El acta constitutiva solo aplica a persona moral (PM).';
  end if;
  if not exists (select 1 from storage.objects o where o.bucket_id = 'expediente' and o.name = p_path) then
    raise exception 'El archivo no se subió al expediente.';
  end if;
  insert into public.cliente_documentos (cliente_id, tipo, storage_path) values (p_cliente, p_tipo, p_path)
  returning id into v_id;
  return v_id;
end $$;

-- ---------------------------------------------------------------------
-- COTIZACIONES: se guardan completas en una sola operación.
-- p_items: [{codigo, cantidad, precio_aplicado}] · el precio de lista lo pone la base.
-- El estado es obligatorio (en_espera / confirmada / cancelada). Confirmada o cancelada ya no se edita.
-- ---------------------------------------------------------------------
create or replace function public.guardar_cotizacion(
  p_id bigint, p_cliente_id bigint, p_con_iva boolean, p_items jsonb, p_estado text)
returns public.cotizaciones language plpgsql security definer set search_path = '' as $$
declare c public.cotizaciones; it jsonb;
begin
  if not public.tiene_rol('vendedor', 'director', 'gerente_comercial') then
    raise exception 'Tu puesto no hace cotizaciones.';
  end if;
  if p_estado is null or p_estado not in ('en_espera', 'confirmada', 'cancelada') then
    raise exception 'Elige el estado de la cotización: en espera, confirmada o cancelada.';
  end if;
  if jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) = 0 then
    raise exception 'Agrega al menos un insumo.';
  end if;
  if not exists (select 1 from public.clientes cl where cl.id = p_cliente_id
                  and (cl.vendedor_id = auth.uid() or public.es_direccion())) then
    raise exception 'Sin acceso a este cliente.';
  end if;

  if p_id is null then
    insert into public.cotizaciones (cliente_id, vendedor_id, con_iva) values (p_cliente_id, auth.uid(), p_con_iva)
    returning * into c;
  else
    select * into c from public.cotizaciones where id = p_id for update;
    if not found then raise exception 'Cotización no encontrada.'; end if;
    if c.vendedor_id <> auth.uid() then raise exception 'Solo quien hizo la cotización puede modificarla.'; end if;
    if c.estado <> 'en_espera' then raise exception 'La cotización ya está % y no se modifica.', c.estado; end if;
    if c.cliente_id <> p_cliente_id then raise exception 'El cliente de una cotización no se cambia.'; end if;
    update public.cotizaciones set con_iva = p_con_iva where id = p_id;
    delete from public.cotizacion_items where cotizacion_id = p_id;
  end if;

  for it in select * from jsonb_array_elements(p_items) loop
    if exists (select 1 from public.cotizacion_items x
                where x.cotizacion_id = c.id and x.producto_codigo = (it ->> 'codigo')::integer) then
      raise exception 'El código % está repetido: suma la cantidad en un solo renglón.', it ->> 'codigo';
    end if;
    insert into public.cotizacion_items (cotizacion_id, producto_codigo, cantidad, precio_aplicado)
    values (c.id, (it ->> 'codigo')::integer, (it ->> 'cantidad')::integer, round((it ->> 'precio_aplicado')::numeric, 2));
  end loop;

  if p_estado <> 'en_espera' then
    update public.cotizaciones set estado = p_estado where id = c.id;
  end if;
  select * into c from public.cotizaciones where id = c.id;
  return c;
end $$;

-- ---------------------------------------------------------------------
-- Permisos de las funciones nuevas
-- ---------------------------------------------------------------------
revoke all on function public.importar_productos(jsonb, text), public.guardar_producto(integer, text, numeric, numeric, numeric, boolean, text),
  public.ajustar_stock(integer, integer, integer, text), public.buscar_cliente_rfc(text),
  public.registrar_documento(bigint, public.tipo_documento, text),
  public.guardar_cotizacion(bigint, bigint, boolean, jsonb, text) from public, anon;
grant execute on function public.importar_productos(jsonb, text), public.guardar_producto(integer, text, numeric, numeric, numeric, boolean, text),
  public.ajustar_stock(integer, integer, integer, text), public.buscar_cliente_rfc(text),
  public.registrar_documento(bigint, public.tipo_documento, text),
  public.guardar_cotizacion(bigint, bigint, boolean, jsonb, text) to authenticated;

-- Las cotizaciones se guardan solo con guardar_cotizacion(): se quitan las escrituras directas.
revoke insert, update on public.cotizaciones from authenticated;
revoke insert, update, delete on public.cotizacion_items from authenticated;
-- El catálogo se edita solo con guardar_producto() / importar_productos() / ajustar_stock().
revoke insert, update on public.productos, public.producto_costos from authenticated;
-- El expediente se registra solo con registrar_documento() (verifica el archivo).
revoke insert on public.cliente_documentos from authenticated;
