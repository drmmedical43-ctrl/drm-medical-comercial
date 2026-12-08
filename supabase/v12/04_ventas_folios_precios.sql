-- =====================================================================
-- DRM Medical v12 · Script 04 de 08 · Cotizaciones, solicitudes, facturas/remisiones,
-- envíos, folios con secuencias y congelamiento de precios (R1)
-- =====================================================================

-- ---------------------------------------------------------------------
-- Folios: secuencias Postgres. nextval es atómico: dos capturas simultáneas
-- nunca reciben el mismo número. Nadie desde la app puede llamar nextval:
-- solo el trigger, que toma el número al final, cuando todo lo demás ya validó.
-- ---------------------------------------------------------------------
create sequence public.folio_cot_seq  as integer start 1 no cycle;
create sequence public.folio_fact_seq as integer start 1 no cycle;
create sequence public.folio_rem_seq  as integer start 1 no cycle;
create sequence public.folio_ren_seq  as integer start 1 no cycle;

create or replace function public._siguiente_folio(p_prefijo text) returns text
language plpgsql security definer set search_path = '' as $$
begin
  return p_prefijo || '-' || lpad(case p_prefijo
    when 'COT'  then nextval('public.folio_cot_seq')
    when 'FACT' then nextval('public.folio_fact_seq')
    when 'REM'  then nextval('public.folio_rem_seq')
    when 'REN'  then nextval('public.folio_ren_seq')
  end::text, 4, '0');
end $$;

create or replace function public.iva_de(p_subtotal numeric) returns numeric
language sql immutable set search_path = '' as $$ select round(p_subtotal * 0.16, 2) $$;

-- =====================================================================
-- COTIZACIONES (descuento solo aquí y solo a la baja)
-- =====================================================================
create table public.cotizaciones (
  id           bigint generated always as identity primary key,
  folio        text not null unique,
  cliente_id   bigint not null references public.clientes(id) on delete restrict,
  vendedor_id  uuid not null references public.perfiles(id) default auth.uid(),
  fecha        date not null default public.hoy_mx(),
  estado       text not null default 'en_espera' check (estado in ('en_espera', 'confirmada', 'cancelada')),
  con_iva      boolean not null default true,
  subtotal     numeric(12,2) not null default 0,
  iva          numeric(12,2) not null default 0,
  total        numeric(12,2) not null default 0,
  creado_en    timestamptz not null default now(),
  constraint cot_totales check (total = subtotal + iva and (con_iva or iva = 0))
);

create table public.cotizacion_items (
  id               bigint generated always as identity primary key,
  cotizacion_id    bigint not null references public.cotizaciones(id) on delete cascade,
  producto_codigo  integer not null references public.productos(codigo),
  descripcion      text not null default '',
  cantidad         integer not null check (cantidad > 0),
  precio_lista     numeric(12,2) not null,     -- lo pone la base desde productos
  precio_aplicado  numeric(12,2) not null,     -- con descuento; nunca arriba de lista
  descuento_pct    numeric(7,4) generated always as
                     (case when precio_lista > 0 then round((1 - precio_aplicado / precio_lista) * 100, 4) else 0 end) stored,
  importe          numeric(12,2) generated always as (cantidad * precio_aplicado) stored,
  constraint coti_descuento_a_la_baja check (precio_aplicado >= 0 and precio_aplicado <= precio_lista)
);
create index cotizacion_items_cot_idx on public.cotizacion_items (cotizacion_id);

-- =====================================================================
-- SOLICITUDES (FACT- / REM-). Precio heredado de cotización o de lista, congelado.
-- =====================================================================
create table public.solicitudes (
  id                 bigint generated always as identity primary key,
  folio              text not null unique,
  tipo               text not null check (tipo in ('factura', 'remision')),
  flujo              text not null default 'venta_directa'
                       check (flujo in ('venta_directa', 'cirugia_programada')),
  cliente_id         bigint not null references public.clientes(id) on delete restrict,
  vendedor_id        uuid not null references public.perfiles(id) default auth.uid(),
  cotizacion_id      bigint references public.cotizaciones(id),
  fecha              date not null default public.hoy_mx(),
  metodo_pago        text,
  uso_cfdi           text,
  forma_pago         text,
  -- R2: anticipo capturado en la solicitud, antes del crédito
  con_credito        boolean not null default false,
  con_anticipo       boolean not null default false,
  anticipo           numeric(12,2) not null default 0 check (anticipo >= 0),
  subtotal           numeric(12,2) not null default 0,
  iva                numeric(12,2) not null default 0,
  total              numeric(12,2) not null default 0,
  monto_financiado   numeric(12,2) generated always as
                       (case when con_credito then total - anticipo else 0 end) stored,
  -- Cirugía programada (Procedimientos)
  fecha_procedimiento date,
  notas_procedimiento text,
  estado             text not null default 'pendiente'
                       check (estado in ('pendiente', 'autorizada', 'surtida', 'entregada',
                                         'consumo_registrado', 'cerrada', 'cancelada')),
  creado_en          timestamptz not null default now(),
  constraint sol_remision_sin_iva_ni_credito check (tipo = 'factura' or (iva = 0 and not con_credito)),
  constraint sol_cirugia_solo_factura check (flujo = 'venta_directa' or tipo = 'factura'),
  constraint sol_totales check (total = subtotal + iva),
  constraint sol_anticipo_coherente check (con_anticipo or anticipo = 0)
);
create index solicitudes_cliente_idx on public.solicitudes (cliente_id);
create index solicitudes_vendedor_idx on public.solicitudes (vendedor_id);

create table public.solicitud_items (
  id                     bigint generated always as identity primary key,
  solicitud_id           bigint not null references public.solicitudes(id) on delete cascade,
  producto_codigo        integer not null references public.productos(codigo),
  descripcion            text not null default '',
  cantidad               integer not null check (cantidad > 0),   -- en cirugía: cantidad autorizada (estimado)
  -- R1: precio congelado y su origen (lo pone la base; lo que mande la app se ignora)
  precio_unitario        numeric(12,2) not null default 0,
  precio_origen          text not null default 'lista' check (precio_origen in ('cotizacion', 'lista')),
  cotizacion_item_id     bigint references public.cotizacion_items(id),
  precio_lista_ref       numeric(12,2) not null default 0,
  descuento_heredado_pct numeric(7,4) not null default 0,
  importe                numeric(12,2) generated always as (cantidad * precio_unitario) stored,
  -- Cirugía programada: surtido, consumo real y devolución
  cantidad_surtida       integer not null default 0 check (cantidad_surtida >= 0),
  cantidad_consumida     integer check (cantidad_consumida >= 0),
  devuelta_buen_estado   integer not null default 0 check (devuelta_buen_estado >= 0),
  devuelta_danada        integer not null default 0 check (devuelta_danada >= 0)
);
create index solicitud_items_sol_idx on public.solicitud_items (solicitud_id);

-- Folio al insertar (nunca lo elige la app). Regla RFC: factura o crédito exigen RFC y dirección fiscal.
create or replace function public.trg_solicitud_antes_insert() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if (new.tipo = 'factura' or new.con_credito) and not public.cliente_tiene_datos_fiscales(new.cliente_id) then
    raise exception 'Para factura o financiamiento el cliente necesita RFC válido y dirección fiscal.';
  end if;
  if new.cotizacion_id is not null and not exists (
       select 1 from public.cotizaciones c
        where c.id = new.cotizacion_id and c.estado = 'confirmada' and c.cliente_id = new.cliente_id) then
    raise exception 'La cotización debe estar confirmada y ser del mismo cliente.';
  end if;
  new.subtotal := 0; new.iva := 0; new.total := 0;   -- los totales los calcula la base con los renglones
  new.folio := public._siguiente_folio(case new.tipo when 'factura' then 'FACT' else 'REM' end);
  return new;
end $$;
create trigger solicitud_antes_insert before insert on public.solicitudes
  for each row execute function public.trg_solicitud_antes_insert();

-- Totales y campos clave no se editan a mano.
create or replace function public.trg_solicitud_antes_update() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.folio <> old.folio or new.tipo <> old.tipo or new.cliente_id <> old.cliente_id
     or new.cotizacion_id is distinct from old.cotizacion_id or new.flujo <> old.flujo then
    raise exception 'Folio, tipo, flujo, cliente y cotización de una solicitud no se modifican.';
  end if;
  if (new.subtotal, new.iva, new.total) is distinct from (old.subtotal, old.iva, old.total)
     and pg_trigger_depth() < 2 then
    raise exception 'Los totales los calcula la base; no se editan.';
  end if;
  return new;
end $$;
create trigger solicitud_antes_update before update on public.solicitudes
  for each row execute function public.trg_solicitud_antes_update();

-- R1: el renglón hereda el precio aplicado de la cotización (con su descuento) o toma lista; queda congelado.
create or replace function public.trg_solicitud_item_precio() returns trigger
language plpgsql security definer set search_path = '' as $$
declare s public.solicitudes; ci public.cotizacion_items; p public.productos;
begin
  if tg_op = 'UPDATE' then
    if (new.precio_unitario, new.precio_origen, new.cotizacion_item_id, new.precio_lista_ref,
        new.descuento_heredado_pct, new.producto_codigo, new.solicitud_id)
       is distinct from
       (old.precio_unitario, old.precio_origen, old.cotizacion_item_id, old.precio_lista_ref,
        old.descuento_heredado_pct, old.producto_codigo, old.solicitud_id) then
      raise exception 'Precio congelado: el precio de un renglón de solicitud no se puede editar.';
    end if;
    return new;
  end if;

  select * into s from public.solicitudes where id = new.solicitud_id;
  select * into p from public.productos where codigo = new.producto_codigo;
  if new.cotizacion_item_id is not null then
    select ci2.* into ci from public.cotizacion_items ci2
      join public.cotizaciones c on c.id = ci2.cotizacion_id
     where ci2.id = new.cotizacion_item_id and c.id = s.cotizacion_id and c.estado = 'confirmada';
    if not found then
      raise exception 'El renglón de cotización no pertenece a la cotización confirmada de esta solicitud.';
    end if;
    if ci.producto_codigo <> new.producto_codigo then
      raise exception 'El producto no coincide con el renglón de la cotización.';
    end if;
    new.precio_unitario := ci.precio_aplicado;
    new.precio_origen := 'cotizacion';
    new.precio_lista_ref := ci.precio_lista;
    new.descuento_heredado_pct := ci.descuento_pct;
  else
    if not p.activo then raise exception 'El producto % no está activo.', p.codigo; end if;
    new.precio_unitario := p.precio_lista;
    new.precio_origen := 'lista';
    new.precio_lista_ref := p.precio_lista;
    new.descuento_heredado_pct := 0;
  end if;
  if new.descripcion = '' then new.descripcion := p.nombre; end if;
  return new;
end $$;
create trigger solicitud_item_precio before insert or update on public.solicitud_items
  for each row execute function public.trg_solicitud_item_precio();

-- Recalcula totales de la solicitud desde sus renglones.
create or replace function public.trg_solicitud_recalcula() returns trigger
language plpgsql security definer set search_path = '' as $$
declare v_id bigint := coalesce(new.solicitud_id, old.solicitud_id); v_sub numeric; v_tipo text;
begin
  select tipo into v_tipo from public.solicitudes where id = v_id;
  if not found then return null; end if;
  select coalesce(sum(importe), 0) into v_sub from public.solicitud_items where solicitud_id = v_id;
  update public.solicitudes
     set subtotal = v_sub,
         iva = case when v_tipo = 'factura' then public.iva_de(v_sub) else 0 end,
         total = v_sub + case when v_tipo = 'factura' then public.iva_de(v_sub) else 0 end
   where id = v_id;
  return null;
end $$;
create trigger solicitud_recalcula after insert or update or delete on public.solicitud_items
  for each row execute function public.trg_solicitud_recalcula();

-- Al cerrar la transacción: el anticipo no puede pasar del total.
create or replace function public.trg_solicitud_valida_anticipo() returns trigger
language plpgsql security definer set search_path = '' as $$
declare s public.solicitudes;
begin
  select * into s from public.solicitudes where id = new.id;
  if found and s.anticipo > s.total then
    raise exception 'El anticipo ($%) no puede ser mayor al total ($%).', s.anticipo, s.total;
  end if;
  return null;
end $$;
create constraint trigger solicitud_valida_anticipo after insert or update on public.solicitudes
  deferrable initially deferred for each row execute function public.trg_solicitud_valida_anticipo();

-- Lo mismo para cotizaciones: folio, precio de lista desde la base, totales.
create or replace function public.trg_cotizacion_antes() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'INSERT' then
    new.subtotal := 0; new.iva := 0; new.total := 0;
    new.folio := public._siguiente_folio('COT');
  elsif new.folio <> old.folio or new.cliente_id <> old.cliente_id then
    raise exception 'Folio y cliente de una cotización no se modifican.';
  elsif (new.subtotal, new.iva, new.total) is distinct from (old.subtotal, old.iva, old.total)
        and pg_trigger_depth() < 2 then
    raise exception 'Los totales los calcula la base; no se editan.';
  elsif old.estado <> 'en_espera' and new.estado <> old.estado then
    raise exception 'Una cotización % ya no cambia de estado.', old.estado;
  end if;
  return new;
end $$;
create trigger cotizacion_antes before insert or update on public.cotizaciones
  for each row execute function public.trg_cotizacion_antes();

create or replace function public.trg_cotizacion_item_antes() returns trigger
language plpgsql security definer set search_path = '' as $$
declare v_estado text; p public.productos;
begin
  select estado into v_estado from public.cotizaciones
   where id = coalesce(new.cotizacion_id, old.cotizacion_id);
  if v_estado <> 'en_espera' then
    raise exception 'La cotización ya está %: sus renglones no se modifican.', v_estado;
  end if;
  if tg_op = 'DELETE' then return old; end if;
  select * into p from public.productos where codigo = new.producto_codigo;
  if tg_op = 'INSERT' or new.producto_codigo <> old.producto_codigo then
    if not p.activo then raise exception 'El producto % no está activo.', p.codigo; end if;
    new.precio_lista := p.precio_lista;
  else
    new.precio_lista := old.precio_lista;
  end if;
  if new.precio_aplicado is null or new.precio_aplicado = 0 then new.precio_aplicado := new.precio_lista; end if;
  if new.precio_aplicado > new.precio_lista then
    raise exception 'Precio rechazado: código % a $% está arriba de la lista ($%).',
      new.producto_codigo, new.precio_aplicado, new.precio_lista;
  end if;
  if new.descripcion = '' then new.descripcion := p.nombre; end if;
  return new;
end $$;
create trigger cotizacion_item_antes before insert or update or delete on public.cotizacion_items
  for each row execute function public.trg_cotizacion_item_antes();

create or replace function public.trg_cotizacion_recalcula() returns trigger
language plpgsql security definer set search_path = '' as $$
declare v_id bigint := coalesce(new.cotizacion_id, old.cotizacion_id); v_sub numeric; v_con_iva boolean;
begin
  select con_iva into v_con_iva from public.cotizaciones where id = v_id;
  if not found then return null; end if;
  select coalesce(sum(importe), 0) into v_sub from public.cotizacion_items where cotizacion_id = v_id;
  update public.cotizaciones
     set subtotal = v_sub,
         iva = case when v_con_iva then public.iva_de(v_sub) else 0 end,
         total = v_sub + case when v_con_iva then public.iva_de(v_sub) else 0 end
   where id = v_id;
  return null;
end $$;
create trigger cotizacion_recalcula after insert or update or delete on public.cotizacion_items
  for each row execute function public.trg_cotizacion_recalcula();

-- =====================================================================
-- DOCUMENTOS DE VENTA: factura (IVA 16 %) y remisión (sin IVA).
-- Folio interno = folio de su solicitud. Campos CONTPAQi nulos hasta capturarse.
-- En cirugía programada la factura es la A8: solo lo consumido, al precio congelado.
-- =====================================================================
create table public.documentos_venta (
  id              bigint generated always as identity primary key,
  tipo            text not null check (tipo in ('factura', 'remision')),
  es_a8           boolean not null default false,
  folio           text not null unique,
  solicitud_id    bigint not null unique references public.solicitudes(id),
  cliente_id      bigint not null references public.clientes(id),
  vendedor_id     uuid references public.perfiles(id),
  fecha           date not null default public.hoy_mx(),
  subtotal        numeric(12,2) not null default 0,
  iva             numeric(12,2) not null default 0,
  total           numeric(12,2) not null default 0,
  contpaqi_folio  text,
  contpaqi_uuid   text check (contpaqi_uuid is null
                    or contpaqi_uuid ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'),
  cancelado       boolean not null default false,
  creado_por      uuid references public.perfiles(id) default auth.uid(),
  creado_en       timestamptz not null default now(),
  constraint doc_totales check (total = subtotal + iva and (tipo = 'factura' or iva = 0)),
  constraint doc_a8_solo_factura check (not es_a8 or tipo = 'factura')
);

create table public.documento_venta_items (
  id                 bigint generated always as identity primary key,
  documento_id       bigint not null references public.documentos_venta(id) on delete cascade,
  solicitud_item_id  bigint not null references public.solicitud_items(id),
  producto_codigo    integer not null references public.productos(codigo),
  descripcion        text not null default '',
  cantidad           integer not null check (cantidad > 0),
  precio_unitario    numeric(12,2) not null default 0,   -- siempre el congelado de la solicitud
  importe            numeric(12,2) generated always as (cantidad * precio_unitario) stored,
  unique (documento_id, solicitud_item_id)
);

create or replace function public.trg_documento_antes() returns trigger
language plpgsql security definer set search_path = '' as $$
declare s public.solicitudes;
begin
  if tg_op = 'INSERT' then
    select * into s from public.solicitudes where id = new.solicitud_id;
    new.tipo := s.tipo; new.folio := s.folio; new.cliente_id := s.cliente_id; new.vendedor_id := s.vendedor_id;
    new.es_a8 := (s.flujo = 'cirugia_programada');
    new.subtotal := 0; new.iva := 0; new.total := 0;
    return new;
  end if;
  if (new.tipo, new.es_a8, new.folio, new.solicitud_id, new.cliente_id, new.fecha)
     is distinct from (old.tipo, old.es_a8, old.folio, old.solicitud_id, old.cliente_id, old.fecha) then
    raise exception 'Los datos del documento no se modifican (solo CONTPAQi y cancelación).';
  end if;
  if (new.subtotal, new.iva, new.total) is distinct from (old.subtotal, old.iva, old.total)
     and pg_trigger_depth() < 2 then
    raise exception 'Los totales los calcula la base; no se editan.';
  end if;
  return new;
end $$;
create trigger documento_antes before insert or update on public.documentos_venta
  for each row execute function public.trg_documento_antes();

create or replace function public.trg_documento_item_precio() returns trigger
language plpgsql security definer set search_path = '' as $$
declare si public.solicitud_items; v_sol bigint;
begin
  if tg_op = 'UPDATE' then
    if (new.precio_unitario, new.solicitud_item_id, new.producto_codigo, new.documento_id)
       is distinct from (old.precio_unitario, old.solicitud_item_id, old.producto_codigo, old.documento_id) then
      raise exception 'Precio congelado: el precio de una factura/remisión (incluida A8) no se puede editar.';
    end if;
    return new;
  end if;
  select solicitud_id into v_sol from public.documentos_venta where id = new.documento_id;
  select * into si from public.solicitud_items where id = new.solicitud_item_id and solicitud_id = v_sol;
  if not found then raise exception 'El renglón no pertenece a la solicitud del documento.'; end if;
  new.producto_codigo := si.producto_codigo;
  new.descripcion := si.descripcion;
  new.precio_unitario := si.precio_unitario;   -- R1: A8 por consumo real al precio congelado
  return new;
end $$;
create trigger documento_item_precio before insert or update on public.documento_venta_items
  for each row execute function public.trg_documento_item_precio();

create or replace function public.trg_documento_recalcula() returns trigger
language plpgsql security definer set search_path = '' as $$
declare v_id bigint := coalesce(new.documento_id, old.documento_id); v_sub numeric; v_tipo text;
begin
  select tipo into v_tipo from public.documentos_venta where id = v_id;
  if not found then return null; end if;
  select coalesce(sum(importe), 0) into v_sub from public.documento_venta_items where documento_id = v_id;
  update public.documentos_venta
     set subtotal = v_sub,
         iva = case when v_tipo = 'factura' then public.iva_de(v_sub) else 0 end,
         total = v_sub + case when v_tipo = 'factura' then public.iva_de(v_sub) else 0 end
   where id = v_id;
  return null;
end $$;
create trigger documento_recalcula after insert or update or delete on public.documento_venta_items
  for each row execute function public.trg_documento_recalcula();

-- =====================================================================
-- ENVÍOS: solo Entrega marca entregado, con foto obligatoria (bucket privado 'evidencias').
-- =====================================================================
create table public.envios (
  id              bigint generated always as identity primary key,
  solicitud_id    bigint not null unique references public.solicitudes(id),
  estado          text not null default 'en_transito' check (estado in ('en_transito', 'entregado')),
  enviado_en      timestamptz not null default now(),
  enviado_por     uuid references public.perfiles(id) default auth.uid(),
  entregado_en    timestamptz,
  entregado_por   uuid references public.perfiles(id),
  foto_path       text,
  constraint envio_entregado_con_foto check (
    estado = 'en_transito' or (coalesce(trim(foto_path), '') <> '' and entregado_en is not null and entregado_por is not null))
);

create table public.envio_items (
  id               bigint generated always as identity primary key,
  envio_id         bigint not null references public.envios(id) on delete cascade,
  producto_codigo  integer not null references public.productos(codigo),
  descripcion      text not null,
  cantidad         integer not null check (cantidad > 0),
  importe          numeric(12,2) not null
);
