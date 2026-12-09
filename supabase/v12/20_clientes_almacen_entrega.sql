-- =====================================================================
-- DRM Medical v12 · Script 20 · Clientes visibles para almacén y entrega
--   Regla del usuario (2026-12-09): cada vendedor ve solo sus clientes; director, gerente_comercial y cobranza ven todos.
--   Almacén y entrega solo ven los clientes de lo que les acaba de llegar y de lo que ellos enviaron:
--     · solicitud autorizada (por surtir) o surtida (en camino); cirugía entregada que espera consumo (almacén);
--     · renta reservada o en curso;
--     · envíos que esa persona surtió (enviado_por) o entregó (entregado_por), y rentas cuya salida/regreso registró.
--   Lo demás pasa a cobranza, dirección y gerencia con quién vendió, autorizó, sacó de almacén y entregó.
-- Correr después del 19. Se puede volver a correr sin error.
-- =====================================================================
create or replace function public.cliente_visible_operacion(p_cliente bigint)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.solicitudes s
                  where s.cliente_id = p_cliente
                    and (s.estado in ('autorizada', 'surtida')
                         or (s.estado = 'entregada' and s.flujo = 'cirugia_programada' and public.mi_rol() = 'almacen')))
      or exists (select 1 from public.envios e join public.solicitudes s on s.id = e.solicitud_id
                  where s.cliente_id = p_cliente and (e.enviado_por = auth.uid() or e.entregado_por = auth.uid()))
      or exists (select 1 from public.rentas r
                  where r.cliente_id = p_cliente and r.estado in ('reservada', 'en_curso'))
      or exists (select 1 from public.renta_movimientos m join public.rentas r on r.id = m.renta_id
                  where r.cliente_id = p_cliente and m.registrado_por = auth.uid());
$$;
revoke all on function public.cliente_visible_operacion(bigint) from public, anon;
grant execute on function public.cliente_visible_operacion(bigint) to authenticated;

drop policy if exists clientes_sel on public.clientes;
create policy clientes_sel on public.clientes for select to authenticated
  using (vendedor_id = auth.uid()
         or public.tiene_rol('director', 'gerente_comercial', 'cobranza')
         or (public.tiene_rol('almacen', 'entrega') and public.cliente_visible_operacion(id)));

-- Envíos: almacén y entrega ven los que están en camino y los que ellos surtieron o entregaron;
-- cobranza los ve todos (para saber quién sacó de almacén y quién entregó).
drop policy if exists env_sel on public.envios;
create policy env_sel on public.envios for select to authenticated
  using (public.tiene_rol('director', 'gerente_comercial', 'cobranza')
         or (public.tiene_rol('almacen', 'entrega')
             and (estado = 'en_transito' or enviado_por = auth.uid() or entregado_por = auth.uid()))
         or exists (select 1 from public.solicitudes s where s.id = solicitud_id and s.vendedor_id = auth.uid()));
