-- =====================================================================
-- DRM Medical v12 · Script 13 · Ajustes de la Fase 4 (respuestas del 2026-12-09)
--  1) Saldo a favor: el CLIENTE decide si se aplica a otra cuenta suya o se le devuelve;
--     COBRANZA (o Director) lo autoriza y registra. Queda historial y bitácora.
--  2) Crédito aceptado por monto menor: si al subir el anticipo el financiado baja a
--     $10,000 o menos, la cuenta se abre igual con el nivel mínimo C (30 días).
--  3) A8: el plazo de la cuenta se recalcula con R4 sobre lo financiado real
--     (consumo − anticipo), con mínimo C.
-- Correr después del 12. Se puede volver a correr completo sin error.
-- =====================================================================

-- ---------------------------------------------------------------------
-- 1) Saldo a favor: movimientos (aplicación a una cuenta o devolución)
-- ---------------------------------------------------------------------
alter table public.cobranza_pagos add column if not exists origen text not null default 'pago';
alter table public.cobranza_pagos drop constraint if exists pago_origen;
alter table public.cobranza_pagos add constraint pago_origen check (origen in ('pago', 'saldo_favor'));

create table if not exists public.saldo_favor_movimientos (
  id                bigint generated always as identity primary key,
  saldo_favor_id    bigint not null references public.saldos_favor(id),
  tipo              text not null check (tipo in ('aplicacion', 'devolucion')),
  monto             numeric(12,2) not null check (monto > 0),
  cuenta_id         bigint references public.cobranza_cuentas(id),
  pago_id           bigint references public.cobranza_pagos(id),
  decision_cliente  text not null check (length(trim(decision_cliente)) > 0),
  autorizado_por    uuid references public.perfiles(id) default auth.uid(),
  autorizado_en     timestamptz not null default now(),
  constraint mov_cuenta check ((tipo = 'aplicacion') = (cuenta_id is not null))
);
alter table public.saldo_favor_movimientos enable row level security;
drop trigger if exists saldo_favor_mov_inmutables on public.saldo_favor_movimientos;
create trigger saldo_favor_mov_inmutables before update or delete on public.saldo_favor_movimientos
  for each row execute function public.trg_inmutable();

alter table public.bitacora drop constraint if exists bitacora_accion_check;
alter table public.bitacora add constraint bitacora_accion_check check (accion in (
  'decision_credito', 'autorizacion_especial', 'reutilizar', 'restructura', 'cambio_precio',
  'alta_usuario', 'baja_usuario', 'cambio_usuario', 'regreso_incompleto_renta',
  'cubrir_monto_menor', 'saldo_a_favor', 'uso_saldo_favor'));

create or replace view public.v_saldos_favor with (security_invoker = true) as
select f.id, f.cliente_id, c.nombre as cliente, f.solicitud_id, s.folio, s.vendedor_id, f.monto, f.creado_en,
       coalesce(sum(m.monto) filter (where m.tipo = 'aplicacion'), 0) as aplicado,
       coalesce(sum(m.monto) filter (where m.tipo = 'devolucion'), 0) as devuelto,
       f.monto - coalesce(sum(m.monto), 0)                             as disponible
  from public.saldos_favor f
  join public.clientes c on c.id = f.cliente_id
  join public.solicitudes s on s.id = f.solicitud_id
  left join public.saldo_favor_movimientos m on m.saldo_favor_id = f.id
 group by f.id, c.nombre, s.folio, s.vendedor_id;

-- p_tipo: aplicacion (a otra cuenta del mismo cliente; entra como pago con origen «saldo_favor»)
--         devolucion (se le regresa al cliente).
-- p_decision_cliente: qué pidió el cliente (obligatorio). Solo Cobranza o Director autorizan.
create or replace function public.usar_saldo_favor(p_saldo_favor bigint, p_tipo text, p_monto numeric,
                                                   p_cuenta bigint, p_decision_cliente text)
returns public.saldo_favor_movimientos language plpgsql security definer set search_path = '' as $$
declare f public.saldos_favor; v_disp numeric; v_saldo numeric; c public.cobranza_cuentas;
        p public.cobranza_pagos; v public.saldo_favor_movimientos;
begin
  if not public.tiene_rol('cobranza', 'director') then
    raise exception 'Solo Cobranza o Director autorizan el uso del saldo a favor.';
  end if;
  if coalesce(trim(p_decision_cliente), '') = '' then raise exception 'Anota qué decidió el cliente.'; end if;
  if p_tipo not in ('aplicacion', 'devolucion') then raise exception 'Elige aplicar a una cuenta o devolver.'; end if;
  select * into f from public.saldos_favor where id = p_saldo_favor for update;
  if not found then raise exception 'Saldo a favor no encontrado.'; end if;
  select f.monto - coalesce(sum(monto), 0) into v_disp from public.saldo_favor_movimientos where saldo_favor_id = f.id;
  if coalesce(p_monto, 0) <= 0 or round(p_monto, 2) > v_disp then
    raise exception 'El monto debe ser mayor a $0 y no pasar del saldo a favor disponible ($%).', v_disp;
  end if;

  if p_tipo = 'aplicacion' then
    select * into c from public.cobranza_cuentas where id = p_cuenta for update;
    if not found or c.cliente_id <> f.cliente_id then raise exception 'La cuenta debe ser del mismo cliente.'; end if;
    select saldo into v_saldo from public.v_cobranza_cuentas where id = c.id;
    if c.provisional then raise exception 'La cuenta es provisional (cirugía): espera a la A8.'; end if;
    if v_saldo <= 0 then raise exception 'La cuenta ya está liquidada.'; end if;
    if round(p_monto, 2) > v_saldo then raise exception 'El monto ($%) pasa del saldo de la cuenta ($%).', round(p_monto, 2), v_saldo; end if;
    insert into public.cobranza_pagos (cuenta_id, tipo, monto, origen)
    values (c.id, case when round(p_monto, 2) = v_saldo then 'liquidacion' else 'abono' end, round(p_monto, 2), 'saldo_favor')
    returning * into p;
  end if;

  insert into public.saldo_favor_movimientos (saldo_favor_id, tipo, monto, cuenta_id, pago_id, decision_cliente)
  values (f.id, p_tipo, round(p_monto, 2), case when p_tipo = 'aplicacion' then p_cuenta end, p.id, p_decision_cliente)
  returning * into v;
  perform public._bitacora('uso_saldo_favor', 'saldos_favor', f.id::text, p_decision_cliente,
    jsonb_build_object('tipo', p_tipo, 'monto', round(p_monto, 2), 'cuenta_id', p_cuenta, 'disponible_antes', v_disp));
  return v;
end $$;

-- ---------------------------------------------------------------------
-- 2) Monto menor que baja a $10,000 o menos: la cuenta se abre con nivel C
-- ---------------------------------------------------------------------
create or replace function public.cubrir_monto_menor(p_solicitud bigint, p_anticipo numeric, p_cantidades jsonb, p_motivo text)
returns public.creditos language plpgsql security definer set search_path = '' as $$
declare s public.solicitudes; cr public.creditos; x jsonb; si public.solicitud_items; v_cant int;
        v_sube_anticipo boolean := false; v_recorta boolean := false; v_ant numeric := 0; v_nivel text;
begin
  select * into s from public.solicitudes where id = p_solicitud for update;
  if not found then raise exception 'Solicitud no encontrada.'; end if;
  if not (public.es_direccion() or s.vendedor_id = auth.uid()) then
    raise exception 'Solo el vendedor de la solicitud o dirección ajustan el monto.';
  end if;
  select * into cr from public.creditos where solicitud_id = p_solicitud for update;
  if cr.id is null or cr.estado <> 'aceptado_monto_menor' then
    raise exception 'La solicitud no tiene un crédito aceptado por monto menor.';
  end if;
  if cr.ajuste_en is not null then raise exception 'La diferencia ya se cubrió.'; end if;
  if s.estado <> 'pendiente' then raise exception 'Solo antes de autorizar (está %).', s.estado; end if;
  if coalesce(trim(p_motivo), '') = '' then raise exception 'El motivo es obligatorio.'; end if;
  v_ant := s.anticipo;

  if p_anticipo is not null and round(p_anticipo, 2) <> s.anticipo then
    if round(p_anticipo, 2) < s.anticipo then raise exception 'El anticipo solo puede subir (hoy es $%).', s.anticipo; end if;
    update public.solicitudes set con_anticipo = true, anticipo = round(p_anticipo, 2) where id = p_solicitud;
    v_sube_anticipo := true;
  end if;

  for x in select * from jsonb_array_elements(coalesce(p_cantidades, '[]'::jsonb)) loop
    select * into si from public.solicitud_items
     where id = (x ->> 'solicitud_item_id')::bigint and solicitud_id = p_solicitud;
    if not found then raise exception 'El renglón no es de esta solicitud.'; end if;
    v_cant := (x ->> 'cantidad')::int;
    if v_cant is null or v_cant < 0 or v_cant > si.cantidad then
      raise exception 'Código %: el recorte solo baja la cantidad (hoy %).', si.producto_codigo, si.cantidad;
    end if;
    if v_cant < si.cantidad then
      if v_cant = 0 then delete from public.solicitud_items where id = si.id;
      else update public.solicitud_items set cantidad = v_cant where id = si.id; end if;
      v_recorta := true;
    end if;
  end loop;
  if not exists (select 1 from public.solicitud_items where solicitud_id = p_solicitud) then
    raise exception 'El recorte deja la solicitud sin renglones: mejor cancélala.';
  end if;
  if not v_sube_anticipo and not v_recorta then
    raise exception 'Sube el anticipo o recorta el pedido.';
  end if;

  select * into s from public.solicitudes where id = p_solicitud;
  if s.anticipo >= s.total then
    raise exception 'El anticipo ($%) cubre el total ($%): sería contado. Cancela y captúrala de contado.', s.anticipo, s.total;
  end if;
  if s.monto_financiado > cr.monto_aprobado then
    raise exception 'Aún faltan $%: el financiado ($%) pasa del monto aprobado ($%). Sube más el anticipo o recorta más.',
      s.monto_financiado - cr.monto_aprobado, s.monto_financiado, cr.monto_aprobado;
  end if;

  -- R4 sobre el financiado que queda. Regla 2026-12-09: el crédito ya fue aprobado sobre un total mayor
  -- a $10,000, así que si el financiado baja a $10,000 o menos la cuenta se abre igual con el nivel mínimo C.
  v_nivel := public.nivel_credito(s.monto_financiado);
  if v_nivel = 'contado' then v_nivel := 'C'; end if;
  update public.creditos
     set financiado_final = s.monto_financiado, nivel_final = v_nivel, plazo_final = public.plazo_nivel(v_nivel),
         ajuste_forma = case when v_sube_anticipo and v_recorta then 'anticipo_y_recorte'
                             when v_sube_anticipo then 'anticipo' else 'recorte' end,
         ajuste_por = auth.uid(), ajuste_en = now()
   where id = cr.id returning * into cr;
  perform public._bitacora('cubrir_monto_menor', 'solicitudes', p_solicitud::text, p_motivo,
    jsonb_build_object('monto_aprobado', cr.monto_aprobado, 'anticipo_antes', v_ant, 'anticipo', s.anticipo,
                       'total', s.total, 'financiado', s.monto_financiado, 'nivel', v_nivel, 'forma', cr.ajuste_forma));
  return cr;
end $$;

-- ---------------------------------------------------------------------
-- 3) A8: plazo con R4 sobre lo financiado real (mínimo C). El candado del plazo
--    permite el cambio solo en el paso de provisional a definitiva.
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
  if new.plazo_dias <> old.plazo_dias and pg_trigger_depth() < 2 and not old.provisional then
    raise exception 'El plazo solo cambia con «Restructurar plazo».';
  end if;
  return new;
end $$;

create or replace function public.generar_a8(p_id bigint)
returns public.documentos_venta language plpgsql security definer set search_path = '' as $$
declare s public.solicitudes; d public.documentos_venta; cr public.creditos; v_autorizado numeric; v_favor numeric; v_nivel text;
begin
  if not public.es_direccion() and not public.tiene_rol('cobranza') then
    raise exception 'La A8 la genera dirección o cobranza.';
  end if;
  select * into s from public.solicitudes where id = p_id for update;
  if s.estado <> 'consumo_registrado' then raise exception 'Primero registra el consumo real (está %).', s.estado; end if;
  if not exists (select 1 from public.solicitud_items where solicitud_id = p_id and cantidad_consumida > 0) then
    raise exception 'No hubo consumo: no se factura.';
  end if;

  insert into public.documentos_venta (tipo, folio, solicitud_id, cliente_id) values ('factura', s.folio, s.id, s.cliente_id)
  returning * into d;
  insert into public.documento_venta_items (documento_id, solicitud_item_id, producto_codigo, cantidad)
  select d.id, si.id, si.producto_codigo, si.cantidad_consumida from public.solicitud_items si
   where si.solicitud_id = s.id and si.cantidad_consumida > 0 order by si.id;
  select * into d from public.documentos_venta where id = d.id;

  cr := public._credito_de(p_id);
  if cr.id is not null then
    v_autorizado := coalesce((select max(monto_consumo) from public.reutilizaciones where solicitud_id = p_id),
                             coalesce(cr.monto_aprobado, 0) + s.anticipo);
    if d.total > v_autorizado then
      raise exception 'El consumo ($%) supera lo autorizado ($%): requiere «Re-utilizar» de Cobranza o Director.', d.total, v_autorizado;
    end if;
    -- Plazo con R4 sobre lo financiado REAL (consumo − anticipo), mínimo C (criterio 2026-12-09)
    v_nivel := public.nivel_credito(greatest(d.total - s.anticipo, 0));
    if v_nivel = 'contado' then v_nivel := 'C'; end if;
    update public.cobranza_cuentas
       set total = d.total, anticipo = least(s.anticipo, d.total), documento_id = d.id,
           plazo_dias = public.plazo_nivel(v_nivel), provisional = false, fecha_inicio = public.hoy_mx()
     where solicitud_id = p_id;
  end if;
  v_favor := s.anticipo - d.total;
  if v_favor > 0 then
    insert into public.saldos_favor (cliente_id, solicitud_id, monto) values (s.cliente_id, s.id, v_favor);
    perform public._bitacora('saldo_a_favor', 'solicitudes', s.id::text, 'El anticipo cubrió todo el consumo de la cirugía',
      jsonb_build_object('anticipo', s.anticipo, 'consumo', d.total, 'saldo_a_favor', v_favor));
  end if;
  update public.solicitudes set estado = 'cerrada' where id = p_id;
  return d;
end $$;

-- Historial y KPI: el saldo a favor que se muestra es el disponible, y aplicar saldo a favor
-- no cuenta como «cobrado» (no entra dinero nuevo).
create or replace function public.historial_credito_cliente(p_cliente bigint)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare r record; v_rec text;
begin
  if not public.tiene_rol('director', 'gerente_comercial', 'cobranza') then raise exception 'Sin acceso al historial de crédito.'; end if;
  select count(*) filter (where v.estado = 'liquidada')                                             as liquidadas,
         count(*) filter (where v.estado = 'liquidada' and v.liquidada_en <= v.fecha_vencimiento)    as a_tiempo,
         count(*) filter (where v.estado = 'liquidada' and v.liquidada_en > v.fecha_vencimiento)     as tarde,
         round(avg(v.liquidada_en - v.fecha_inicio) filter (where v.estado = 'liquidada'), 1)        as dias_promedio,
         coalesce(sum(v.total) filter (where v.estado = 'liquidada'), 0)                             as monto_liquidado,
         count(*) filter (where v.saldo > 0 and not v.provisional)                                   as abiertas,
         coalesce(sum(v.saldo) filter (where v.saldo > 0 and not v.provisional), 0)                  as saldo_abierto,
         count(*) filter (where v.alerta_vencida)                                                    as vencidas,
         coalesce(sum(v.saldo) filter (where v.alerta_vencida), 0)                                   as saldo_vencido
    into r
    from public.v_cobranza_cuentas v where v.cliente_id = p_cliente;
  v_rec := case
    when r.vencidas > 0 or (r.saldo_abierto > 0 and r.liquidadas = 0) then 'precaucion'
    when r.liquidadas > 0 and r.tarde = 0 then 'favorable'
    when r.liquidadas > 0 then 'revisar'
    else 'sin_historial' end;
  return jsonb_build_object('liquidadas', r.liquidadas, 'a_tiempo', r.a_tiempo, 'tarde', r.tarde,
    'dias_promedio', r.dias_promedio, 'monto_liquidado', r.monto_liquidado, 'abiertas', r.abiertas,
    'saldo_abierto', r.saldo_abierto, 'vencidas', r.vencidas, 'saldo_vencido', r.saldo_vencido,
    'recomendacion', v_rec,
    'saldo_a_favor', coalesce((select sum(disponible) from public.v_saldos_favor where cliente_id = p_cliente), 0));
end $$;

create or replace function public.kpi_cobranza(p_desde date, p_hasta date)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v jsonb;
begin
  if not public.tiene_rol('director', 'gerente_comercial', 'cobranza') then raise exception 'Sin acceso a los KPI de cobranza.'; end if;
  if p_desde is null or p_hasta is null or p_hasta < p_desde then raise exception 'Periodo inválido.'; end if;
  select jsonb_build_object(
    'desde', p_desde, 'hasta', p_hasta,
    'cobrado', coalesce((select sum(p.monto) from public.cobranza_pagos p
                          where p.origen = 'pago' and p.fecha between p_desde and p_hasta), 0),
    'num_pagos', (select count(*) from public.cobranza_pagos p where p.origen = 'pago' and p.fecha between p_desde and p_hasta),
    'saldo_favor_aplicado', coalesce((select sum(p.monto) from public.cobranza_pagos p
                          where p.origen = 'saldo_favor' and p.fecha between p_desde and p_hasta), 0),
    'anticipos', coalesce((select sum(c.anticipo) from public.cobranza_cuentas c
                            where not c.provisional and c.fecha_inicio between p_desde and p_hasta), 0),
    'cuentas_liquidadas', (select count(*) from public.v_cobranza_cuentas v
                            where v.estado = 'liquidada' and v.liquidada_en between p_desde and p_hasta),
    'clientes_que_liquidaron', (select count(distinct v.cliente_id) from public.v_cobranza_cuentas v
                                 where v.estado = 'liquidada' and v.liquidada_en between p_desde and p_hasta),
    'creditos_nuevos', (select count(*) from public.creditos c
                         where (c.creado_en at time zone 'America/Mazatlan')::date between p_desde and p_hasta),
    'creditos_aceptados', (select count(*) from public.creditos c where c.estado in ('aceptado', 'aceptado_monto_menor')
                            and (c.decidido_en at time zone 'America/Mazatlan')::date between p_desde and p_hasta),
    'creditos_no_aceptados', (select count(*) from public.creditos c where c.estado = 'no_aceptado'
                               and (c.decidido_en at time zone 'America/Mazatlan')::date between p_desde and p_hasta),
    -- Foto al día de hoy (no dependen del periodo)
    'cartera_abierta', coalesce((select sum(saldo) from public.v_cobranza_cuentas where saldo > 0 and not provisional), 0),
    'cuentas_abiertas', (select count(*) from public.v_cobranza_cuentas where saldo > 0 and not provisional),
    'saldo_vencido', coalesce((select sum(saldo) from public.v_cobranza_cuentas where alerta_vencida), 0),
    'por_vencer', (select count(*) from public.v_cobranza_cuentas where alerta_por_vencer),
    'vencidas', (select count(*) from public.v_cobranza_cuentas where alerta_vencida),
    'extremas', (select count(*) from public.v_cobranza_cuentas where alerta_extrema),
    'en_revision', (select count(*) from public.creditos where estado = 'en_revision')
  ) into v;
  return v;
end $$;

-- ---------------------------------------------------------------------
-- 4) Permisos
-- ---------------------------------------------------------------------
grant select on public.saldo_favor_movimientos, public.v_saldos_favor to authenticated;
drop policy if exists sfm_sel on public.saldo_favor_movimientos;
create policy sfm_sel on public.saldo_favor_movimientos for select to authenticated
  using (public.tiene_rol('director', 'gerente_comercial', 'cobranza'));
grant execute on function public.usar_saldo_favor(bigint, text, numeric, bigint, text),
  public.cubrir_monto_menor(bigint, numeric, jsonb, text), public.generar_a8(bigint),
  public.historial_credito_cliente(bigint), public.kpi_cobranza(date, date) to authenticated;
