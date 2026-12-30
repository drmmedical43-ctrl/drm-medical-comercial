-- =====================================================================
-- DRM Medical v12 · Script 39 · Paquetería (envío fuera de la ciudad) en la cotización
-- Pegar en Supabase > SQL Editor > New query > Run. Correr después del 38.
-- Se puede correr más de una vez sin problema (después de este no se vuelven a correr el 04, 09, 12 ni 26).
--
--   Pedido del usuario (2026-12-29): la cotización puede llevar «Paquetería / envío», como en su formato original.
--   · Es el envío fuera de la ciudad, no el transporte local. Es opcional y lo escribe quien cotiza.
--   · Se suma al subtotal y lleva IVA cuando la cotización lleva IVA.
--   · La solicitud, y su factura o remisión, heredan el monto de la cotización y no se edita.
--   · En cirugía programada se cobra completa aunque el consumo sea menor.
-- =====================================================================

alter table public.cotizaciones     add column if not exists paqueteria numeric(12,2) not null default 0 check (paqueteria >= 0);
alter table public.solicitudes      add column if not exists paqueteria numeric(12,2) not null default 0 check (paqueteria >= 0);
alter table public.documentos_venta add column if not exists paqueteria numeric(12,2) not null default 0 check (paqueteria >= 0);

-- 1) Totales = insumos + paquetería (IVA sobre la suma) ----------------------
create or replace function public.trg_cotizacion_recalcula() returns trigger
language plpgsql security definer set search_path = '' as $$
declare v_id bigint := coalesce(new.cotizacion_id, old.cotizacion_id); v_sub numeric; v_con_iva boolean;
begin
  select con_iva into v_con_iva from public.cotizaciones where id = v_id;
  if not found then return null; end if;
  select coalesce(sum(importe), 0) + (select paqueteria from public.cotizaciones where id = v_id) into v_sub
    from public.cotizacion_items where cotizacion_id = v_id;
  update public.cotizaciones
     set subtotal = v_sub,
         iva = case when v_con_iva then public.iva_de(v_sub) else 0 end,
         total = v_sub + case when v_con_iva then public.iva_de(v_sub) else 0 end
   where id = v_id;
  return null;
end $$;

create or replace function public.trg_solicitud_recalcula() returns trigger
language plpgsql security definer set search_path = '' as $$
declare v_id bigint := coalesce(new.solicitud_id, old.solicitud_id); v_sub numeric; v_tipo text;
begin
  select tipo into v_tipo from public.solicitudes where id = v_id;
  if not found then return null; end if;
  select coalesce(sum(importe), 0) + (select paqueteria from public.solicitudes where id = v_id) into v_sub
    from public.solicitud_items where solicitud_id = v_id;
  update public.solicitudes
     set subtotal = v_sub,
         iva = case when v_tipo = 'factura' then public.iva_de(v_sub) else 0 end,
         total = v_sub + case when v_tipo = 'factura' then public.iva_de(v_sub) else 0 end
   where id = v_id;
  return null;
end $$;

create or replace function public.trg_documento_recalcula() returns trigger
language plpgsql security definer set search_path = '' as $$
declare v_id bigint := coalesce(new.documento_id, old.documento_id); v_sub numeric; v_tipo text;
begin
  select tipo into v_tipo from public.documentos_venta where id = v_id;
  if not found then return null; end if;
  select coalesce(sum(importe), 0) + (select paqueteria from public.documentos_venta where id = v_id) into v_sub
    from public.documento_venta_items where documento_id = v_id;
  update public.documentos_venta
     set subtotal = v_sub,
         iva = case when v_tipo = 'factura' then public.iva_de(v_sub) else 0 end,
         total = v_sub + case when v_tipo = 'factura' then public.iva_de(v_sub) else 0 end
   where id = v_id;
  return null;
end $$;

-- 2) La solicitud la toma de su cotización y el documento de su solicitud ----
create or replace function public.trg_hereda_paqueteria() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'UPDATE' then
    if new.paqueteria <> old.paqueteria then raise exception 'La paquetería viene de la cotización: no se edita.'; end if;
    return new;
  end if;
  if tg_table_name = 'solicitudes' then
    new.paqueteria := coalesce((select c.paqueteria from public.cotizaciones c where c.id = new.cotizacion_id), 0);
  else
    new.paqueteria := coalesce((select s.paqueteria from public.solicitudes s where s.id = new.solicitud_id), 0);
  end if;
  return new;
end $$;
revoke all on function public.trg_hereda_paqueteria() from public, anon, authenticated;
drop trigger if exists solicitud_hereda_paqueteria on public.solicitudes;
create trigger solicitud_hereda_paqueteria before insert or update on public.solicitudes
  for each row execute function public.trg_hereda_paqueteria();
drop trigger if exists documento_hereda_paqueteria on public.documentos_venta;
create trigger documento_hereda_paqueteria before insert or update on public.documentos_venta
  for each row execute function public.trg_hereda_paqueteria();

-- 3) Guardar la cotización con paquetería (sin mandarla, se conserva la que tenía) --
drop function if exists public.guardar_cotizacion(bigint, bigint, boolean, jsonb, text);
create or replace function public.guardar_cotizacion(
  p_id bigint, p_cliente_id bigint, p_con_iva boolean, p_items jsonb, p_estado text,
  p_paqueteria numeric default null)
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
  if p_paqueteria < 0 then raise exception 'El monto de paquetería no puede ser negativo.'; end if;
  if not exists (select 1 from public.clientes cl where cl.id = p_cliente_id
                  and (cl.vendedor_id = auth.uid() or public.es_direccion())) then
    raise exception 'Sin acceso a este cliente.';
  end if;

  if p_id is null then
    insert into public.cotizaciones (cliente_id, vendedor_id, con_iva, paqueteria)
    values (p_cliente_id, auth.uid(), p_con_iva, round(coalesce(p_paqueteria, 0), 2))
    returning * into c;
  else
    select * into c from public.cotizaciones where id = p_id for update;
    if not found then raise exception 'Cotización no encontrada.'; end if;
    if c.vendedor_id <> auth.uid() then raise exception 'Solo quien hizo la cotización puede modificarla.'; end if;
    if c.estado <> 'en_espera' then raise exception 'La cotización ya está % y no se modifica.', c.estado; end if;
    if c.cliente_id <> p_cliente_id then raise exception 'El cliente de una cotización no se cambia.'; end if;
    update public.cotizaciones set con_iva = p_con_iva, paqueteria = round(coalesce(p_paqueteria, paqueteria), 2) where id = p_id;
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
revoke all on function public.guardar_cotizacion(bigint, bigint, boolean, jsonb, text, numeric) from public, anon;
grant execute on function public.guardar_cotizacion(bigint, bigint, boolean, jsonb, text, numeric) to authenticated;

-- 4) «Re-utilizar» (cirugía): el consumo incluye la paquetería, igual que la A8 --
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
  v_sub := v_sub + s.paqueteria;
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

-- 5) El correo de la cotización también la muestra ---------------------------
create or replace function public.datos_envio_cotizacion(p_usuario uuid, p_id bigint)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare c public.cotizaciones; cli public.clientes; v_items jsonb; v_vend text;
begin
  select * into c from public.cotizaciones where id = p_id;
  if not found then raise exception 'No existe la cotización.'; end if;
  if not public._puede_ver_cotizacion(p_usuario, p_id) then
    raise exception 'Solo quien hizo la cotización, el director o gerente_comercial la envían.';
  end if;
  if c.estado = 'cancelada' then raise exception 'La cotización % está cancelada: no se envía.', c.folio; end if;
  select * into cli from public.clientes where id = c.cliente_id;
  if coalesce(trim(cli.correo), '') = '' then raise exception 'El cliente no tiene correo capturado.'; end if;
  select nombre into v_vend from public.perfiles where id = c.vendedor_id;
  select coalesce(jsonb_agg(jsonb_build_object(
           'codigo', i.producto_codigo, 'descripcion', i.descripcion, 'cantidad', i.cantidad,
           'precio', i.precio_aplicado, 'importe', i.importe) order by i.id), '[]'::jsonb)
    into v_items from public.cotizacion_items i where i.cotizacion_id = p_id;
  return jsonb_build_object(
    'id', c.id, 'folio', c.folio, 'fecha', c.fecha, 'estado', c.estado, 'con_iva', c.con_iva,
    'paqueteria', c.paqueteria, 'subtotal', c.subtotal, 'iva', c.iva, 'total', c.total,
    'cliente', cli.nombre, 'correo', lower(trim(cli.correo)), 'vendedor', v_vend, 'productos', v_items);
end $$;

notify pgrst, 'reload schema';
