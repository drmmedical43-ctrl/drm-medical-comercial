-- =====================================================================
-- DRM Medical v12 · Script 05 de 08 · Renta de equipo, avisos y checklists diarias
-- (Estructura y candados de base. Las pantallas y funciones de operación son de la Fase 6.)
-- =====================================================================

-- ---------------------------------------------------------------------
-- Avisos (banner) por rol: p. ej. regreso incompleto de renta → gerente_comercial y director
-- ---------------------------------------------------------------------
create table public.avisos (
  id            bigint generated always as identity primary key,
  para_rol      public.rol_usuario not null,
  tipo          text not null,
  titulo        text not null,
  mensaje       text not null,
  entidad       text,
  entidad_id    text,
  creado_en     timestamptz not null default now(),
  atendido_por  uuid references public.perfiles(id),
  atendido_en   timestamptz
);
create index avisos_abiertos_idx on public.avisos (para_rol) where atendido_en is null;

-- ---------------------------------------------------------------------
-- RENTA DE EQUIPO (la torre Stryker se renta; no está en el catálogo de venta)
-- ---------------------------------------------------------------------
create table public.equipos (
  id            bigint generated always as identity primary key,
  nombre        text not null,
  numero_serie  text,
  descripcion   text,
  estado        text not null default 'disponible' check (estado in ('disponible', 'en_revision', 'baja')),
  creado_en     timestamptz not null default now()
);

create table public.equipo_componentes (
  id         bigint generated always as identity primary key,
  equipo_id  bigint not null references public.equipos(id) on delete restrict,
  nombre     text not null,
  cantidad   integer not null default 1 check (cantidad > 0),
  activo     boolean not null default true
);

create table public.rentas (
  id            bigint generated always as identity primary key,
  folio         text not null unique,
  equipo_id     bigint not null references public.equipos(id),
  cliente_id    bigint not null references public.clientes(id),
  vendedor_id   uuid references public.perfiles(id) default auth.uid(),
  fecha_inicio  date not null,
  fecha_fin     date not null,
  periodo       daterange generated always as (daterange(fecha_inicio, fecha_fin, '[]')) stored,
  importe       numeric(12,2) not null default 0 check (importe >= 0),   -- tarifa: PENDIENTE de definir
  con_credito   boolean not null default false,
  anticipo      numeric(12,2) not null default 0 check (anticipo >= 0),
  estado        text not null default 'reservada'
                  check (estado in ('reservada', 'en_curso', 'regresada', 'cancelada')),
  creado_en     timestamptz not null default now(),
  constraint renta_fechas check (fecha_fin >= fecha_inicio),
  -- Calendario por equipo: la base rechaza cualquier traslape de fechas (días completos, inclusivos)
  constraint renta_sin_traslape exclude using gist (equipo_id with =, periodo with &&)
    where (estado <> 'cancelada')
);

create or replace function public.trg_renta_antes() returns trigger
language plpgsql security definer set search_path = '' as $$
declare v_estado text;
begin
  if tg_op = 'INSERT' then
    select estado into v_estado from public.equipos where id = new.equipo_id;
    if v_estado <> 'disponible' then
      raise exception 'El equipo está % y no se puede rentar.', v_estado;
    end if;
    if new.con_credito and not public.cliente_tiene_datos_fiscales(new.cliente_id) then
      raise exception 'Para renta a crédito el cliente necesita RFC válido y dirección fiscal.';
    end if;
    new.folio := public._siguiente_folio('REN');
  elsif new.folio <> old.folio or new.equipo_id <> old.equipo_id or new.cliente_id <> old.cliente_id then
    raise exception 'Folio, equipo y cliente de una renta no se modifican.';
  end if;
  return new;
end $$;
create trigger renta_antes before insert or update on public.rentas
  for each row execute function public.trg_renta_antes();

-- Salida y regreso: foto obligatoria y revisión componente por componente.
create table public.renta_movimientos (
  id              bigint generated always as identity primary key,
  renta_id        bigint not null references public.rentas(id),
  tipo            text not null check (tipo in ('salida', 'regreso')),
  foto_path       text not null check (length(trim(foto_path)) > 0),
  completo        boolean,                 -- lo calcula la función de regreso (Fase 6)
  notas           text,
  registrado_por  uuid references public.perfiles(id) default auth.uid(),
  registrado_en   timestamptz not null default now(),
  unique (renta_id, tipo)
);

create table public.renta_revision (
  id                 bigint generated always as identity primary key,
  movimiento_id      bigint not null references public.renta_movimientos(id) on delete cascade,
  componente_id      bigint not null references public.equipo_componentes(id),
  cantidad_esperada  integer not null check (cantidad_esperada > 0),
  cantidad_presente  integer not null check (cantidad_presente >= 0),
  notas              text,
  unique (movimiento_id, componente_id)
);

-- ---------------------------------------------------------------------
-- CHECKLISTS DIARIAS POR PUESTO
-- Los puntos de cada puesto están PENDIENTES de que DRM los defina; la tabla
-- de plantillas queda lista para capturarlos.
-- ---------------------------------------------------------------------
create table public.checklist_puntos (
  id      bigint generated always as identity primary key,
  rol     public.rol_usuario not null,
  texto   text not null,
  orden   integer not null default 0,
  activo  boolean not null default true
);

create table public.checklist_dia (
  id           bigint generated always as identity primary key,
  fecha        date not null,
  rol          public.rol_usuario not null,
  generada_en  timestamptz not null default now(),
  unique (fecha, rol)
);

create table public.checklist_marcas (
  id            bigint generated always as identity primary key,
  checklist_id  bigint not null references public.checklist_dia(id) on delete cascade,
  punto_id      bigint references public.checklist_puntos(id),
  texto         text not null,         -- copia del punto el día que se generó
  orden         integer not null default 0,
  hecho         boolean,               -- null = sin marcar
  marcado_por   uuid references public.perfiles(id),
  marcado_en    timestamptz
);
create index checklist_marcas_dia_idx on public.checklist_marcas (checklist_id);

-- Quién y cuándo los pone la base al marcar.
create or replace function public.trg_checklist_marca() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if (new.checklist_id, new.punto_id, new.texto, new.orden)
     is distinct from (old.checklist_id, old.punto_id, old.texto, old.orden) then
    raise exception 'Solo se marca hecho / no hecho.';
  end if;
  if new.hecho is distinct from old.hecho then
    new.marcado_por := auth.uid();
    new.marcado_en := now();
  end if;
  return new;
end $$;
create trigger checklist_marca before update on public.checklist_marcas
  for each row execute function public.trg_checklist_marca();

-- Genera (si no existe) la checklist del día para cada puesto. Idempotente.
-- Se llama sola cada mañana (pg_cron, Fase 6) y también al abrir la app.
create or replace function public.generar_checklists(p_fecha date default public.hoy_mx())
returns integer language plpgsql security definer set search_path = '' as $$
declare r public.rol_usuario; v_id bigint; n integer := 0;
begin
  foreach r in array array['almacen', 'entrega', 'cobranza', 'vendedor', 'gerente_comercial', 'director']::public.rol_usuario[] loop
    insert into public.checklist_dia (fecha, rol) values (p_fecha, r)
      on conflict (fecha, rol) do nothing returning id into v_id;
    if v_id is not null then
      insert into public.checklist_marcas (checklist_id, punto_id, texto, orden)
        select v_id, p.id, p.texto, p.orden from public.checklist_puntos p where p.rol = r and p.activo;
      n := n + 1;
    end if;
  end loop;
  return n;
end $$;
