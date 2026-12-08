-- =====================================================================
-- DRM Medical v12 · Script 08 de 08 · Storage: buckets PRIVADOS y políticas por rol
-- La app muestra archivos solo con URLs firmadas (createSignedUrl), que Storage
-- emite únicamente si la política de SELECT lo permite.
-- =====================================================================

-- expediente: papelería de clientes. Ruta obligatoria: <cliente_id>/<tipo>-<fecha>.jpg
-- evidencias: fotos de entrega (envios/<id>/...) y de renta (rentas/<id>/salida|regreso/...)
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types) values
  ('expediente', 'expediente', false, 10485760, array['image/jpeg', 'image/png', 'image/webp', 'application/pdf']),
  ('evidencias', 'evidencias', false, 10485760, array['image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do update set public = false;

-- ---------------- expediente ----------------
-- Subir: dirección y cobranza a cualquier cliente; vendedor solo a SUS clientes.
create policy expediente_ins on storage.objects for insert to authenticated
  with check (
    bucket_id = 'expediente'
    and (public.tiene_rol('director', 'gerente_comercial', 'cobranza')
         or (public.mi_rol() = 'vendedor'
             and exists (select 1 from public.clientes c
                          where c.id::text = (storage.foldername(name))[1]
                            and c.vendedor_id = auth.uid()))));
-- Ver / descargar / URL firmada: solo director, gerente_comercial y cobranza. El vendedor NO.
create policy expediente_sel on storage.objects for select to authenticated
  using (bucket_id = 'expediente' and public.tiene_rol('director', 'gerente_comercial', 'cobranza'));
-- Nadie sobrescribe ni borra papelería desde la app (se sube una nueva y la anterior deja de ser vigente).

-- ---------------- evidencias ----------------
create policy evidencias_ins on storage.objects for insert to authenticated
  with check (
    bucket_id = 'evidencias'
    and (((storage.foldername(name))[1] = 'envios' and public.tiene_rol('entrega'))
         or ((storage.foldername(name))[1] = 'rentas' and public.tiene_rol('almacen', 'entrega', 'director'))));
create policy evidencias_sel on storage.objects for select to authenticated
  using (bucket_id = 'evidencias' and public.mi_rol() is not null);
