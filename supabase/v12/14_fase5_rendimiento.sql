-- =====================================================================
-- DRM Medical v12 · Script 14 · Fase 5: Rendimiento
--   Una sola función con los KPI y las series de las gráficas para un periodo
--   (la app manda Día / Semana / Mes / Personalizado como fechas).
--   · vendedor: SOLO su rendimiento personal (la base ignora cualquier otro vendedor que pida).
--   · director y gerente_comercial: rendimiento general, o de un vendedor.
--   · Ventas = facturas (incluidas A8) y remisiones NO canceladas, por su fecha, con IVA.
--   · «Clientes que liquidaron» cuenta solo al liquidar; antes, lo pagado suma en «cobrado».
--   · Sin costos ni utilidades (producto_costos no se toca aquí).
-- Correr después del 13. Se puede volver a correr completo sin error.
-- =====================================================================

create or replace function public.rendimiento(p_desde date, p_hasta date, p_vendedor uuid default null)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_vend uuid; v_general boolean; v_mensual boolean; r jsonb;
begin
  if public.tiene_rol('vendedor') then
    v_vend := auth.uid();                                  -- rendimiento personal, siempre
  elsif public.es_direccion() then
    v_vend := p_vendedor;                                  -- null = general
  else
    raise exception 'Rendimiento es para vendedores, director y gerente_comercial.';
  end if;
  if p_desde is null or p_hasta is null or p_hasta < p_desde then raise exception 'Periodo inválido.'; end if;
  if p_hasta - p_desde > 731 then raise exception 'El periodo personalizado es de máximo 2 años.'; end if;
  v_general := v_vend is null;
  v_mensual := p_hasta - p_desde > 62;                    -- periodos largos: la gráfica va por mes

  with docs as (
    select d.* from public.documentos_venta d
     where not d.cancelado and d.fecha between p_desde and p_hasta and (v_general or d.vendedor_id = v_vend)
  ), cots as (
    select c.* from public.cotizaciones c
     where c.fecha between p_desde and p_hasta and (v_general or c.vendedor_id = v_vend)
  ), sols as (
    select s.* from public.solicitudes s
     where s.fecha between p_desde and p_hasta and (v_general or s.vendedor_id = v_vend)
  ), cuentas as (
    select v.* from public.v_cobranza_cuentas v where v_general or v.vendedor_id = v_vend
  )
  select jsonb_build_object(
    'desde', p_desde, 'hasta', p_hasta, 'vendedor_id', v_vend, 'general', v_general,
    'agrupado', case when v_mensual then 'mes' else 'dia' end,
    'ventas', coalesce((select sum(total) from docs), 0),
    'ventas_sin_iva', coalesce((select sum(subtotal) from docs), 0),
    'documentos', (select count(*) from docs),
    'facturas', (select count(*) from docs where tipo = 'factura' and not es_a8),
    'facturas_a8', (select count(*) from docs where es_a8),
    'remisiones', (select count(*) from docs where tipo = 'remision'),
    'ticket_promedio', coalesce((select round(avg(total), 2) from docs), 0),
    'cotizaciones', (select count(*) from cots),
    'cotizaciones_confirmadas', (select count(*) from cots where estado = 'confirmada'),
    'cotizaciones_en_espera', (select count(*) from cots where estado = 'en_espera'),
    'cotizaciones_canceladas', (select count(*) from cots where estado = 'cancelada'),
    'monto_cotizado', coalesce((select sum(total) from cots), 0),
    'conversion_pct', coalesce((select round(100.0 * count(*) filter (where estado = 'confirmada') / nullif(count(*) filter (where estado <> 'en_espera'), 0), 1) from cots), 0),
    'solicitudes', (select count(*) from sols where estado <> 'cancelada'),
    'cirugias', (select count(*) from sols where estado <> 'cancelada' and flujo = 'cirugia_programada'),
    'con_credito', (select count(*) from sols where estado <> 'cancelada' and con_credito),
    'clientes_nuevos', (select count(*) from public.clientes c
                         where (c.creado_en at time zone 'America/Mazatlan')::date between p_desde and p_hasta
                           and (v_general or c.vendedor_id = v_vend)),
    'cobrado', coalesce((select sum(p.monto) from public.cobranza_pagos p join cuentas c on c.id = p.cuenta_id
                          where p.origen = 'pago' and p.fecha between p_desde and p_hasta), 0),
    'clientes_que_liquidaron', (select count(distinct cliente_id) from cuentas
                                 where estado = 'liquidada' and liquidada_en between p_desde and p_hasta),
    'cartera_abierta', coalesce((select sum(saldo) from cuentas where saldo > 0 and not provisional), 0),
    'cartera_vencida', coalesce((select sum(saldo) from cuentas where alerta_vencida), 0),
    -- Serie de la gráfica: todos los días (o meses) del periodo, con $0 donde no hubo venta
    'serie', (select coalesce(jsonb_agg(jsonb_build_object('fecha', g.f, 'ventas', coalesce(x.v, 0), 'documentos', coalesce(x.n, 0)) order by g.f), '[]'::jsonb)
                from (select generate_series(case when v_mensual then date_trunc('month', p_desde)::date else p_desde end, p_hasta,
                                             case when v_mensual then interval '1 month' else interval '1 day' end)::date as f) g
                left join (select case when v_mensual then date_trunc('month', fecha)::date else fecha end as f, sum(total) as v, count(*) as n
                             from docs group by 1) x on x.f = g.f),
    'top_productos', (select coalesce(jsonb_agg(t order by t.importe desc), '[]'::jsonb) from (
                        select i.producto_codigo as codigo, max(i.descripcion) as nombre, sum(i.cantidad) as cantidad, sum(i.importe) as importe
                          from public.documento_venta_items i join docs d on d.id = i.documento_id
                         group by i.producto_codigo order by sum(i.importe) desc limit 5) t),
    'por_vendedor', case when v_general then (select coalesce(jsonb_agg(t order by t.ventas desc, t.nombre), '[]'::jsonb) from (
                        select p.id as vendedor_id, coalesce(nullif(p.nombre, ''), p.usuario) as nombre,
                               coalesce((select sum(total) from docs d where d.vendedor_id = p.id), 0) as ventas,
                               (select count(*) from docs d where d.vendedor_id = p.id) as documentos,
                               (select count(*) from cots c where c.vendedor_id = p.id) as cotizaciones,
                               (select count(*) from cots c where c.vendedor_id = p.id and c.estado = 'confirmada') as confirmadas
                          from public.perfiles p where p.rol = 'vendedor' and p.activo) t) end
  ) into r;
  return r;
end $$;

-- Lista de vendedores para el filtro del panel general (solo dirección)
create or replace function public.vendedores_activos()
returns table (id uuid, nombre text) language sql stable security definer set search_path = '' as $$
  select p.id, coalesce(nullif(p.nombre, ''), p.usuario) from public.perfiles p
   where p.rol = 'vendedor' and p.activo and public.es_direccion() order by 2 $$;

revoke all on function public.rendimiento(date, date, uuid), public.vendedores_activos() from public, anon;
grant execute on function public.rendimiento(date, date, uuid), public.vendedores_activos() to authenticated;
