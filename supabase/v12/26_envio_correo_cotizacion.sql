-- =====================================================================
-- 26 · Envío de cotizaciones por correo (Resend) con bitácora
-- Correr después del 25. Se puede correr dos veces.
--   La Edge Function «enviar-cotizacion» (servidor de Supabase, con service_role) usa estas dos funciones:
--   · datos_envio_cotizacion: lee la cotización guardada y revisa que quien envía pueda verla.
--   · registrar_envio_cotizacion: deja en bitácora quién envió, a qué correo, fecha y hora y si Resend
--     respondió éxito o error.
--   Ninguna de las dos se puede llamar desde la app (solo service_role).
--   envios_cotizacion: la app muestra los envíos de una cotización a quien puede verla.
-- =====================================================================

alter table public.bitacora drop constraint if exists bitacora_accion_check;
alter table public.bitacora add constraint bitacora_accion_check check (accion in (
  'decision_credito', 'autorizacion_especial', 'reutilizar', 'restructura', 'cambio_precio',
  'alta_usuario', 'baja_usuario', 'cambio_usuario', 'regreso_incompleto_renta',
  'cubrir_monto_menor', 'saldo_a_favor', 'uso_saldo_favor', 'equipo_liberado', 'renta_cancelada',
  'tarifa_renta', 'renta_importe_distinto', 'eliminar_cliente', 'reasignar_clientes',
  'envio_correo_cotizacion'));

-- ¿Puede este usuario ver (y enviar) la cotización? Misma regla que la RLS de cotizaciones.
create or replace function public._puede_ver_cotizacion(p_usuario uuid, p_id bigint)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.cotizaciones c join public.perfiles p on p.id = p_usuario and p.activo
    where c.id = p_id and (c.vendedor_id = p_usuario or p.rol in ('director', 'gerente_comercial')));
$$;
revoke all on function public._puede_ver_cotizacion(uuid, bigint) from public, anon, authenticated;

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
    'subtotal', c.subtotal, 'iva', c.iva, 'total', c.total,
    'cliente', cli.nombre, 'correo', lower(trim(cli.correo)), 'vendedor', v_vend, 'productos', v_items);
end $$;
revoke all on function public.datos_envio_cotizacion(uuid, bigint) from public, anon, authenticated;
grant execute on function public.datos_envio_cotizacion(uuid, bigint) to service_role;

create or replace function public.registrar_envio_cotizacion(
  p_usuario uuid, p_id bigint, p_correo text, p_exito boolean, p_detalle text, p_datos jsonb default '{}'::jsonb)
returns void language plpgsql security definer set search_path = '' as $$
declare v_folio text; v_rol public.rol_usuario;
begin
  select folio into v_folio from public.cotizaciones where id = p_id;
  if not found then raise exception 'No existe la cotización.'; end if;
  select rol into v_rol from public.perfiles where id = p_usuario;
  insert into public.bitacora (usuario_id, rol, accion, entidad, entidad_id, motivo, datos)
  values (p_usuario, v_rol, 'envio_correo_cotizacion', 'cotizaciones', p_id::text,
          case when p_exito then 'Enviada por correo' else 'Error al enviar por correo' end,
          coalesce(p_datos, '{}'::jsonb) || jsonb_build_object(
            'folio', v_folio, 'correo', lower(trim(p_correo)),
            'resultado', case when p_exito then 'exito' else 'error' end, 'detalle', p_detalle));
end $$;
revoke all on function public.registrar_envio_cotizacion(uuid, bigint, text, boolean, text, jsonb) from public, anon, authenticated;
grant execute on function public.registrar_envio_cotizacion(uuid, bigint, text, boolean, text, jsonb) to service_role;

-- Historial de envíos de una cotización (para la pantalla). Lo ve quien puede ver la cotización.
create or replace function public.envios_cotizacion(p_id bigint)
returns table (fecha timestamptz, enviado_por text, correo text, resultado text, detalle text)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not public._puede_ver_cotizacion(auth.uid(), p_id) then return; end if;
  return query
    select b.fecha, coalesce(p.nombre, '—'), b.datos->>'correo', b.datos->>'resultado', b.datos->>'detalle'
    from public.bitacora b left join public.perfiles p on p.id = b.usuario_id
    where b.accion = 'envio_correo_cotizacion' and b.entidad = 'cotizaciones' and b.entidad_id = p_id::text
    order by b.fecha desc limit 20;
end $$;
revoke all on function public.envios_cotizacion(bigint) from public, anon;
grant execute on function public.envios_cotizacion(bigint) to authenticated;

grant usage on schema public to service_role;
