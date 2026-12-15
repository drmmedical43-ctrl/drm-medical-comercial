-- =====================================================================
-- 31 · Factura con papelería incompleta: llega a Cobranza y Cobranza pide documentos
-- Correr después del 30. Se puede correr dos veces.
--   · La factura de un cliente nuevo (prospecto) YA NO se detiene si falta papelería
--     (ninguno, 1 o 2 documentos): la solicitud se crea y llega a Cobranza como siempre.
--     Sigue siendo obligatorio el RFC y la dirección fiscal para factura o financiamiento.
--   · Cobranza (o dirección) revisa la papelería en el detalle de la solicitud. Si un documento
--     no se lee o falta, usa «Pedir documentos» con una nota: a la vendedora le aparece en su
--     Flujo de trabajo, sube los documentos al expediente del cliente y marca «Ya los subí».
--   · Cuando la vendedora avisa, Cobranza revisa: «✓ Documentos correctos» lo cierra, o vuelve a pedir.
--   · Cobranza puede volver a pedir cuantas veces haga falta; cada pedido queda en bitácora.
-- =====================================================================

-- 1) La factura ya no se bloquea por papelería -------------------------------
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

-- 2) Pedido de documentos de Cobranza a la vendedora -------------------------
alter table public.solicitudes add column if not exists docs_pedidos_nota text;
alter table public.solicitudes add column if not exists docs_pedidos_en timestamptz;
alter table public.solicitudes add column if not exists docs_pedidos_por uuid references public.perfiles(id);
alter table public.solicitudes add column if not exists docs_listos_en timestamptz;
alter table public.solicitudes add column if not exists docs_revisados_en timestamptz;

alter table public.bitacora drop constraint if exists bitacora_accion_check;
alter table public.bitacora add constraint bitacora_accion_check check (accion in (
  'decision_credito', 'autorizacion_especial', 'reutilizar', 'restructura', 'cambio_precio',
  'alta_usuario', 'baja_usuario', 'cambio_usuario', 'regreso_incompleto_renta',
  'cubrir_monto_menor', 'saldo_a_favor', 'uso_saldo_favor', 'equipo_liberado', 'renta_cancelada',
  'tarifa_renta', 'renta_importe_distinto', 'eliminar_cliente', 'reasignar_clientes',
  'envio_correo_cotizacion', 'pago_15_dias', 'eliminar_solicitud', 'eliminar_cotizacion', 'importar_cartera',
  'pedir_documentos'));

-- Papelería que le falta al cliente de una solicitud (para mostrarla en Cobranza).
create or replace function public.papeleria_faltante_solicitud(p_id bigint) returns text
language plpgsql stable security definer set search_path = '' as $$
declare v_cli bigint;
begin
  select cliente_id into v_cli from public.solicitudes where id = p_id;   -- respeta quién puede verla:
  if v_cli is null then return null; end if;
  if not public.tiene_rol('cobranza', 'director', 'gerente_comercial')
     and not exists (select 1 from public.solicitudes where id = p_id and vendedor_id = auth.uid()) then
    raise exception 'No puedes ver esta solicitud.';
  end if;
  return public._papeleria_texto(public._papeleria_faltantes(v_cli));
end $$;
revoke all on function public.papeleria_faltante_solicitud(bigint) from public, anon;
grant execute on function public.papeleria_faltante_solicitud(bigint) to authenticated;

-- Cobranza (o dirección) pide a la vendedora documentos nuevos o faltantes.
create or replace function public.pedir_documentos(p_id bigint, p_nota text)
returns public.solicitudes language plpgsql security definer set search_path = '' as $$
declare s public.solicitudes;
begin
  if not public.tiene_rol('cobranza', 'director', 'gerente_comercial') then
    raise exception 'Solo Cobranza (o dirección) pide documentos a la vendedora.';
  end if;
  if nullif(trim(p_nota), '') is null then
    raise exception 'Escribe qué documentos faltan o cuáles no se leen.';
  end if;
  select * into s from public.solicitudes where id = p_id for update;
  if not found then raise exception 'Solicitud no encontrada.'; end if;
  if s.estado in ('cancelada', 'cerrada') then raise exception 'La solicitud % está %.', s.folio, s.estado; end if;
  update public.solicitudes
     set docs_pedidos_nota = trim(p_nota), docs_pedidos_en = now(), docs_pedidos_por = auth.uid(), docs_listos_en = null, docs_revisados_en = null
   where id = p_id returning * into s;
  perform public._bitacora('pedir_documentos', 'solicitudes', s.id::text, trim(p_nota),
    jsonb_build_object('folio', s.folio, 'cliente_id', s.cliente_id));
  return s;
end $$;
revoke all on function public.pedir_documentos(bigint, text) from public, anon;
grant execute on function public.pedir_documentos(bigint, text) to authenticated;

-- La vendedora avisa que ya subió los documentos pedidos.
create or replace function public.documentos_listos(p_id bigint)
returns public.solicitudes language plpgsql security definer set search_path = '' as $$
declare s public.solicitudes;
begin
  select * into s from public.solicitudes where id = p_id for update;
  if not found then raise exception 'Solicitud no encontrada.'; end if;
  if s.vendedor_id is distinct from auth.uid() and not public.es_direccion() then
    raise exception 'Solo la vendedora de la solicitud (o dirección) avisa que ya subió los documentos.';
  end if;
  if s.docs_pedidos_en is null or s.docs_listos_en is not null then
    raise exception 'Cobranza no tiene documentos pendientes en %.', s.folio;
  end if;
  update public.solicitudes set docs_listos_en = now() where id = p_id returning * into s;
  return s;
end $$;
revoke all on function public.documentos_listos(bigint) from public, anon;
grant execute on function public.documentos_listos(bigint) to authenticated;

-- Cobranza (o dirección) da por buenos los documentos que subió la vendedora.
create or replace function public.documentos_revisados(p_id bigint)
returns public.solicitudes language plpgsql security definer set search_path = '' as $$
declare s public.solicitudes;
begin
  if not public.tiene_rol('cobranza', 'director', 'gerente_comercial') then
    raise exception 'Solo Cobranza (o dirección) da por buenos los documentos.';
  end if;
  select * into s from public.solicitudes where id = p_id for update;
  if not found then raise exception 'Solicitud no encontrada.'; end if;
  if s.docs_pedidos_en is null or s.docs_revisados_en is not null then
    raise exception 'No hay documentos pedidos por revisar en %.', s.folio;
  end if;
  update public.solicitudes set docs_revisados_en = now() where id = p_id returning * into s;
  return s;
end $$;
revoke all on function public.documentos_revisados(bigint) from public, anon;
grant execute on function public.documentos_revisados(bigint) to authenticated;
