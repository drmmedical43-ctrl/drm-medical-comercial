-- =====================================================================
-- DRM Medical v12 · Script 06 de 08 · Crédito (R2, R3, R4), cobranza y vista v_cobranza_cuentas
-- Ninguna tabla guarda saldo: el saldo y las alertas se derivan en la vista.
-- =====================================================================

-- ---------------------------------------------------------------------
-- R4: rangos exactos sin hueco, sobre el monto FINANCIADO. Única fuente.
--   $0 – $10,000.00 → contado (sin crédito)
--   $10,000.01 – $25,000.00 → C, 30 días
--   $25,000.01 – $50,000.00 → B, 60 días
--   más de $50,000.00 → A, 90 días
-- ---------------------------------------------------------------------
create or replace function public.nivel_credito(p_financiado numeric) returns text
language sql immutable set search_path = '' as $$
  select case
    when p_financiado is null or p_financiado <= 10000.00 then 'contado'
    when p_financiado <= 25000.00 then 'C'
    when p_financiado <= 50000.00 then 'B'
    else 'A' end $$;

create or replace function public.plazo_nivel(p_nivel text) returns integer
language sql immutable set search_path = '' as $$
  select case p_nivel when 'C' then 30 when 'B' then 60 when 'A' then 90 end $$;

-- ---------------------------------------------------------------------
-- Cuentas de cobranza (nacen de una factura a crédito o de una renta a crédito)
-- ---------------------------------------------------------------------
create table public.cobranza_cuentas (
  id            bigint generated always as identity primary key,
  origen        text not null check (origen in ('venta', 'renta')),
  solicitud_id  bigint unique references public.solicitudes(id),
  documento_id  bigint unique references public.documentos_venta(id),
  renta_id      bigint unique references public.rentas(id),
  cliente_id    bigint not null references public.clientes(id),
  total         numeric(12,2) not null check (total > 0),
  anticipo      numeric(12,2) not null default 0,     -- R2: la cuenta nace con el anticipo aplicado
  plazo_dias    integer not null check (plazo_dias > 0),
  fecha_inicio  date,            -- fecha de entrega: desde ahí corre el plazo (null = aún sin entregar)
  provisional   boolean not null default false,   -- cirugía: sin KPI, alertas ni pagos hasta la A8
  creado_en     timestamptz not null default now(),
  constraint cuenta_anticipo check (anticipo >= 0 and anticipo < total),
  constraint cuenta_origen check ((origen = 'venta' and solicitud_id is not null and renta_id is null)
                               or (origen = 'renta' and renta_id is not null and solicitud_id is null))
);
create index cobranza_cuentas_cliente_idx on public.cobranza_cuentas (cliente_id);

create table public.cobranza_pagos (
  id              bigint generated always as identity primary key,
  cuenta_id       bigint not null references public.cobranza_cuentas(id),
  tipo            text not null check (tipo in ('abono', 'liquidacion')),
  monto           numeric(12,2) not null check (monto > 0),
  fecha           date not null default public.hoy_mx(),
  registrado_por  uuid references public.perfiles(id) default auth.uid(),
  registrado_en   timestamptz not null default now()
);
create index cobranza_pagos_cuenta_idx on public.cobranza_pagos (cuenta_id);

create table public.cobranza_restructuras (
  id              bigint generated always as identity primary key,
  cuenta_id       bigint not null references public.cobranza_cuentas(id),
  plazo_anterior  integer not null,
  plazo_nuevo     integer not null check (plazo_nuevo > 0),
  motivo          text not null check (length(trim(motivo)) > 0),
  hecho_por       uuid references public.perfiles(id) default auth.uid(),
  hecho_en        timestamptz not null default now()
);

-- ---------------------------------------------------------------------
-- VISTA v_cobranza_cuentas: saldo = total − anticipo − Σ pagos; estado y alertas derivados.
--  · por vencer: desde 3 días antes del vencimiento hasta el día del vencimiento
--  · vencida: desde 1 día después del vencimiento, con saldo
--  · EXTREMA: desde 1 día después del vencimiento SOLO si no hay ningún pago
--    (el anticipo cuenta como pago). Con el primer pago deja de existir.
-- security_invoker: respeta el RLS de quien consulta.
-- ---------------------------------------------------------------------
create view public.v_cobranza_cuentas with (security_invoker = true) as
with p as (
  select cuenta_id, sum(monto) as pagado, count(*) as num_pagos, max(fecha) as ultimo_pago
    from public.cobranza_pagos group by cuenta_id
), b as (
  select c.*,
         coalesce(d.folio, r.folio)                         as folio,
         cl.nombre                                          as cliente,
         coalesce(s.vendedor_id, r.vendedor_id)            as vendedor_id,
         coalesce(p.pagado, 0)                              as pagado,
         c.total - c.anticipo - coalesce(p.pagado, 0)       as saldo,
         coalesce(p.num_pagos, 0) + (c.anticipo > 0)::int   as pagos_registrados,
         c.fecha_inicio + c.plazo_dias                      as fecha_vencimiento,
         p.ultimo_pago,
         public.hoy_mx()                                    as hoy
    from public.cobranza_cuentas c
    join public.clientes cl on cl.id = c.cliente_id
    left join public.solicitudes s on s.id = c.solicitud_id
    left join public.documentos_venta d on d.id = c.documento_id
    left join public.rentas r on r.id = c.renta_id
    left join p on p.cuenta_id = c.id
)
select b.id, b.origen, b.folio, b.solicitud_id, b.documento_id, b.renta_id,
       b.cliente_id, b.cliente, b.vendedor_id,
       b.total, b.anticipo, b.pagado, b.saldo, b.pagos_registrados,
       b.plazo_dias,
       case when b.plazo_dias in (30, 60, 90) then b.plazo_dias::text else 'otros' end as seccion,
       b.fecha_inicio, b.fecha_vencimiento,
       case when b.saldo = 0 then b.ultimo_pago end                                  as liquidada_en,
       case
         when b.provisional then 'provisional'
         when b.saldo = 0 then 'liquidada'
         when b.fecha_inicio is null then 'sin_entrega'
         when b.hoy > b.fecha_vencimiento then 'vencida'
         when b.fecha_vencimiento - b.hoy <= 3 then 'por_vencer'
         else 'vigente' end                                                          as estado,
       (not b.provisional and b.saldo > 0 and b.fecha_inicio is not null
         and b.hoy between b.fecha_vencimiento - 3 and b.fecha_vencimiento)          as alerta_por_vencer,
       (not b.provisional and b.saldo > 0 and b.fecha_inicio is not null
         and b.hoy > b.fecha_vencimiento)                                            as alerta_vencida,
       (not b.provisional and b.saldo > 0 and b.fecha_inicio is not null
         and b.hoy >= b.fecha_vencimiento + 1 and b.pagos_registrados = 0)           as alerta_extrema,
       case when b.fecha_inicio is not null and b.hoy > b.fecha_vencimiento
            then b.hoy - b.fecha_vencimiento else 0 end                              as dias_vencida,
       b.provisional, b.creado_en
  from b;

-- Saldo abierto real de un cliente (cuentas no provisionales). Lo usa R3.
create or replace function public.saldo_abierto_cliente(p_cliente bigint) returns numeric
language sql stable security definer set search_path = '' as $$
  select coalesce(sum(c.total - c.anticipo - coalesce(
           (select sum(monto) from public.cobranza_pagos where cuenta_id = c.id), 0)), 0)
    from public.cobranza_cuentas c
   where c.cliente_id = p_cliente and not c.provisional $$;

-- ---------------------------------------------------------------------
-- Candados de cuentas: total/anticipo solo cambian mientras es provisional (A8);
-- el plazo solo cambia por una restructura.
-- ---------------------------------------------------------------------
create or replace function public.trg_cuenta_antes_update() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if (new.origen, new.solicitud_id, new.renta_id, new.cliente_id)
     is distinct from (old.origen, old.solicitud_id, old.renta_id, old.cliente_id) then
    raise exception 'El origen y el cliente de una cuenta no se modifican.';
  end if;
  if (new.total, new.anticipo) is distinct from (old.total, old.anticipo) and not old.provisional then
    raise exception 'El total y el anticipo de una cuenta no se modifican (el saldo se calcula solo).';
  end if;
  if new.provisional and not old.provisional then
    raise exception 'Una cuenta definitiva no vuelve a provisional.';
  end if;
  if new.plazo_dias <> old.plazo_dias and pg_trigger_depth() < 2 then
    raise exception 'El plazo solo cambia con «Restructurar plazo».';
  end if;
  return new;
end $$;
create trigger cuenta_antes_update before update on public.cobranza_cuentas
  for each row execute function public.trg_cuenta_antes_update();

-- Pagos: sin cuentas provisionales, nunca más que el saldo, liquidación solo por saldo exacto.
-- Bloquea la cuenta para que dos pagos simultáneos no pasen del saldo.
create or replace function public.trg_pago_antes_insert() returns trigger
language plpgsql security definer set search_path = '' as $$
declare c public.cobranza_cuentas; v_saldo numeric;
begin
  if not public.tiene_rol('cobranza', 'director', 'gerente_comercial') then
    raise exception 'Solo Cobranza o Dirección registran pagos.';
  end if;
  select * into c from public.cobranza_cuentas where id = new.cuenta_id for update;
  if not found then raise exception 'Cuenta no encontrada.'; end if;
  if c.provisional then
    raise exception 'La cuenta es provisional (cirugía): no recibe pagos hasta la factura A8.';
  end if;
  select c.total - c.anticipo - coalesce(sum(monto), 0) into v_saldo
    from public.cobranza_pagos where cuenta_id = c.id;
  if v_saldo <= 0 then raise exception 'La cuenta ya está liquidada.'; end if;
  if new.monto > v_saldo then
    raise exception 'El pago ($%) es mayor al saldo ($%).', new.monto, v_saldo;
  end if;
  if new.tipo = 'liquidacion' and new.monto <> v_saldo then
    raise exception 'La liquidación debe ser por el saldo exacto ($%).', v_saldo;
  end if;
  if new.tipo = 'abono' and new.monto = v_saldo then
    raise exception 'Ese monto liquida la cuenta: regístralo como liquidación.';
  end if;
  new.registrado_por := auth.uid();
  new.registrado_en := now();
  return new;
end $$;
create trigger pago_antes_insert before insert on public.cobranza_pagos
  for each row execute function public.trg_pago_antes_insert();

create or replace function public.trg_inmutable() returns trigger
language plpgsql set search_path = '' as $$
begin
  raise exception '% es un registro histórico: no se modifica ni se borra.', tg_table_name;
end $$;
create trigger pagos_inmutables before update or delete on public.cobranza_pagos
  for each row execute function public.trg_inmutable();
create trigger restructuras_inmutables before update or delete on public.cobranza_restructuras
  for each row execute function public.trg_inmutable();

create or replace function public.registrar_pago(p_cuenta_id bigint, p_tipo text, p_monto numeric,
                                                 p_fecha date default null)
returns public.cobranza_pagos language plpgsql security definer set search_path = '' as $$
declare v public.cobranza_pagos;
begin
  insert into public.cobranza_pagos (cuenta_id, tipo, monto, fecha)
  values (p_cuenta_id, p_tipo, round(p_monto, 2), coalesce(p_fecha, public.hoy_mx()))
  returning * into v;
  return v;
end $$;

-- Restructurar plazo: solo Cobranza o Director, con motivo e historial (+ bitácora).
create or replace function public.trg_restructura() returns trigger
language plpgsql security definer set search_path = '' as $$
declare c public.cobranza_cuentas;
begin
  if tg_op = 'INSERT' and tg_when = 'BEFORE' then
    if not public.tiene_rol('cobranza', 'director') then
      raise exception 'Solo Cobranza o Director pueden restructurar un plazo.';
    end if;
    select * into c from public.cobranza_cuentas where id = new.cuenta_id for update;
    if c.provisional then raise exception 'Una cuenta provisional no se restructura.'; end if;
    if new.plazo_nuevo = c.plazo_dias then raise exception 'El plazo nuevo es igual al actual.'; end if;
    new.plazo_anterior := c.plazo_dias;
    new.hecho_por := auth.uid();
    new.hecho_en := now();
    return new;
  end if;
  update public.cobranza_cuentas set plazo_dias = new.plazo_nuevo where id = new.cuenta_id;
  perform public._bitacora('restructura', 'cobranza_cuentas', new.cuenta_id::text, new.motivo,
    jsonb_build_object('plazo_anterior', new.plazo_anterior, 'plazo_nuevo', new.plazo_nuevo));
  return null;
end $$;
create trigger restructura_antes before insert on public.cobranza_restructuras
  for each row execute function public.trg_restructura();
create trigger restructura_despues after insert on public.cobranza_restructuras
  for each row execute function public.trg_restructura();

-- ---------------------------------------------------------------------
-- CRÉDITOS: decisión (aceptado / no aceptado / aceptado por monto menor) y R3.
-- Solo Cobranza o Director deciden y autorizan. gerente_comercial: rechazado por la base.
-- ---------------------------------------------------------------------
create table public.creditos (
  id                               bigint generated always as identity primary key,
  solicitud_id                     bigint not null unique references public.solicitudes(id),
  cliente_id                       bigint not null references public.clientes(id),
  monto_financiado                 numeric(12,2) not null,
  nivel                            text not null check (nivel in ('C', 'B', 'A')),
  plazo_dias                       integer not null,
  requiere_autorizacion_especial   boolean not null default false,
  saldo_abierto_al_solicitar       numeric(12,2) not null default 0,
  autorizacion_especial_por        uuid references public.perfiles(id),
  autorizacion_especial_en         timestamptz,
  autorizacion_especial_motivo     text,
  estado                           text not null default 'en_revision'
                                     check (estado in ('en_revision', 'aceptado', 'no_aceptado', 'aceptado_monto_menor')),
  monto_aprobado                   numeric(12,2),
  nivel_aprobado                   text check (nivel_aprobado in ('C', 'B', 'A')),
  plazo_aprobado                   integer,
  decidido_por                     uuid references public.perfiles(id),
  decidido_en                      timestamptz,
  notas_para_vendedor              text,
  creado_en                        timestamptz not null default now()
);

create or replace function public.trg_credito() returns trigger
language plpgsql security definer set search_path = '' as $$
declare s public.solicitudes; v_tp text; v_falt text[];
begin
  if tg_op = 'INSERT' then
    select * into s from public.solicitudes where id = new.solicitud_id;
    if not s.con_credito then raise exception 'La solicitud no pide crédito.'; end if;
    new.cliente_id := s.cliente_id;
    new.monto_financiado := s.monto_financiado;                -- R2: total − anticipo
    new.nivel := public.nivel_credito(s.monto_financiado);     -- R4: solo la función decide
    if new.nivel = 'contado' then
      raise exception 'Financiado $% ≤ $10,000.00: es contado, no nace crédito.', s.monto_financiado;
    end if;
    new.plazo_dias := public.plazo_nivel(new.nivel);
    new.saldo_abierto_al_solicitar := public.saldo_abierto_cliente(s.cliente_id);
    new.requiere_autorizacion_especial := new.saldo_abierto_al_solicitar > 0;   -- R3
    new.estado := 'en_revision';
    new.autorizacion_especial_por := null; new.autorizacion_especial_en := null; new.autorizacion_especial_motivo := null;
    new.decidido_por := null; new.decidido_en := null; new.monto_aprobado := null;
    return new;
  end if;

  -- UPDATE
  if (new.solicitud_id, new.cliente_id, new.monto_financiado, new.nivel, new.plazo_dias,
      new.requiere_autorizacion_especial, new.saldo_abierto_al_solicitar)
     is distinct from
     (old.solicitud_id, old.cliente_id, old.monto_financiado, old.nivel, old.plazo_dias,
      old.requiere_autorizacion_especial, old.saldo_abierto_al_solicitar) then
    raise exception 'Monto, nivel y plazo los calcula la base; no se editan.';
  end if;

  -- R3: autorización especial
  if (new.autorizacion_especial_motivo, new.autorizacion_especial_por)
     is distinct from (old.autorizacion_especial_motivo, old.autorizacion_especial_por) then
    if not public.tiene_rol('cobranza', 'director') then
      raise exception 'Solo Cobranza o Director pueden dar la autorización especial.';
    end if;
    if old.autorizacion_especial_por is not null then raise exception 'La autorización especial ya se dio.'; end if;
    if not old.requiere_autorizacion_especial then raise exception 'Esta solicitud no requiere autorización especial.'; end if;
    if coalesce(trim(new.autorizacion_especial_motivo), '') = '' then
      raise exception 'La autorización especial requiere motivo.';
    end if;
    new.autorizacion_especial_por := auth.uid();
    new.autorizacion_especial_en := now();
    perform public._bitacora('autorizacion_especial', 'creditos', new.id::text, new.autorizacion_especial_motivo,
      jsonb_build_object('solicitud_id', new.solicitud_id, 'saldo_abierto', new.saldo_abierto_al_solicitar,
                         'monto_financiado', new.monto_financiado));
  end if;

  -- Decisión de crédito
  if new.estado <> old.estado then
    if not public.tiene_rol('cobranza', 'director') then
      raise exception 'Solo Cobranza o Director deciden créditos.';
    end if;
    if old.estado <> 'en_revision' then raise exception 'El crédito ya fue decidido.'; end if;
    if new.estado in ('aceptado', 'aceptado_monto_menor') then
      if new.requiere_autorizacion_especial and new.autorizacion_especial_por is null then
        raise exception 'Requiere autorización especial (cliente con saldo abierto de $%) antes de aceptarse.',
          new.saldo_abierto_al_solicitar;
      end if;
      select c.tipo_persona into v_tp from public.clientes c where c.id = new.cliente_id;
      select array_agg(x) into v_falt from unnest(case v_tp
          when 'PF' then array['ine_frente','ine_reverso','constancia_fiscal','comprobante_domicilio']
          when 'PM' then array['ine_frente','ine_reverso','constancia_fiscal','comprobante_domicilio','acta_constitutiva']
          else array['tipo_persona'] end) x
       where not exists (select 1 from public.cliente_documentos d
                          where d.cliente_id = new.cliente_id and d.vigente and d.tipo::text = x);
      if v_falt is not null then
        raise exception 'Papelería incompleta: falta %.', array_to_string(v_falt, ', ');
      end if;
      if new.estado = 'aceptado' then
        new.monto_aprobado := new.monto_financiado;
      elsif new.monto_aprobado is null or new.monto_aprobado >= new.monto_financiado
            or public.nivel_credito(new.monto_aprobado) = 'contado' then
        raise exception 'Monto menor inválido: debe ser menor a $% y mayor a $10,000.00.', new.monto_financiado;
      end if;
      new.nivel_aprobado := public.nivel_credito(new.monto_aprobado);
      new.plazo_aprobado := public.plazo_nivel(new.nivel_aprobado);
    else
      new.monto_aprobado := null; new.nivel_aprobado := null; new.plazo_aprobado := null;
    end if;
    new.decidido_por := auth.uid();
    new.decidido_en := now();
    perform public._bitacora('decision_credito', 'creditos', new.id::text, new.notas_para_vendedor,
      jsonb_build_object('estado', new.estado, 'monto_financiado', new.monto_financiado,
                         'monto_aprobado', new.monto_aprobado, 'nivel', new.nivel_aprobado));
  elsif (new.monto_aprobado, new.nivel_aprobado, new.plazo_aprobado, new.decidido_por, new.decidido_en)
        is distinct from (old.monto_aprobado, old.nivel_aprobado, old.plazo_aprobado, old.decidido_por, old.decidido_en) then
    raise exception 'La decisión de crédito no se edita.';
  end if;
  return new;
end $$;
create trigger credito before insert or update on public.creditos
  for each row execute function public.trg_credito();

-- «Re-utilizar»: solo Cobranza o Director, sobre la misma solicitud, cuando el consumo supera lo autorizado.
create table public.reutilizaciones (
  id                       bigint generated always as identity primary key,
  solicitud_id             bigint not null references public.solicitudes(id),
  monto_autorizado_previo  numeric(12,2) not null,
  monto_consumo            numeric(12,2) not null,
  motivo                   text not null check (length(trim(motivo)) > 0),
  hecho_por                uuid references public.perfiles(id) default auth.uid(),
  hecho_en                 timestamptz not null default now()
);

create or replace function public.trg_reutilizar() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if not public.tiene_rol('cobranza', 'director') then
    raise exception 'Solo Cobranza o Director pueden usar «Re-utilizar».';
  end if;
  new.hecho_por := auth.uid(); new.hecho_en := now();
  perform public._bitacora('reutilizar', 'solicitudes', new.solicitud_id::text, new.motivo,
    jsonb_build_object('monto_autorizado_previo', new.monto_autorizado_previo, 'monto_consumo', new.monto_consumo));
  return new;
end $$;
create trigger reutilizar before insert on public.reutilizaciones
  for each row execute function public.trg_reutilizar();
create trigger reutilizaciones_inmutables before update or delete on public.reutilizaciones
  for each row execute function public.trg_inmutable();
