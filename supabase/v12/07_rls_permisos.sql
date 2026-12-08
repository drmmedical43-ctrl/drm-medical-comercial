-- =====================================================================
-- DRM Medical v12 · Script 07 de 08 · RLS y permisos
-- RLS activo en TODAS las tablas. El rol sale de public.perfiles (mi_rol()).
-- La app solo usa la clave publicable (anon) + sesión de Supabase Auth.
-- =====================================================================

-- 1) Cerrar todo primero: anon (sin sesión) no ve nada; nadie llama funciones internas ni secuencias.
revoke all on all tables    in schema public from anon, authenticated;
revoke all on all sequences in schema public from anon, authenticated;
revoke all on all functions in schema public from public, anon, authenticated;
alter default privileges in schema public revoke all on tables    from anon, authenticated;
alter default privileges in schema public revoke all on sequences from anon, authenticated;
alter default privileges in schema public revoke all on functions from public, anon, authenticated;

-- 2) RLS en todas las tablas
do $$
declare t text;
begin
  for t in select tablename from pg_tables where schemaname = 'public' loop
    execute format('alter table public.%I enable row level security', t);
  end loop;
end $$;

-- 3) Funciones que la app sí puede llamar (las internas _bitacora, _siguiente_folio y triggers no)
grant execute on function
  public.hoy_mx(), public.mi_rol(), public.tiene_rol(public.rol_usuario[]), public.es_direccion(),
  public.valida_rfc(text), public.iva_de(numeric), public.nivel_credito(numeric), public.plazo_nivel(text),
  public.cliente_tiene_datos_fiscales(bigint), public.papeleria_estado(bigint),
  public.admin_guardar_usuario(uuid, text, public.rol_usuario, boolean, text),
  public.cambiar_precio(integer, numeric, text),
  public.registrar_pago(bigint, text, numeric, date),
  public.generar_checklists(date)
to authenticated;

-- Atajos de lectura usados en las políticas
--   activo  = public.mi_rol() is not null
--   interno = rol activo distinto de vendedor (dirección, almacén, entrega, cobranza)

-- ---------------- perfiles ----------------
grant select on public.perfiles to authenticated;
create policy perfiles_sel on public.perfiles for select to authenticated
  using (id = auth.uid() or public.mi_rol() is not null);
-- (sin insert/update/delete directos: alta y cambios por admin_guardar_usuario)

-- ---------------- bitácora: lectura solo dirección; escritura solo por funciones ----------------
grant select on public.bitacora to authenticated;
create policy bitacora_sel on public.bitacora for select to authenticated
  using (public.es_direccion());

-- ---------------- catálogo ----------------
grant select, insert, update on public.productos to authenticated;
create policy productos_sel on public.productos for select to authenticated using (public.mi_rol() is not null);
create policy productos_ins on public.productos for insert to authenticated with check (public.es_direccion());
create policy productos_upd on public.productos for update to authenticated
  using (public.es_direccion()) with check (public.es_direccion());

-- COSTOS: solo director y gerente_comercial. Vendedor y demás: cero filas, no pueden escribir.
grant select, insert, update on public.producto_costos to authenticated;
create policy costos_sel on public.producto_costos for select to authenticated using (public.es_direccion());
create policy costos_ins on public.producto_costos for insert to authenticated with check (public.es_direccion());
create policy costos_upd on public.producto_costos for update to authenticated
  using (public.es_direccion()) with check (public.es_direccion());

grant select on public.movimientos_stock to authenticated;
create policy movs_sel on public.movimientos_stock for select to authenticated
  using (public.tiene_rol('director', 'gerente_comercial', 'almacen'));
grant select on public.v_alertas_stock to authenticated;

grant select on public.tipo_cambio to authenticated;
create policy tc_sel on public.tipo_cambio for select to authenticated using (public.mi_rol() is not null);

-- ---------------- clientes ----------------
grant select, insert, update on public.clientes to authenticated;
create policy clientes_sel on public.clientes for select to authenticated
  using (vendedor_id = auth.uid() or public.tiene_rol('director', 'gerente_comercial', 'cobranza', 'almacen', 'entrega'));
create policy clientes_ins on public.clientes for insert to authenticated
  with check (public.tiene_rol('vendedor', 'director', 'gerente_comercial'));
create policy clientes_upd on public.clientes for update to authenticated
  using ((public.mi_rol() = 'vendedor' and vendedor_id = auth.uid()) or public.es_direccion())
  with check ((public.mi_rol() = 'vendedor' and vendedor_id = auth.uid()) or public.es_direccion());

-- Expediente: el vendedor SUBE papelería de sus clientes pero NO la consulta (solo papeleria_estado()).
grant select, insert on public.cliente_documentos to authenticated;
create policy docs_sel on public.cliente_documentos for select to authenticated
  using (public.tiene_rol('director', 'gerente_comercial', 'cobranza'));
create policy docs_ins on public.cliente_documentos for insert to authenticated
  with check (public.tiene_rol('director', 'gerente_comercial', 'cobranza')
              or (public.mi_rol() = 'vendedor'
                  and exists (select 1 from public.clientes c where c.id = cliente_id and c.vendedor_id = auth.uid())));

-- ---------------- cotizaciones ----------------
grant select, insert, update on public.cotizaciones to authenticated;
grant select, insert, update, delete on public.cotizacion_items to authenticated;
create policy cot_sel on public.cotizaciones for select to authenticated
  using (vendedor_id = auth.uid() or public.es_direccion());
create policy cot_ins on public.cotizaciones for insert to authenticated
  with check (vendedor_id = auth.uid() and public.tiene_rol('vendedor', 'director', 'gerente_comercial'));
create policy cot_upd on public.cotizaciones for update to authenticated   -- solo quien la hizo
  using (vendedor_id = auth.uid()) with check (vendedor_id = auth.uid());
create policy coti_all on public.cotizacion_items for all to authenticated
  using (exists (select 1 from public.cotizaciones c where c.id = cotizacion_id
                  and (c.vendedor_id = auth.uid() or public.es_direccion())))
  with check (exists (select 1 from public.cotizaciones c where c.id = cotizacion_id and c.vendedor_id = auth.uid()));

-- ---------------- solicitudes ----------------
grant select, insert on public.solicitudes to authenticated;
grant select, insert, update on public.solicitud_items to authenticated;
create policy sol_sel on public.solicitudes for select to authenticated
  using (vendedor_id = auth.uid() or public.tiene_rol('director', 'gerente_comercial', 'cobranza', 'almacen', 'entrega'));
create policy sol_ins on public.solicitudes for insert to authenticated
  with check (vendedor_id = auth.uid() and public.tiene_rol('vendedor', 'director', 'gerente_comercial'));
create policy soli_sel on public.solicitud_items for select to authenticated
  using (exists (select 1 from public.solicitudes s where s.id = solicitud_id));
create policy soli_ins on public.solicitud_items for insert to authenticated
  with check (exists (select 1 from public.solicitudes s
                       where s.id = solicitud_id and s.vendedor_id = auth.uid() and s.estado = 'pendiente'));
create policy soli_upd on public.solicitud_items for update to authenticated
  using (exists (select 1 from public.solicitudes s
                  where s.id = solicitud_id and s.vendedor_id = auth.uid() and s.estado = 'pendiente'));

-- ---------------- facturas / remisiones (se crean por funciones en Fase 3) ----------------
grant select on public.documentos_venta, public.documento_venta_items to authenticated;
create policy doc_sel on public.documentos_venta for select to authenticated
  using (vendedor_id = auth.uid() or public.tiene_rol('director', 'gerente_comercial', 'cobranza', 'almacen', 'entrega'));
create policy doci_sel on public.documento_venta_items for select to authenticated
  using (exists (select 1 from public.documentos_venta d where d.id = documento_id));

-- ---------------- envíos (todos los roles internos y el vendedor ven; escribe solo por funciones) ----------------
grant select on public.envios, public.envio_items to authenticated;
create policy env_sel on public.envios for select to authenticated
  using (public.tiene_rol('director', 'gerente_comercial', 'almacen', 'entrega')
         or exists (select 1 from public.solicitudes s where s.id = solicitud_id and s.vendedor_id = auth.uid()));
create policy envi_sel on public.envio_items for select to authenticated
  using (exists (select 1 from public.envios e where e.id = envio_id));

-- ---------------- crédito y cobranza ----------------
grant select, insert, update on public.creditos to authenticated;
create policy cred_sel on public.creditos for select to authenticated
  using (public.tiene_rol('director', 'gerente_comercial', 'cobranza')
         or exists (select 1 from public.solicitudes s where s.id = solicitud_id and s.vendedor_id = auth.uid()));
create policy cred_ins on public.creditos for insert to authenticated
  with check (public.es_direccion()
              or exists (select 1 from public.solicitudes s where s.id = solicitud_id and s.vendedor_id = auth.uid()));
-- gerente_comercial llega al trigger y la base lo rechaza con mensaje claro
create policy cred_upd on public.creditos for update to authenticated
  using (public.tiene_rol('director', 'gerente_comercial', 'cobranza'));

grant select on public.cobranza_cuentas, public.v_cobranza_cuentas to authenticated;
grant select, insert on public.cobranza_pagos, public.cobranza_restructuras, public.reutilizaciones to authenticated;
create policy cc_sel on public.cobranza_cuentas for select to authenticated
  using (public.tiene_rol('director', 'gerente_comercial', 'cobranza'));
create policy cp_sel on public.cobranza_pagos for select to authenticated
  using (public.tiene_rol('director', 'gerente_comercial', 'cobranza'));
create policy cp_ins on public.cobranza_pagos for insert to authenticated
  with check (public.tiene_rol('director', 'gerente_comercial', 'cobranza'));
create policy cr_sel on public.cobranza_restructuras for select to authenticated
  using (public.tiene_rol('director', 'gerente_comercial', 'cobranza'));
create policy cr_ins on public.cobranza_restructuras for insert to authenticated
  with check (public.tiene_rol('director', 'gerente_comercial', 'cobranza'));
create policy ru_sel on public.reutilizaciones for select to authenticated
  using (public.tiene_rol('director', 'gerente_comercial', 'cobranza'));
create policy ru_ins on public.reutilizaciones for insert to authenticated
  with check (public.tiene_rol('director', 'gerente_comercial', 'cobranza'));

-- ---------------- avisos (banner por rol) ----------------
grant select, update (atendido_por, atendido_en) on public.avisos to authenticated;
create policy avisos_sel on public.avisos for select to authenticated using (para_rol = public.mi_rol());
create policy avisos_upd on public.avisos for update to authenticated
  using (para_rol = public.mi_rol()) with check (para_rol = public.mi_rol());

-- ---------------- renta ----------------
grant select, insert, update on public.equipos, public.equipo_componentes to authenticated;
create policy eq_sel on public.equipos for select to authenticated using (public.mi_rol() is not null);
create policy eq_ins on public.equipos for insert to authenticated with check (public.es_direccion());
create policy eq_upd on public.equipos for update to authenticated using (public.es_direccion());
create policy eqc_sel on public.equipo_componentes for select to authenticated using (public.mi_rol() is not null);
create policy eqc_ins on public.equipo_componentes for insert to authenticated with check (public.es_direccion());
create policy eqc_upd on public.equipo_componentes for update to authenticated using (public.es_direccion());

grant select, insert on public.rentas to authenticated;
create policy ren_sel on public.rentas for select to authenticated
  using (vendedor_id = auth.uid() or public.tiene_rol('director', 'gerente_comercial', 'cobranza', 'almacen', 'entrega'));
create policy ren_ins on public.rentas for insert to authenticated
  with check (vendedor_id = auth.uid() and public.tiene_rol('vendedor', 'director', 'gerente_comercial'));

-- Salida/regreso: PENDIENTE confirmar qué puesto los registra; provisionalmente almacén y entrega.
grant select, insert on public.renta_movimientos, public.renta_revision to authenticated;
create policy renm_sel on public.renta_movimientos for select to authenticated using (public.mi_rol() is not null);
create policy renm_ins on public.renta_movimientos for insert to authenticated
  with check (public.tiene_rol('almacen', 'entrega', 'director'));
create policy renr_sel on public.renta_revision for select to authenticated using (public.mi_rol() is not null);
create policy renr_ins on public.renta_revision for insert to authenticated
  with check (public.tiene_rol('almacen', 'entrega', 'director'));

-- ---------------- checklists ----------------
grant select on public.checklist_puntos, public.checklist_dia to authenticated;
grant insert, update, delete on public.checklist_puntos to authenticated;
grant select, update (hecho) on public.checklist_marcas to authenticated;
create policy chp_sel on public.checklist_puntos for select to authenticated using (public.mi_rol() is not null);
create policy chp_ins on public.checklist_puntos for insert to authenticated with check (public.es_direccion());
create policy chp_upd on public.checklist_puntos for update to authenticated using (public.es_direccion());
create policy chp_del on public.checklist_puntos for delete to authenticated using (public.es_direccion());
-- Cada puesto ve la suya; gerente_comercial y director ven todas (pendientes al cierre)
create policy chd_sel on public.checklist_dia for select to authenticated
  using (rol = public.mi_rol() or public.es_direccion());
create policy chm_sel on public.checklist_marcas for select to authenticated
  using (exists (select 1 from public.checklist_dia d where d.id = checklist_id
                  and (d.rol = public.mi_rol() or public.es_direccion())));
create policy chm_upd on public.checklist_marcas for update to authenticated
  using (exists (select 1 from public.checklist_dia d where d.id = checklist_id
                  and d.rol = public.mi_rol() and d.fecha = public.hoy_mx()));
