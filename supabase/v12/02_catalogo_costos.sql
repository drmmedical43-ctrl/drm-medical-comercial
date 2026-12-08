-- =====================================================================
-- DRM Medical v12 · Script 02 de 08 · Catálogo, costos aparte, stock, tipo de cambio
-- =====================================================================

-- Catálogo de VENTA (la torre Stryker NO va aquí: se renta, ver script 06).
-- Precio de lista solo de las hojas «Datos» y «ARTICULOS» del Excel (se importa en Fase 2).
create table public.productos (
  codigo                        integer primary key,
  nombre                        text not null,
  precio_lista                  numeric(12,2) not null check (precio_lista >= 0),
  venta_usd_ref                 numeric(12,2),          -- referencia del Excel, no se usa para cobrar
  descuento_distribuidores_pct  numeric(5,2),
  stock                         integer not null default 0 check (stock >= 0),
  stock_minimo                  integer not null default 0 check (stock_minimo >= 0),
  activo                        boolean not null default true,  -- quitar = desactivar, nunca borrar
  actualizado_en                timestamptz not null default now()
);

-- COSTOS en tabla aparte: solo director y gerente_comercial (RLS en script 07).
-- El vendedor no tiene acceso de ninguna forma (ni tabla, ni vista, ni función).
create table public.producto_costos (
  codigo          integer primary key references public.productos(codigo) on delete restrict,
  costo_unitario  numeric(12,2) not null check (costo_unitario >= 0),
  actualizado_en  timestamptz not null default now()
);

-- Todo cambio de precio de lista queda en bitácora con motivo obligatorio.
-- El motivo llega por la función cambiar_precio() o por la importación del Excel (Fase 2).
create or replace function public.trg_productos_cambio_precio() returns trigger
language plpgsql security definer set search_path = '' as $$
declare v_motivo text := nullif(trim(current_setting('drm.motivo', true)), '');
begin
  if new.precio_lista is distinct from old.precio_lista then
    if v_motivo is null then
      raise exception 'Cambio de precio sin motivo: usa cambiar_precio(codigo, precio, motivo).';
    end if;
    perform public._bitacora('cambio_precio', 'productos', new.codigo::text, v_motivo,
      jsonb_build_object('precio_anterior', old.precio_lista, 'precio_nuevo', new.precio_lista));
  end if;
  new.actualizado_en := now();
  return new;
end $$;

create trigger productos_cambio_precio before update on public.productos
  for each row execute function public.trg_productos_cambio_precio();

create or replace function public.cambiar_precio(p_codigo integer, p_precio numeric, p_motivo text)
returns public.productos language plpgsql security definer set search_path = '' as $$
declare v public.productos;
begin
  if not public.es_direccion() then
    raise exception 'Solo director o gerente_comercial cambian precios de lista.';
  end if;
  if coalesce(trim(p_motivo), '') = '' then raise exception 'El motivo es obligatorio.'; end if;
  perform set_config('drm.motivo', p_motivo, true);
  update public.productos set precio_lista = round(p_precio, 2) where codigo = p_codigo returning * into v;
  if not found then raise exception 'Producto % no existe.', p_codigo; end if;
  perform set_config('drm.motivo', '', true);
  return v;
end $$;

-- Movimientos de stock (envíos, devoluciones de cirugía en buen estado, ajustes, importación)
create table public.movimientos_stock (
  id                bigint generated always as identity primary key,
  producto_codigo   integer not null references public.productos(codigo),
  tipo              text not null check (tipo in ('surtido', 'devolucion_buen_estado', 'devolucion_danada',
                                                  'reposicion', 'ajuste', 'importacion')),
  cantidad          integer not null,        -- negativo = sale de almacén
  stock_resultante  integer not null,
  motivo            text,
  solicitud_id      bigint,
  usuario_id        uuid references public.perfiles(id) default auth.uid(),
  fecha             timestamptz not null default now()
);

create view public.v_alertas_stock with (security_invoker = true) as
  select codigo, nombre, stock, stock_minimo
    from public.productos
   where activo and stock <= stock_minimo;

-- Tipo de cambio del dólar: diario, de fuente oficial, con respaldo y fecha visible.
create table public.tipo_cambio (
  fecha        date primary key,
  valor        numeric(10,4) not null check (valor > 0),
  fuente       text not null,                 -- p. ej. 'Banxico FIX' o 'Respaldo Excel (17.34)'
  es_respaldo  boolean not null default false,
  obtenido_en  timestamptz not null default now()
);
