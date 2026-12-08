-- =====================================================================
-- DRM Medical v12 · Script 11 · Fase 3: solicitudes (R1, anticipo R2), facturas y remisiones,
-- Procedimientos (cirugía programada, A8), almacén (surtido y stock), envíos con foto, CONTPAQi.
-- Correr después de los scripts 01–10. Se puede volver a correr completo sin error.
-- =====================================================================

-- ---------------------------------------------------------------------
-- 0) Catálogo: un precio capturado en la app no se pierde al reimportar el Excel.
--    Si el Excel trae $0 y la app ya tiene precio (p. ej. 621 y 1000), se conserva el de la app.
-- ---------------------------------------------------------------------
create or replace function public.importar_productos(p_filas jsonb, p_motivo text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  f jsonb; v_cod integer; v_nom text; v_precio numeric; v_costo numeric; v_usd numeric; v_desc numeric;
  v_ant public.productos;
  n_nuevos int := 0; n_act int := 0; n_igual int := 0;
  v_sin_precio jsonb := '[]'::jsonb; v_conservados jsonb := '[]'::jsonb;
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
    v_usd := round((f ->> 'venta_usd_ref')::numeric, 2);
    v_desc := (f ->> 'descuento_pct')::numeric;
    if v_cod is null or v_nom = '' or v_precio is null or v_precio < 0 then
      raise exception 'Renglón inválido (código %, «%»): código, nombre y precio son obligatorios.', v_cod, v_nom;
    end if;

    select * into v_ant from public.productos where codigo = v_cod;
    if found and v_precio = 0 and v_ant.precio_lista > 0 then
      v_precio := v_ant.precio_lista;                       -- se conserva el precio capturado en la app
      v_conservados := v_conservados || jsonb_build_object('codigo', v_cod, 'precio', v_ant.precio_lista);
    end if;

    if v_ant.codigo is null then
      insert into public.productos (codigo, nombre, precio_lista, venta_usd_ref, descuento_distribuidores_pct, activo)
      values (v_cod, v_nom, v_precio, v_usd, v_desc, v_precio > 0);
      n_nuevos := n_nuevos + 1;
    elsif (v_ant.nombre, v_ant.precio_lista, v_ant.venta_usd_ref, v_ant.descuento_distribuidores_pct)
          is distinct from (v_nom, v_precio, v_usd, v_desc)
          or (v_costo is not null and v_costo is distinct from
              (select costo_unitario from public.producto_costos where codigo = v_cod)) then
      update public.productos
         set nombre = v_nom, precio_lista = v_precio, venta_usd_ref = v_usd, descuento_distribuidores_pct = v_desc,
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
    v_ant := null;
  end loop;
  perform set_config('drm.motivo', '', true);

  return jsonb_build_object(
    'nuevos', n_nuevos, 'actualizados', n_act, 'sin_cambio', n_igual,
    'sin_precio_inactivos', v_sin_precio, 'precios_app_conservados', v_conservados,
    'alertas_stock', coalesce((select jsonb_agg(jsonb_build_object('codigo', codigo, 'nombre', nombre,
                                 'stock', stock, 'stock_minimo', stock_minimo) order by codigo)
                                 from public.productos where activo and stock_minimo > 0 and stock <= stock_minimo), '[]'::jsonb));
end $$;

-- ---------------------------------------------------------------------
-- 1) Ajustes de tablas
-- ---------------------------------------------------------------------
-- Una cotización genera como máximo una solicitud vigente
create unique index if not exists solicitudes_una_por_cotizacion on public.solicitudes (cotizacion_id)
  where cotizacion_id is not null and estado <> 'cancelada';

alter table public.solicitudes
  add column if not exists autorizada_por uuid references public.perfiles(id),
  add column if not exists autorizada_en  timestamptz,
  add column if not exists cancelada_motivo text;

alter table public.envios drop constraint if exists envio_foto_en_su_carpeta;
alter table public.envios
  add constraint envio_foto_en_su_carpeta check (foto_path is null or foto_path like 'envios/' || id || '/%');

-- ---------------------------------------------------------------------
-- 2) Utilidades internas
-- ---------------------------------------------------------------------
create or replace function public._mover_stock(p_codigo integer, p_cantidad integer, p_tipo text, p_solicitud bigint, p_motivo text)
returns void language plpgsql security definer set search_path = '' as $$
declare v_stock integer;
begin
  update public.productos set stock = stock + p_cantidad where codigo = p_codigo
  returning stock into v_stock;
  insert into public.movimientos_stock (producto_codigo, tipo, cantidad, stock_resultante, motivo, solicitud_id)
  values (p_codigo, p_tipo, p_cantidad, v_stock, p_motivo, p_solicitud);
exception when check_violation then
  raise exception 'Sin existencias suficientes del código % para surtir.', p_codigo;
end $$;

-- Crédito vigente de una solicitud (null si es contado o el financiado no llega a crédito)
create or replace function public._credito_de(p_solicitud bigint) returns public.creditos
language sql stable security definer set search_path = '' as
$$ select * from public.creditos where solicitud_id = p_solicitud $$;

-- ---------------------------------------------------------------------
-- 3) CREAR SOLICITUD (vendedor o dirección)
-- p_items: [{codigo, cantidad, cotizacion_item_id?}]. El precio NUNCA se manda: lo pone la base (R1).
-- Si llega p_cotizacion_id sin renglones, se copian todos los de la cotización confirmada.
-- R2: el anticipo se captura aquí; financiado = total − anticipo; si pasa de $10,000 nace el crédito.
-- ---------------------------------------------------------------------
create or replace function public.crear_solicitud(
  p_tipo text, p_flujo text, p_cliente_id bigint, p_cotizacion_id bigint, p_items jsonb,
  p_metodo_pago text, p_uso_cfdi text, p_forma_pago text,
  p_con_credito boolean, p_con_anticipo boolean, p_anticipo numeric,
  p_fecha_procedimiento date default null, p_notas_procedimiento text default null)
returns public.solicitudes language plpgsql security definer set search_path = '' as $$
declare s public.solicitudes; it jsonb; v_nivel text;
begin
  if not public.tiene_rol('vendedor', 'director', 'gerente_comercial') then
    raise exception 'Tu puesto no genera solicitudes.';
  end if;
  if not exists (select 1 from public.clientes c where c.id = p_cliente_id
                  and (c.vendedor_id = auth.uid() or public.es_direccion())) then
    raise exception 'Sin acceso a este cliente.';
  end if;
  if p_flujo = 'cirugia_programada' and p_fecha_procedimiento is null then
    raise exception 'La cirugía programada necesita la fecha del procedimiento.';
  end if;
  if coalesce(p_con_anticipo, false) and coalesce(p_anticipo, 0) <= 0 then
    raise exception 'Captura el monto del anticipo (o marca «sin anticipo»).';
  end if;
  if coalesce(p_anticipo, 0) > 0 and not coalesce(p_con_credito, false) then
    raise exception 'El anticipo solo aplica a una venta a crédito.';
  end if;

  insert into public.solicitudes (tipo, flujo, cliente_id, vendedor_id, cotizacion_id, metodo_pago, uso_cfdi, forma_pago,
                                  con_credito, con_anticipo, anticipo, fecha_procedimiento, notas_procedimiento)
  values (p_tipo, coalesce(p_flujo, 'venta_directa'), p_cliente_id, auth.uid(), p_cotizacion_id,
          p_metodo_pago, p_uso_cfdi, p_forma_pago, coalesce(p_con_credito, false), coalesce(p_con_anticipo, false),
          case when coalesce(p_con_anticipo, false) then round(p_anticipo, 2) else 0 end,
          p_fecha_procedimiento, p_notas_procedimiento)
  returning * into s;

  if p_cotizacion_id is not null and (p_items is null or jsonb_array_length(p_items) = 0) then
    insert into public.solicitud_items (solicitud_id, producto_codigo, cantidad, cotizacion_item_id)
    select s.id, ci.producto_codigo, ci.cantidad, ci.id from public.cotizacion_items ci
     where ci.cotizacion_id = p_cotizacion_id order by ci.id;
  else
    if p_items is null or jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) = 0 then
      raise exception 'Agrega al menos un insumo.';
    end if;
    for it in select * from jsonb_array_elements(p_items) loop
      insert into public.solicitud_items (solicitud_id, producto_codigo, cantidad, cotizacion_item_id)
      values (s.id, (it ->> 'codigo')::integer, (it ->> 'cantidad')::integer, (it ->> 'cotizacion_item_id')::bigint);
    end loop;
  end if;

  select * into s from public.solicitudes where id = s.id;
  if s.anticipo >= s.total and s.con_credito then
    raise exception 'El anticipo ($%) cubre el total ($%): es una venta de contado, quita el crédito.', s.anticipo, s.total;
  end if;
  v_nivel := public.nivel_credito(s.monto_financiado);
  if s.con_credito and v_nivel <> 'contado' then
    insert into public.creditos (solicitud_id) values (s.id);   -- nivel, plazo y R3 los pone la base
  end if;
  return s;
end $$;

-- ---------------------------------------------------------------------
-- 4) AUTORIZAR (dirección). Venta directa: nace la factura o remisión y, si hay crédito
--    aceptado, su cuenta de cobranza (con el anticipo aplicado). Cirugía: nace la cuenta
--    PROVISIONAL (sin KPI, alertas ni pagos) y la factura llega con la A8.
-- ---------------------------------------------------------------------
create or replace function public.autorizar_solicitud(p_id bigint)
returns public.solicitudes language plpgsql security definer set search_path = '' as $$
declare s public.solicitudes; cr public.creditos; d public.documentos_venta;
begin
  if not public.es_direccion() then raise exception 'Solo director o gerente_comercial autorizan solicitudes.'; end if;
  select * into s from public.solicitudes where id = p_id for update;
  if not found then raise exception 'Solicitud no encontrada.'; end if;
  if s.estado <> 'pendiente' then raise exception 'La solicitud ya está %.', s.estado; end if;
  cr := public._credito_de(p_id);
  if cr.id is not null then
    if cr.estado = 'en_revision' then
      raise exception 'El crédito de % está en revisión: primero Cobranza o Director lo deciden.', s.folio;
    elsif cr.estado = 'no_aceptado' then
      raise exception 'El crédito no fue aceptado: cancela la solicitud o cámbiala a contado.';
    elsif cr.estado = 'aceptado_monto_menor' then
      raise exception 'Crédito aceptado por monto menor: cómo se cubre la diferencia está PENDIENTE de definir (Fase 4).';
    end if;
  end if;

  if s.flujo = 'venta_directa' then
    insert into public.documentos_venta (tipo, folio, solicitud_id, cliente_id) values (s.tipo, s.folio, s.id, s.cliente_id)
    returning * into d;
    insert into public.documento_venta_items (documento_id, solicitud_item_id, producto_codigo, cantidad)
    select d.id, si.id, si.producto_codigo, si.cantidad from public.solicitud_items si where si.solicitud_id = s.id order by si.id;
    select * into d from public.documentos_venta where id = d.id;
    if cr.id is not null then
      insert into public.cobranza_cuentas (origen, solicitud_id, documento_id, cliente_id, total, anticipo, plazo_dias)
      values ('venta', s.id, d.id, s.cliente_id, d.total, s.anticipo, cr.plazo_aprobado);
    end if;
  elsif cr.id is not null then
    insert into public.cobranza_cuentas (origen, solicitud_id, cliente_id, total, anticipo, plazo_dias, provisional)
    values ('venta', s.id, s.cliente_id, s.total, s.anticipo, cr.plazo_aprobado, true);
  end if;

  update public.solicitudes set estado = 'autorizada', autorizada_por = auth.uid(), autorizada_en = now()
   where id = p_id returning * into s;
  return s;
end $$;

create or replace function public.cancelar_solicitud(p_id bigint, p_motivo text)
returns public.solicitudes language plpgsql security definer set search_path = '' as $$
declare s public.solicitudes;
begin
  select * into s from public.solicitudes where id = p_id for update;
  if not found then raise exception 'Solicitud no encontrada.'; end if;
  if not (public.es_direccion() or (s.vendedor_id = auth.uid() and s.estado = 'pendiente')) then
    raise exception 'Solo dirección (o el vendedor mientras está pendiente) cancela una solicitud.';
  end if;
  if s.estado not in ('pendiente', 'autorizada') then
    raise exception 'La solicitud ya está %: no se puede cancelar.', s.estado;
  end if;
  if coalesce(trim(p_motivo), '') = '' then raise exception 'El motivo es obligatorio.'; end if;
  if exists (select 1 from public.cobranza_pagos p join public.cobranza_cuentas c on c.id = p.cuenta_id where c.solicitud_id = p_id) then
    raise exception 'La cuenta ya tiene pagos: no se cancela.';
  end if;
  update public.documentos_venta set cancelado = true where solicitud_id = p_id;
  delete from public.cobranza_cuentas where solicitud_id = p_id;
  update public.solicitudes set estado = 'cancelada', cancelada_motivo = p_motivo where id = p_id returning * into s;
  return s;
end $$;

-- ---------------------------------------------------------------------
-- 5) ALMACÉN: surtir (descuenta stock y nace el envío). Cirugía: solo con crédito confirmado;
--    p_cantidades permite surtir más o menos que el estimado: [{solicitud_item_id, cantidad}].
-- ---------------------------------------------------------------------
create or replace function public.surtir_solicitud(p_id bigint, p_cantidades jsonb default null)
returns public.envios language plpgsql security definer set search_path = '' as $$
declare s public.solicitudes; e public.envios; si public.solicitud_items; v_cant integer; cr public.creditos;
begin
  if not public.tiene_rol('almacen', 'director', 'gerente_comercial') then raise exception 'Solo almacén surte.'; end if;
  select * into s from public.solicitudes where id = p_id for update;
  if s.estado <> 'autorizada' then raise exception 'Solo se surte una solicitud autorizada (está %).', s.estado; end if;
  cr := public._credito_de(p_id);
  if s.flujo = 'cirugia_programada' and cr.id is not null and cr.estado not in ('aceptado', 'aceptado_monto_menor') then
    raise exception 'Cirugía programada: se surte solo con crédito confirmado.';
  end if;

  insert into public.envios (solicitud_id) values (p_id) returning * into e;
  for si in select * from public.solicitud_items where solicitud_id = p_id order by id loop
    v_cant := coalesce((select (x ->> 'cantidad')::integer from jsonb_array_elements(coalesce(p_cantidades, '[]'::jsonb)) x
                         where (x ->> 'solicitud_item_id')::bigint = si.id), si.cantidad);
    if s.flujo = 'venta_directa' and v_cant <> si.cantidad then
      raise exception 'Venta directa: se surte exactamente lo facturado.';
    end if;
    if v_cant < 0 then raise exception 'Cantidad inválida.'; end if;
    if v_cant > 0 then
      perform public._mover_stock(si.producto_codigo, -v_cant, 'surtido', p_id, 'Surtido ' || s.folio);
      insert into public.envio_items (envio_id, producto_codigo, descripcion, cantidad, importe)
      values (e.id, si.producto_codigo, si.descripcion, v_cant, v_cant * si.precio_unitario);
      update public.solicitud_items set cantidad_surtida = v_cant where id = si.id;
    end if;
  end loop;
  update public.solicitudes set estado = 'surtida' where id = p_id;
  return e;
end $$;

-- Regresar a «sin surtir» antes de la entrega: repone el stock.
create or replace function public.deshacer_surtido(p_id bigint, p_motivo text)
returns void language plpgsql security definer set search_path = '' as $$
declare s public.solicitudes; i public.envio_items; e public.envios;
begin
  if not public.tiene_rol('almacen', 'director', 'gerente_comercial') then raise exception 'Solo almacén.'; end if;
  if coalesce(trim(p_motivo), '') = '' then raise exception 'El motivo es obligatorio.'; end if;
  select * into s from public.solicitudes where id = p_id for update;
  select * into e from public.envios where solicitud_id = p_id;
  if s.estado <> 'surtida' or e.estado <> 'en_transito' then raise exception 'Solo antes de la entrega.'; end if;
  for i in select * from public.envio_items where envio_id = e.id loop
    perform public._mover_stock(i.producto_codigo, i.cantidad, 'reposicion', p_id, 'Regreso a sin surtir: ' || p_motivo);
  end loop;
  delete from public.envios where id = e.id;
  update public.solicitud_items set cantidad_surtida = 0 where solicitud_id = p_id;
  update public.solicitudes set estado = 'autorizada' where id = p_id;
end $$;

-- ---------------------------------------------------------------------
-- 6) ENTREGA con foto obligatoria (solo el puesto Entrega). La foto debe existir en el bucket
--    privado 'evidencias' en envios/<id>/. Arranca el plazo de la cuenta (venta directa).
-- ---------------------------------------------------------------------
create or replace function public.marcar_entregado(p_envio_id bigint, p_foto_path text)
returns public.envios language plpgsql security definer set search_path = '' as $$
declare e public.envios; s public.solicitudes;
begin
  if not public.tiene_rol('entrega') then raise exception 'Solo el puesto Entrega marca entregado.'; end if;
  if coalesce(trim(p_foto_path), '') = '' then raise exception 'La foto de entrega es obligatoria.'; end if;
  select * into e from public.envios where id = p_envio_id for update;
  if not found then raise exception 'Envío no encontrado.'; end if;
  if e.estado = 'entregado' then raise exception 'Ya estaba entregado.'; end if;
  if p_foto_path not like 'envios/' || p_envio_id || '/%'
     or not exists (select 1 from storage.objects o where o.bucket_id = 'evidencias' and o.name = p_foto_path) then
    raise exception 'La foto no se subió: tómala de nuevo.';
  end if;
  update public.envios set estado = 'entregado', foto_path = p_foto_path, entregado_en = now(), entregado_por = auth.uid()
   where id = p_envio_id returning * into e;
  select * into s from public.solicitudes where id = e.solicitud_id;
  update public.solicitudes set estado = 'entregada' where id = s.id;
  if s.flujo = 'venta_directa' then
    update public.cobranza_cuentas set fecha_inicio = public.hoy_mx() where solicitud_id = s.id and fecha_inicio is null;
  end if;
  return e;
end $$;

-- ---------------------------------------------------------------------
-- 7) CIRUGÍA: consumo real y devolución. Lo surtido = consumido + devuelto en buen estado + dañado.
--    Buen estado reingresa al stock; dañado no reingresa (queda registrado).
--    p_renglones: [{solicitud_item_id, consumida, buen_estado, danada}]
-- ---------------------------------------------------------------------
create or replace function public.registrar_consumo(p_id bigint, p_renglones jsonb)
returns public.solicitudes language plpgsql security definer set search_path = '' as $$
declare s public.solicitudes; si public.solicitud_items; x jsonb; c int; b int; d int;
begin
  if not public.tiene_rol('almacen', 'director', 'gerente_comercial') then
    raise exception 'Consumo y devolución los registra almacén o dirección.';
  end if;
  select * into s from public.solicitudes where id = p_id for update;
  if s.flujo <> 'cirugia_programada' then raise exception 'Solo para cirugía programada.'; end if;
  if s.estado <> 'entregada' then raise exception 'Primero debe estar entregada (está %).', s.estado; end if;
  for si in select * from public.solicitud_items where solicitud_id = p_id order by id loop
    select r into x from jsonb_array_elements(p_renglones) r where (r ->> 'solicitud_item_id')::bigint = si.id;
    if x is null then raise exception 'Falta el consumo del código %.', si.producto_codigo; end if;
    c := coalesce((x ->> 'consumida')::int, 0); b := coalesce((x ->> 'buen_estado')::int, 0); d := coalesce((x ->> 'danada')::int, 0);
    if c < 0 or b < 0 or d < 0 then raise exception 'Cantidades inválidas.'; end if;
    if c + b + d <> si.cantidad_surtida then
      raise exception 'Código %: consumido (%) + devuelto bueno (%) + dañado (%) debe sumar lo surtido (%).',
        si.producto_codigo, c, b, d, si.cantidad_surtida;
    end if;
    update public.solicitud_items set cantidad_consumida = c, devuelta_buen_estado = b, devuelta_danada = d where id = si.id;
    if b > 0 then perform public._mover_stock(si.producto_codigo, b, 'devolucion_buen_estado', p_id, 'Devolución ' || s.folio); end if;
    if d > 0 then
      insert into public.movimientos_stock (producto_codigo, tipo, cantidad, stock_resultante, motivo, solicitud_id)
      select si.producto_codigo, 'devolucion_danada', 0, p.stock, d || ' pieza(s) dañada(s), no reingresan · ' || s.folio, p_id
        from public.productos p where p.codigo = si.producto_codigo;
    end if;
  end loop;
  update public.solicitudes set estado = 'consumo_registrado' where id = p_id returning * into s;
  return s;
end $$;

-- ---------------------------------------------------------------------
-- 8) A8: factura de cirugía SOLO por lo consumido, al precio congelado (R1).
--    La cuenta provisional pasa a definitiva con el total real; su plazo corre desde la A8.
--    Si el consumo financiado supera lo autorizado, se exige «Re-utilizar» (Cobranza/Director, Fase 4).
-- ---------------------------------------------------------------------
create or replace function public.generar_a8(p_id bigint)
returns public.documentos_venta language plpgsql security definer set search_path = '' as $$
declare s public.solicitudes; d public.documentos_venta; cr public.creditos; v_autorizado numeric;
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
    v_autorizado := coalesce((select max(monto_consumo) from public.reutilizaciones where solicitud_id = p_id), cr.monto_aprobado + s.anticipo);
    if d.total > v_autorizado then
      raise exception 'El consumo ($%) supera lo autorizado ($%): requiere «Re-utilizar» de Cobranza o Director.', d.total, v_autorizado;
    end if;
    if d.total <= s.anticipo then
      raise exception 'El anticipo ($%) cubre el consumo ($%): caso PENDIENTE de definir (saldo a favor).', s.anticipo, d.total;
    end if;
    update public.cobranza_cuentas
       set total = d.total, documento_id = d.id, provisional = false, fecha_inicio = public.hoy_mx()
     where solicitud_id = p_id;
  end if;
  update public.solicitudes set estado = 'cerrada' where id = p_id;
  return d;
end $$;

-- ---------------------------------------------------------------------
-- 9) CONTPAQi: folio y UUID del timbrado (nulos hasta capturarse).
--    PENDIENTE confirmar quién captura; provisionalmente dirección y cobranza.
-- ---------------------------------------------------------------------
create or replace function public.capturar_contpaqi(p_documento bigint, p_folio text, p_uuid text)
returns public.documentos_venta language plpgsql security definer set search_path = '' as $$
declare d public.documentos_venta;
begin
  if not (public.es_direccion() or public.tiene_rol('cobranza')) then raise exception 'Sin permiso para capturar CONTPAQi.'; end if;
  update public.documentos_venta set contpaqi_folio = nullif(trim(p_folio), ''), contpaqi_uuid = nullif(lower(trim(p_uuid)), '')
   where id = p_documento returning * into d;
  if not found then raise exception 'Documento no encontrado.'; end if;
  return d;
end $$;

-- ---------------------------------------------------------------------
-- 10) Vista de productos enviados (solo entregados)
-- ---------------------------------------------------------------------
drop view if exists public.v_productos_enviados;
create view public.v_productos_enviados with (security_invoker = true) as
select e.id as envio_id, e.entregado_en, s.folio, s.tipo, s.flujo, c.nombre as cliente, s.vendedor_id,
       i.producto_codigo, i.descripcion, i.cantidad, i.importe, p.nombre as entregado_por, e.foto_path
  from public.envios e
  join public.solicitudes s on s.id = e.solicitud_id
  join public.clientes c on c.id = s.cliente_id
  join public.envio_items i on i.envio_id = e.id
  left join public.perfiles p on p.id = e.entregado_por
 where e.estado = 'entregado';

-- ---------------------------------------------------------------------
-- 11) Permisos: las solicitudes solo se crean y mueven con estas funciones
-- ---------------------------------------------------------------------
revoke insert on public.solicitudes from authenticated;
revoke insert, update on public.solicitud_items from authenticated;
revoke all on function public._mover_stock(integer, integer, text, bigint, text), public._credito_de(bigint) from public, anon, authenticated;
grant execute on function
  public.crear_solicitud(text, text, bigint, bigint, jsonb, text, text, text, boolean, boolean, numeric, date, text),
  public.autorizar_solicitud(bigint), public.cancelar_solicitud(bigint, text),
  public.surtir_solicitud(bigint, jsonb), public.deshacer_surtido(bigint, text),
  public.marcar_entregado(bigint, text), public.registrar_consumo(bigint, jsonb), public.generar_a8(bigint),
  public.capturar_contpaqi(bigint, text, text)
to authenticated;
grant select on public.v_productos_enviados to authenticated;
-- Almacén ve movimientos (ya tenía) y Entrega ve envíos (ya tenía). Cobranza ve documentos (ya tenía).
