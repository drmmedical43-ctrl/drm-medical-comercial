-- =====================================================================
-- DRM Medical v12 · Script 12 · Fase 4: crédito y cobranza
--   «Créditos nuevos» (decisión, autorización especial R3, aviso al vendedor),
--   crédito aceptado por monto menor (más anticipo o recorte), saldo a favor,
--   restructura de plazo, «Re-utilizar», historial y recomendación, KPI de cobranza.
-- Correr después de los scripts 01–11. Se puede volver a correr completo sin error.
-- =====================================================================

-- ---------------------------------------------------------------------
-- 1) Ajustes de tablas
-- ---------------------------------------------------------------------
-- Aviso al vendedor («Flujo de trabajo») y cómo se cubrió un crédito aceptado por monto menor
alter table public.creditos
  add column if not exists aviso_importante  boolean not null default false,
  add column if not exists vendedor_visto_en timestamptz,
  add column if not exists financiado_final  numeric(12,2),
  add column if not exists nivel_final       text,
  add column if not exists plazo_final       integer,
  add column if not exists ajuste_forma      text,
  add column if not exists ajuste_por        uuid references public.perfiles(id),
  add column if not exists ajuste_en         timestamptz;
alter table public.creditos drop constraint if exists credito_ajuste_forma;
alter table public.creditos add constraint credito_ajuste_forma
  check (ajuste_forma is null or ajuste_forma in ('anticipo', 'recorte', 'anticipo_y_recorte'));

-- Si el anticipo cubre todo el consumo de una cirugía, la cuenta se cierra sin saldo:
-- el anticipo aplicado puede ser igual al total (antes tenía que ser menor).
alter table public.cobranza_cuentas drop constraint if exists cuenta_anticipo;
alter table public.cobranza_cuentas add constraint cuenta_anticipo check (anticipo >= 0 and anticipo <= total);

-- Saldo a favor del cliente (sobrante del anticipo). Cómo se usa después está PENDIENTE de definir.
create table if not exists public.saldos_favor (
  id            bigint generated always as identity primary key,
  cliente_id    bigint not null references public.clientes(id),
  solicitud_id  bigint not null unique references public.solicitudes(id),
  monto         numeric(12,2) not null check (monto > 0),
  creado_por    uuid references public.perfiles(id) default auth.uid(),
  creado_en     timestamptz not null default now()
);
alter table public.saldos_favor enable row level security;
drop trigger if exists saldos_favor_inmutables on public.saldos_favor;
create trigger saldos_favor_inmutables before update or delete on public.saldos_favor
  for each row execute function public.trg_inmutable();

-- Bitácora: dos acciones nuevas (cómo se cubrió un monto menor y el saldo a favor)
alter table public.bitacora drop constraint if exists bitacora_accion_check;
alter table public.bitacora add constraint bitacora_accion_check check (accion in (
  'decision_credito', 'autorizacion_especial', 'reutilizar', 'restructura', 'cambio_precio',
  'alta_usuario', 'baja_usuario', 'cambio_usuario', 'regreso_incompleto_renta',
  'cubrir_monto_menor', 'saldo_a_favor'));

-- Restructuras y Re-utilizar se consultan por cuenta / solicitud
create index if not exists restructuras_cuenta_idx on public.cobranza_restructuras (cuenta_id);
create index if not exists reutilizaciones_sol_idx on public.reutilizaciones (solicitud_id);

-- ---------------------------------------------------------------------
-- 2) Vista de cobranza: fecha de liquidación real (pago de liquidación, o la A8 si el
--    anticipo cubrió todo) y nombre del vendedor para el Excel de deudores.
-- ---------------------------------------------------------------------
create or replace view public.v_cobranza_cuentas with (security_invoker = true) as
with p as (
  select cuenta_id, sum(monto) as pagado, count(*) as num_pagos, max(fecha) as ultimo_pago,
         max(fecha) filter (where tipo = 'liquidacion') as fecha_liquidacion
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
         p.ultimo_pago, p.fecha_liquidacion,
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
       case when b.saldo = 0 then coalesce(b.fecha_liquidacion, b.ultimo_pago, b.fecha_inicio) end as liquidada_en,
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
       b.provisional, b.creado_en,
       (select pf.nombre from public.perfiles pf where pf.id = b.vendedor_id)       as vendedor
  from b;

-- ---------------------------------------------------------------------
-- 3) «Créditos nuevos»: decidir y autorización especial (solo Cobranza o Director).
--    Las reglas viven en el trigger trg_credito (script 06); estas funciones son el único camino.
-- ---------------------------------------------------------------------
create or replace function public.autorizar_especial(p_credito bigint, p_motivo text)
returns public.creditos language plpgsql security definer set search_path = '' as $$
declare v public.creditos;
begin
  update public.creditos set autorizacion_especial_motivo = p_motivo, autorizacion_especial_por = auth.uid()
   where id = p_credito returning * into v;
  if not found then raise exception 'Crédito no encontrado.'; end if;
  return v;
end $$;

-- p_estado: aceptado | no_aceptado | aceptado_monto_menor. p_monto solo para monto menor.
-- p_aviso_importante: la respuesta aparece en «Flujo de trabajo» del vendedor aunque sea «aceptado».
create or replace function public.decidir_credito(p_credito bigint, p_estado text, p_monto numeric,
                                                  p_notas text, p_aviso_importante boolean default false)
returns public.creditos language plpgsql security definer set search_path = '' as $$
declare v public.creditos;
begin
  if p_estado not in ('aceptado', 'no_aceptado', 'aceptado_monto_menor') then
    raise exception 'Respuesta inválida: aceptado, no aceptado o aceptado por monto menor.';
  end if;
  if p_estado in ('no_aceptado', 'aceptado_monto_menor') and coalesce(trim(p_notas), '') = '' then
    raise exception 'Escribe una nota para el vendedor (qué falta o por qué).';
  end if;
  update public.creditos
     set estado = p_estado,
         monto_aprobado = case when p_estado = 'aceptado_monto_menor' then round(p_monto, 2) end,
         notas_para_vendedor = nullif(trim(p_notas), ''),
         aviso_importante = coalesce(p_aviso_importante, false)
   where id = p_credito returning * into v;
  if not found then raise exception 'Crédito no encontrado.'; end if;
  return v;
end $$;

-- El vendedor marca como visto un aviso de su «Flujo de trabajo».
create or replace function public.marcar_aviso_credito_visto(p_credito bigint)
returns void language plpgsql security definer set search_path = '' as $$
begin
  update public.creditos c set vendedor_visto_en = now()
   where c.id = p_credito and c.estado <> 'en_revision'
     and exists (select 1 from public.solicitudes s where s.id = c.solicitud_id and s.vendedor_id = auth.uid());
  if not found then raise exception 'Aviso no encontrado.'; end if;
end $$;

-- ---------------------------------------------------------------------
-- 4) Crédito aceptado por MONTO MENOR (regla 2026-12-08): la diferencia se cubre con más
--    anticipo; si no, se recorta el pedido. Lo hace el vendedor dueño o dirección, con la
--    solicitud aún pendiente. El financiado que queda debe caber en el monto aprobado.
--    p_anticipo: nuevo anticipo total (null = sin cambio; solo puede subir).
--    p_cantidades: [{solicitud_item_id, cantidad}] solo a la baja; 0 quita el renglón.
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

  v_nivel := public.nivel_credito(s.monto_financiado);   -- R4 sobre el financiado que queda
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
-- 5) AUTORIZAR: ahora acepta el crédito por monto menor una vez cubierta la diferencia.
--    Si el financiado que quedó es ≤ $10,000 es contado (R4): no nace cuenta.
-- ---------------------------------------------------------------------
create or replace function public.autorizar_solicitud(p_id bigint)
returns public.solicitudes language plpgsql security definer set search_path = '' as $$
declare s public.solicitudes; cr public.creditos; d public.documentos_venta; v_plazo integer; v_cuenta boolean;
begin
  if not public.es_direccion() then raise exception 'Solo director o gerente_comercial autorizan solicitudes.'; end if;
  select * into s from public.solicitudes where id = p_id for update;
  if not found then raise exception 'Solicitud no encontrada.'; end if;
  if s.estado <> 'pendiente' then raise exception 'La solicitud ya está %.', s.estado; end if;
  cr := public._credito_de(p_id);
  v_cuenta := false;
  if cr.id is not null then
    if cr.estado = 'en_revision' then
      raise exception 'El crédito de % está en revisión: primero Cobranza o Director lo deciden.', s.folio;
    elsif cr.estado = 'no_aceptado' then
      raise exception 'El crédito no fue aceptado: cancela la solicitud o cámbiala a contado.';
    elsif cr.estado = 'aceptado_monto_menor' and cr.ajuste_en is null then
      raise exception 'Crédito aceptado por $% (menos de lo pedido): primero sube el anticipo o recorta el pedido.', cr.monto_aprobado;
    end if;
    if cr.estado = 'aceptado_monto_menor' then
      v_plazo := cr.plazo_final; v_cuenta := cr.nivel_final <> 'contado';
    else
      v_plazo := cr.plazo_aprobado; v_cuenta := true;
    end if;
  end if;

  if s.flujo = 'venta_directa' then
    insert into public.documentos_venta (tipo, folio, solicitud_id, cliente_id) values (s.tipo, s.folio, s.id, s.cliente_id)
    returning * into d;
    insert into public.documento_venta_items (documento_id, solicitud_item_id, producto_codigo, cantidad)
    select d.id, si.id, si.producto_codigo, si.cantidad from public.solicitud_items si where si.solicitud_id = s.id order by si.id;
    select * into d from public.documentos_venta where id = d.id;
    if v_cuenta then
      insert into public.cobranza_cuentas (origen, solicitud_id, documento_id, cliente_id, total, anticipo, plazo_dias)
      values ('venta', s.id, d.id, s.cliente_id, d.total, s.anticipo, v_plazo);
    end if;
  elsif v_cuenta then
    insert into public.cobranza_cuentas (origen, solicitud_id, cliente_id, total, anticipo, plazo_dias, provisional)
    values ('venta', s.id, s.cliente_id, s.total, s.anticipo, v_plazo, true);
  end if;

  update public.solicitudes set estado = 'autorizada', autorizada_por = auth.uid(), autorizada_en = now()
   where id = p_id returning * into s;
  return s;
end $$;

-- ---------------------------------------------------------------------
-- 6) «Re-utilizar» (solo Cobranza o Director, misma solicitud): autoriza el consumo real
--    cuando supera lo autorizado. El monto lo calcula la base con el consumo registrado.
-- ---------------------------------------------------------------------
create or replace function public.reutilizar(p_solicitud bigint, p_motivo text)
returns public.reutilizaciones language plpgsql security definer set search_path = '' as $$
declare s public.solicitudes; cr public.creditos; v_sub numeric; v_consumo numeric; v_previo numeric; v public.reutilizaciones;
begin
  if not public.tiene_rol('cobranza', 'director') then
    raise exception 'Solo Cobranza o Director pueden usar «Re-utilizar».';
  end if;
  select * into s from public.solicitudes where id = p_solicitud for update;
  if not found then raise exception 'Solicitud no encontrada.'; end if;
  if s.estado <> 'consumo_registrado' then raise exception '«Re-utilizar» aplica con el consumo ya registrado (está %).', s.estado; end if;
  cr := public._credito_de(p_solicitud);
  if cr.id is null then raise exception 'La solicitud no tiene crédito.'; end if;
  select coalesce(sum(cantidad_consumida * precio_unitario), 0) into v_sub
    from public.solicitud_items where solicitud_id = p_solicitud;
  v_consumo := v_sub + public.iva_de(v_sub);
  v_previo := coalesce((select max(monto_consumo) from public.reutilizaciones where solicitud_id = p_solicitud),
                       coalesce(cr.monto_aprobado, 0) + s.anticipo);
  if v_consumo <= v_previo then
    raise exception 'El consumo ($%) no supera lo autorizado ($%): no hace falta «Re-utilizar».', v_consumo, v_previo;
  end if;
  insert into public.reutilizaciones (solicitud_id, monto_autorizado_previo, monto_consumo, motivo)
  values (p_solicitud, v_previo, v_consumo, p_motivo) returning * into v;   -- el trigger escribe la bitácora
  return v;
end $$;

-- ---------------------------------------------------------------------
-- 7) A8: si el anticipo cubre todo el consumo, la cuenta se cierra sin saldo y el sobrante
--    queda como saldo a favor del cliente (regla 2026-12-08).
-- ---------------------------------------------------------------------
create or replace function public.generar_a8(p_id bigint)
returns public.documentos_venta language plpgsql security definer set search_path = '' as $$
declare s public.solicitudes; d public.documentos_venta; cr public.creditos; v_autorizado numeric; v_favor numeric;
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
    update public.cobranza_cuentas
       set total = d.total, anticipo = least(s.anticipo, d.total), documento_id = d.id,
           provisional = false, fecha_inicio = public.hoy_mx()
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

-- ---------------------------------------------------------------------
-- 8) Restructurar plazo (solo Cobranza o Director, con motivo e historial). Reglas en trg_restructura.
-- ---------------------------------------------------------------------
create or replace function public.restructurar_plazo(p_cuenta bigint, p_plazo_nuevo integer, p_motivo text)
returns public.cobranza_restructuras language plpgsql security definer set search_path = '' as $$
declare v public.cobranza_restructuras;
begin
  if not public.tiene_rol('cobranza', 'director') then
    raise exception 'Solo Cobranza o Director pueden restructurar un plazo.';
  end if;
  if coalesce(trim(p_motivo), '') = '' then raise exception 'El motivo de la restructura es obligatorio.'; end if;
  if p_plazo_nuevo is null or p_plazo_nuevo <= 0 then raise exception 'El plazo nuevo debe ser mayor a 0 días.'; end if;
  if not exists (select 1 from public.cobranza_cuentas where id = p_cuenta) then raise exception 'Cuenta no encontrada.'; end if;
  if exists (select 1 from public.v_cobranza_cuentas where id = p_cuenta and saldo = 0) then
    raise exception 'La cuenta ya está liquidada.';
  end if;
  insert into public.cobranza_restructuras (cuenta_id, plazo_anterior, plazo_nuevo, motivo)
  values (p_cuenta, 0, p_plazo_nuevo, p_motivo) returning * into v;
  return v;
end $$;

-- ---------------------------------------------------------------------
-- 9) CONTPAQi: capturan dirección y gerente_comercial (regla 2026-12-08).
-- ---------------------------------------------------------------------
create or replace function public.capturar_contpaqi(p_documento bigint, p_folio text, p_uuid text)
returns public.documentos_venta language plpgsql security definer set search_path = '' as $$
declare d public.documentos_venta;
begin
  if not public.es_direccion() then raise exception 'Solo dirección o gerente_comercial capturan CONTPAQi.'; end if;
  update public.documentos_venta set contpaqi_folio = nullif(trim(p_folio), ''), contpaqi_uuid = nullif(lower(trim(p_uuid)), '')
   where id = p_documento returning * into d;
  if not found then raise exception 'Documento no encontrado.'; end if;
  return d;
end $$;

-- ---------------------------------------------------------------------
-- 10) Historial y recomendación de crédito: SOLO con cuentas realmente liquidadas.
--     Un crédito abierto (p. ej. $69,600 con $0 pagados) no cuenta como historial.
--     Criterio (propuesta, por confirmar con DRM):
--       precaución   = tiene saldo abierto vencido, o tiene saldo abierto y ninguna cuenta liquidada
--       favorable    = al menos una liquidada, todas a tiempo y nada vencido
--       revisar      = hay liquidadas pero alguna se pagó tarde
--       sin historial = ninguna liquidada y nada abierto
-- ---------------------------------------------------------------------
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
    'saldo_a_favor', coalesce((select sum(monto) from public.saldos_favor where cliente_id = p_cliente), 0));
end $$;

-- ---------------------------------------------------------------------
-- 11) KPI de cobranza para un periodo (la app manda Día / Semana / Mes / Personalizado como fechas).
--     «Clientes que liquidaron» cuenta solo al liquidar; antes, lo pagado suma en «cobrado».
--     Las cuentas provisionales (cirugía antes de la A8) no entran.
-- ---------------------------------------------------------------------
create or replace function public.kpi_cobranza(p_desde date, p_hasta date)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v jsonb;
begin
  if not public.tiene_rol('director', 'gerente_comercial', 'cobranza') then raise exception 'Sin acceso a los KPI de cobranza.'; end if;
  if p_desde is null or p_hasta is null or p_hasta < p_desde then raise exception 'Periodo inválido.'; end if;
  select jsonb_build_object(
    'desde', p_desde, 'hasta', p_hasta,
    'cobrado', coalesce((select sum(p.monto) from public.cobranza_pagos p
                          where p.fecha between p_desde and p_hasta), 0),
    'num_pagos', (select count(*) from public.cobranza_pagos p where p.fecha between p_desde and p_hasta),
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
-- 12) Permisos: crédito, pagos, restructuras y Re-utilizar solo por funciones.
-- ---------------------------------------------------------------------
revoke insert, update on public.creditos from authenticated;
revoke insert on public.cobranza_pagos, public.cobranza_restructuras, public.reutilizaciones from authenticated;

grant select on public.saldos_favor to authenticated;
drop policy if exists sf_sel on public.saldos_favor;
create policy sf_sel on public.saldos_favor for select to authenticated
  using (public.tiene_rol('director', 'gerente_comercial', 'cobranza')
         or exists (select 1 from public.solicitudes s where s.id = solicitud_id and s.vendedor_id = auth.uid()));

grant execute on function
  public.autorizar_especial(bigint, text), public.decidir_credito(bigint, text, numeric, text, boolean),
  public.marcar_aviso_credito_visto(bigint), public.cubrir_monto_menor(bigint, numeric, jsonb, text),
  public.autorizar_solicitud(bigint), public.reutilizar(bigint, text), public.generar_a8(bigint),
  public.restructurar_plazo(bigint, integer, text), public.capturar_contpaqi(bigint, text, text),
  public.historial_credito_cliente(bigint), public.kpi_cobranza(date, date)
to authenticated;
grant select on public.v_cobranza_cuentas to authenticated;
