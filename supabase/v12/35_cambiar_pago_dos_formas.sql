-- =====================================================================
-- 35 · Cambiar la forma de pago de una solicitud pendiente y pagar con dos formas
-- Correr después del 34 (o del 33: no depende del 34). Se puede correr dos veces.
--   · Mientras la solicitud está pendiente, su vendedora (o dirección) cambia cómo se paga:
--     contado, contado a 15 días o crédito (crédito solo en factura; la remisión sigue sin crédito).
--     Quien la acepta o autoriza es el mismo de siempre: Cobranza lo de contado, dirección lo financiado.
--   · Una solicitud puede llevar dos formas de pago (p. ej. parte en efectivo y parte en transferencia).
--     Se guarda el importe de la segunda; la primera es el resto del total.
--   · Cada cambio queda en bitácora con lo que había antes y lo que quedó.
-- =====================================================================

alter table public.solicitudes add column if not exists forma_pago_2 text;
alter table public.solicitudes add column if not exists monto_forma_2 numeric(12,2);
alter table public.solicitudes add column if not exists pago_modificado_en timestamptz;
alter table public.solicitudes drop constraint if exists sol_forma_pago_2;
alter table public.solicitudes add constraint sol_forma_pago_2 check (
  (forma_pago_2 is null and monto_forma_2 is null)
  or (forma_pago_2 is not null and forma_pago is not null and forma_pago_2 <> forma_pago and (monto_forma_2 is null or monto_forma_2 > 0)));

-- Agrega 'cambio_pago' a las acciones de bitácora conservando las que ya haya (sin importar qué script corrió antes).
do $$
declare v_acc text[];
begin
  select array_agg(distinct m[1]) into v_acc
    from pg_constraint c, regexp_matches(pg_get_constraintdef(c.oid), '''([a-z0-9_]+)''', 'g') m
   where c.conrelid = 'public.bitacora'::regclass and c.conname = 'bitacora_accion_check';
  if v_acc is null then raise exception 'No se encontró bitacora_accion_check: corre antes los scripts anteriores.'; end if;
  if not 'cambio_pago' = any (v_acc) then
    alter table public.bitacora drop constraint bitacora_accion_check;
    execute 'alter table public.bitacora add constraint bitacora_accion_check check (accion in ('
      || (select string_agg(quote_literal(x), ', ' order by x) from unnest(v_acc || 'cambio_pago'::text) x) || '))';
  end if;
end $$;

-- Valida y guarda las formas de pago. El importe por forma solo aplica a venta directa de contado:
-- en cirugía el total es estimado y en crédito el saldo se paga con abonos en Cobranza.
create or replace function public._poner_formas_pago(p_id bigint, p_forma text, p_forma_2 text, p_monto_2 numeric)
returns void language plpgsql security definer set search_path = '' as $$
declare s public.solicitudes; v_1 text := nullif(trim(p_forma), ''); v_2 text := nullif(trim(p_forma_2), ''); v_m numeric := round(p_monto_2, 2);
begin
  select * into s from public.solicitudes where id = p_id;
  if v_2 is null then
    v_m := null;
  else
    if v_1 is null then raise exception 'Elige la primera forma de pago.'; end if;
    if v_1 = v_2 then raise exception 'Las dos formas de pago deben ser distintas.'; end if;
    if s.con_credito or s.flujo <> 'venta_directa' then v_m := null; end if;
    if v_m is not null and (v_m <= 0 or v_m >= s.total) then
      raise exception 'El importe de la segunda forma de pago debe ser mayor a $0 y menor al total ($%).', s.total;
    end if;
  end if;
  update public.solicitudes set forma_pago = v_1, forma_pago_2 = v_2, monto_forma_2 = v_m where id = p_id;
end $$;
revoke all on function public._poner_formas_pago(bigint, text, text, numeric) from public, anon, authenticated;

-- La usa «Nueva solicitud» al guardar un pedido con dos formas de pago.
create or replace function public.guardar_formas_pago(p_id bigint, p_forma_pago text, p_forma_pago_2 text, p_monto_forma_2 numeric default null)
returns public.solicitudes language plpgsql security definer set search_path = '' as $$
declare s public.solicitudes;
begin
  select * into s from public.solicitudes where id = p_id for update;
  if not found then raise exception 'Solicitud no encontrada.'; end if;
  if s.vendedor_id is distinct from auth.uid() and not public.es_direccion() then
    raise exception 'Solo la vendedora del pedido (o dirección) pone las formas de pago.';
  end if;
  if s.estado <> 'pendiente' then raise exception 'El pedido ya está %.', s.estado; end if;
  if s.forma_pago_2 is not null then raise exception 'Ya tiene dos formas de pago: usa «Cambiar forma de pago».'; end if;
  perform public._poner_formas_pago(p_id, p_forma_pago, p_forma_pago_2, p_monto_forma_2);
  select * into s from public.solicitudes where id = p_id;
  return s;
end $$;
revoke all on function public.guardar_formas_pago(bigint, text, text, numeric) from public, anon;
grant execute on function public.guardar_formas_pago(bigint, text, text, numeric) to authenticated;

-- p_modo: contado | 15_dias | credito
create or replace function public.cambiar_pago_solicitud(p_id bigint, p_modo text, p_metodo_pago text, p_forma_pago text,
  p_forma_pago_2 text default null, p_monto_forma_2 numeric default null, p_anticipo numeric default 0)
returns public.solicitudes language plpgsql security definer set search_path = '' as $$
declare s public.solicitudes; v_antes public.solicitudes; cr public.creditos; v_ant numeric := coalesce(round(p_anticipo, 2), 0);
begin
  select * into s from public.solicitudes where id = p_id for update;
  if not found then raise exception 'Solicitud no encontrada.'; end if;
  if s.vendedor_id is distinct from auth.uid() and not public.es_direccion() then
    raise exception 'Solo la vendedora del pedido (o dirección) cambia la forma de pago.';
  end if;
  if s.estado <> 'pendiente' then raise exception 'El pedido ya está %: la forma de pago solo se cambia mientras está pendiente.', s.estado; end if;
  if p_modo is null or p_modo not in ('contado', '15_dias', 'credito') then raise exception 'Elige contado, contado a 15 días o crédito.'; end if;
  v_antes := s;
  select * into cr from public.creditos where solicitud_id = p_id for update;
  if cr.id is null and s.creado_en + interval '7 days' < now() then
    raise exception 'Pasó la semana sin pago: % ya venció y hay que volver a subir la cotización.', s.folio;
  end if;

  if p_modo = 'credito' then
    if s.tipo <> 'factura' then raise exception 'La remisión es solo de contado (con opción a 15 días). Para crédito se necesita factura.'; end if;
    if not public.cliente_tiene_datos_fiscales(s.cliente_id) then
      raise exception 'Para factura o financiamiento el cliente necesita RFC válido y dirección fiscal.';
    end if;
    if v_ant < 0 then raise exception 'El anticipo no puede ser negativo.'; end if;
    if v_ant >= s.total then raise exception 'El anticipo ($%) cubre el total ($%): es una venta de contado.', v_ant, s.total; end if;
    if not s.con_credito or v_ant <> s.anticipo then
      if cr.id is not null and cr.estado <> 'en_revision' then
        raise exception 'El crédito de % ya se decidió: su anticipo no se cambia aquí.', s.folio;
      end if;
      delete from public.creditos where solicitud_id = p_id;      -- se vuelve a pedir con el financiado nuevo
      update public.solicitudes set con_credito = true, con_anticipo = v_ant > 0, anticipo = v_ant, pago_15_dias = false
       where id = p_id returning * into s;
      if public.nivel_credito(s.monto_financiado) <> 'contado' then
        insert into public.creditos (solicitud_id) values (p_id);  -- nivel, plazo y R3 los pone la base
      elsif cr.id is not null then
        update public.solicitudes set creado_en = now() where id = p_id;
      end if;
    end if;
  else
    delete from public.creditos where solicitud_id = p_id;
    update public.solicitudes set con_credito = false, con_anticipo = false, anticipo = 0, pago_15_dias = (p_modo = '15_dias'),
           -- Al pasar de crédito a contado empieza su semana para pagar (la fecha del pedido no cambia).
           creado_en = case when cr.id is not null then now() else creado_en end
     where id = p_id;
  end if;

  update public.solicitudes set metodo_pago = case when s.tipo = 'remision' then 'Contado' else nullif(trim(p_metodo_pago), '') end,
         pago_modificado_en = now() where id = p_id;
  perform public._poner_formas_pago(p_id, p_forma_pago, p_forma_pago_2, p_monto_forma_2);
  select * into s from public.solicitudes where id = p_id;
  perform public._bitacora('cambio_pago', 'solicitudes', p_id::text, 'Cambio de forma de pago', jsonb_build_object('folio', s.folio,
    'antes', jsonb_build_object('credito', v_antes.con_credito, 'anticipo', v_antes.anticipo, '15_dias', v_antes.pago_15_dias, 'metodo', v_antes.metodo_pago,
                                'forma', v_antes.forma_pago, 'forma_2', v_antes.forma_pago_2, 'monto_2', v_antes.monto_forma_2, 'creado_en', v_antes.creado_en),
    'despues', jsonb_build_object('credito', s.con_credito, 'anticipo', s.anticipo, '15_dias', s.pago_15_dias, 'metodo', s.metodo_pago,
                                  'forma', s.forma_pago, 'forma_2', s.forma_pago_2, 'monto_2', s.monto_forma_2),
    'credito_anterior', case when cr.id is not null then to_jsonb(cr) end));
  return s;
end $$;
revoke all on function public.cambiar_pago_solicitud(bigint, text, text, text, text, numeric, numeric) from public, anon;
grant execute on function public.cambiar_pago_solicitud(bigint, text, text, text, text, numeric, numeric) to authenticated;
