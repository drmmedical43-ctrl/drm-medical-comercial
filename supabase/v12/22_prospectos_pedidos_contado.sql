-- =====================================================================
-- DRM Medical v12 · Script 22 · Prospectos y pedidos de contado (Flujo de trabajo)
--   Decisiones del usuario (2026-12-09):
--   · El cliente nuevo es «prospecto»: no entra a la base de clientes hasta que se confirma un pedido
--     (cobranza acepta uno de contado, o se autoriza uno financiado) o sale una renta. Si la cotización se
--     cancela o vence, sigue como prospecto.
--   · Pedido de CONTADO (solicitud sin crédito): Cobranza da «Aceptar pedido» al recibir el dinero; eso
--     reemplaza la autorización de director/gerente y pasa directo a almacén. El director también puede aceptarlo.
--   · Plazo: 1 semana desde que la vendedora genera la solicitud. Si no se acepta, se cancelan solas la
--     solicitud y su cotización, y hay que volver a subir la cotización.
--   · FINANCIADO: sin cambios (cobranza y/o director deciden el crédito; director o gerente autorizan).
-- Correr después del 21. Se puede volver a correr sin error.
-- =====================================================================

-- 1) Prospectos ----------------------------------------------------------
alter table public.clientes add column if not exists prospecto boolean not null default true;
alter table public.solicitudes add column if not exists pedido_nota text;

-- Clientes que ya tenían pedidos autorizados o rentas al correr este script quedan como clientes.
-- (Solo pasa prospectos a clientes, nunca al revés: volver a correrlo no cambia nada.)
update public.clientes c set prospecto = false
 where prospecto
   and (exists (select 1 from public.solicitudes s where s.cliente_id = c.id and s.estado not in ('pendiente', 'cancelada'))
        or exists (select 1 from public.rentas r where r.cliente_id = c.id and r.estado in ('en_curso', 'regresada')));

-- La app no puede cambiar «prospecto»: solo la base, al confirmarse un pedido.
create or replace function public.trg_clientes_prospecto() returns trigger
language plpgsql set search_path = '' as $$
begin
  if current_user in ('authenticated', 'anon') then
    if tg_op = 'INSERT' then new.prospecto := true;
    elsif new.prospecto is distinct from old.prospecto then
      raise exception 'Un prospecto pasa a cliente solo cuando se confirma su pedido.';
    end if;
  end if;
  return new;
end $$;
drop trigger if exists clientes_prospecto on public.clientes;
create trigger clientes_prospecto before insert or update on public.clientes
  for each row execute function public.trg_clientes_prospecto();

create or replace function public.trg_confirma_cliente() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if (tg_table_name = 'solicitudes' and new.estado = 'autorizada')
     or (tg_table_name = 'rentas' and new.estado = 'en_curso') then
    update public.clientes set prospecto = false where id = new.cliente_id and prospecto;
  end if;
  return new;
end $$;
drop trigger if exists solicitud_confirma_cliente on public.solicitudes;
create trigger solicitud_confirma_cliente after update of estado on public.solicitudes
  for each row when (new.estado is distinct from old.estado) execute function public.trg_confirma_cliente();
drop trigger if exists renta_confirma_cliente on public.rentas;
create trigger renta_confirma_cliente after update of estado on public.rentas
  for each row when (new.estado is distinct from old.estado) execute function public.trg_confirma_cliente();

-- 2) Autorizar / aceptar pedido ---------------------------------------------
-- Cuerpo de la autorización (sin revisar puesto), tomado del script 12.
create or replace function public._autorizar_solicitud(p_id bigint)
returns public.solicitudes language plpgsql security definer set search_path = '' as $$
declare s public.solicitudes; cr public.creditos; d public.documentos_venta; v_plazo integer; v_cuenta boolean;
begin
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
revoke all on function public._autorizar_solicitud(bigint) from public, anon, authenticated;

create or replace function public.es_contado(p_solicitud bigint) returns boolean
language sql stable security definer set search_path = '' as $$
  select not exists (select 1 from public.creditos where solicitud_id = p_solicitud);
$$;
grant execute on function public.es_contado(bigint) to authenticated;

-- Financiado: director o gerente (como antes). Contado: Cobranza (o director) con «Aceptar pedido».
create or replace function public.autorizar_solicitud(p_id bigint)
returns public.solicitudes language plpgsql security definer set search_path = '' as $$
begin
  if public.es_contado(p_id) then
    if not public.tiene_rol('cobranza', 'director') then
      raise exception 'Los pedidos de contado los acepta Cobranza al recibir el pago (Flujo de trabajo › Aceptar pedido).';
    end if;
  elsif not public.es_direccion() then
    raise exception 'Solo director o gerente_comercial autorizan solicitudes financiadas.';
  end if;
  return public._autorizar_solicitud(p_id);
end $$;

create or replace function public.aceptar_pedido(p_id bigint, p_nota text default null)
returns public.solicitudes language plpgsql security definer set search_path = '' as $$
declare s public.solicitudes;
begin
  if not public.tiene_rol('cobranza', 'director') then raise exception 'Solo Cobranza (o el director) acepta pedidos de contado.'; end if;
  select * into s from public.solicitudes where id = p_id for update;
  if not found then raise exception 'Solicitud no encontrada.'; end if;
  if not public.es_contado(p_id) then raise exception '% es financiada: se decide el crédito en Cobranza.', s.folio; end if;
  if s.estado <> 'pendiente' then raise exception 'El pedido ya está %.', s.estado; end if;
  if s.creado_en + interval '7 days' < now() then
    perform public.cancelar_pedidos_vencidos();
    raise exception 'Pasó la semana sin pago: % se canceló y hay que volver a subir la cotización.', s.folio;
  end if;
  update public.solicitudes set pedido_nota = nullif(trim(p_nota), '') where id = p_id;
  return public._autorizar_solicitud(p_id);
end $$;
revoke all on function public.aceptar_pedido(bigint, text) from public, anon;
grant execute on function public.aceptar_pedido(bigint, text) to authenticated;

-- 3) Vencimiento de 1 semana -------------------------------------------------
-- Igual que en el script 04, más una excepción: al vencer el pedido, la base cancela la cotización confirmada.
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
  elsif old.estado <> 'en_espera' and new.estado <> old.estado
        and not (old.estado = 'confirmada' and new.estado = 'cancelada' and current_setting('drm.vencimiento', true) = 'si') then
    raise exception 'Una cotización % ya no cambia de estado.', old.estado;
  end if;
  return new;
end $$;

create or replace function public.cancelar_pedidos_vencidos() returns integer
language plpgsql security definer set search_path = '' as $$
declare n integer;
begin
  perform set_config('drm.vencimiento', 'si', true);
  with v as (
    update public.solicitudes s
       set estado = 'cancelada', cancelada_motivo = 'Venció la semana sin pago: vuelve a subir la cotización.'
     where s.estado = 'pendiente' and s.creado_en + interval '7 days' < now()
       and not exists (select 1 from public.creditos c where c.solicitud_id = s.id)
    returning s.cotizacion_id)
  , c as (update public.cotizaciones set estado = 'cancelada' where id in (select cotizacion_id from v where cotizacion_id is not null) returning 1)
  select count(*) into n from v;
  perform set_config('drm.vencimiento', '', true);
  return n;
end $$;
revoke all on function public.cancelar_pedidos_vencidos() from public, anon;
grant execute on function public.cancelar_pedidos_vencidos() to authenticated;   -- la app la llama al abrir Flujo de trabajo

do $$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.unschedule(jobid) from cron.job where jobname = 'drm-pedidos-vencidos';
    perform cron.schedule('drm-pedidos-vencidos', '10 * * * *', 'select public.cancelar_pedidos_vencidos()');
  end if;
end $$;
