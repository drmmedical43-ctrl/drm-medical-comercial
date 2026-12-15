-- =====================================================================
-- 33 · Historial de compras previo de un cliente que ya se tenía (antes de la app)
-- Correr después del 32. Se puede correr dos veces.
--   · Un cliente «Ya era cliente (base de datos)» puede registrar, sin ser obligatorio, cuántas veces
--     ha comprado y el monto total facturado antes de la app. Es solo informativo: NO toca existencias,
--     ni ventas, ni cobranza, ni el rendimiento de la vendedora (las existencias de hoy son para lo nuevo).
--   · Se captura al darlo de alta, después en «Editar» y con las columnas opcionales del Excel de clientes
--     («Veces que ha comprado» y «Monto facturado»).
-- =====================================================================
alter table public.clientes add column if not exists compras_previas integer;
alter table public.clientes add column if not exists monto_facturado_previo numeric(14, 2);
alter table public.clientes drop constraint if exists clientes_historial_previo_check;
alter table public.clientes add constraint clientes_historial_previo_check
  check (coalesce(compras_previas, 0) >= 0 and coalesce(monto_facturado_previo, 0) >= 0);

-- Lo captura su vendedora (o dirección), solo en clientes que ya eran de la cartera (no prospectos).
create or replace function public.guardar_historial_previo(p_id bigint, p_compras integer, p_monto numeric)
returns public.clientes language plpgsql security definer set search_path = '' as $$
declare c public.clientes;
begin
  select * into c from public.clientes where id = p_id for update;
  if not found then raise exception 'Cliente no encontrado.'; end if;
  if c.vendedor_id is distinct from auth.uid() and not public.es_direccion() then
    raise exception 'Solo su vendedora (o dirección) registra su historial previo.';
  end if;
  if c.prospecto then raise exception 'Un prospecto no tiene compras previas: solo aplica a clientes que ya se tenían.'; end if;
  if coalesce(p_compras, 0) < 0 or coalesce(p_monto, 0) < 0 then raise exception 'Las compras y el monto no pueden ser negativos.'; end if;
  update public.clientes set compras_previas = p_compras, monto_facturado_previo = round(p_monto, 2)
   where id = p_id returning * into c;
  return c;
end $$;
revoke all on function public.guardar_historial_previo(bigint, integer, numeric) from public, anon;
grant execute on function public.guardar_historial_previo(bigint, integer, numeric) to authenticated;

-- Igual que el script 30, más las dos columnas opcionales.
-- p_filas: [{fila, nombre, celular, correo, direccion, tipo_persona, rfc, direccion_fiscal, vendedor, compras_previas, monto_facturado_previo}]
create or replace function public.importar_clientes(p_filas jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare f jsonb; v_vend uuid; v_rfc text; n_ok integer := 0; v_omit jsonb := '[]'; v_err jsonb := '[]'; v_ya text; v_compras numeric; v_monto numeric;
begin
  if not public.tiene_rol('vendedor', 'director', 'gerente_comercial') then raise exception 'Tu puesto no da de alta clientes.'; end if;
  for f in select * from jsonb_array_elements(coalesce(p_filas, '[]')) loop
    begin
      v_vend := case when public.es_direccion() then coalesce(public._perfil_por_texto(f->>'vendedor'), auth.uid()) else auth.uid() end;
      v_rfc := nullif(upper(trim(f->>'rfc')), '');
      v_ya := null;
      if v_rfc is not null then select nombre into v_ya from public.clientes where upper(rfc) = v_rfc; end if;
      if v_ya is null then
        select nombre into v_ya from public.clientes
         where lower(nombre) = lower(trim(f->>'nombre'))
           and regexp_replace(telefono, '\D', '', 'g') = regexp_replace(coalesce(f->>'celular', ''), '\D', '', 'g');
      end if;
      if v_ya is not null then
        v_omit := v_omit || jsonb_build_object('fila', f->'fila', 'nombre', f->>'nombre', 'motivo', 'ya existe como «' || v_ya || '»');
        continue;
      end if;
      if v_rfc is not null and not public.valida_rfc(v_rfc) then raise exception 'RFC inválido (%)', v_rfc; end if;
      if length(trim(coalesce(f->>'direccion', ''))) < 5 then raise exception 'falta la dirección de entrega'; end if;
      v_compras := nullif(trim(f->>'compras_previas'), '')::numeric;
      v_monto := nullif(trim(f->>'monto_facturado_previo'), '')::numeric;
      if v_compras is not null and (v_compras < 0 or v_compras <> trunc(v_compras)) then raise exception 'veces que ha comprado inválido (%)', v_compras; end if;
      if v_monto is not null and v_monto < 0 then raise exception 'monto facturado inválido (%)', v_monto; end if;
      insert into public.clientes (nombre, tipo_persona, telefono, correo, direccion, rfc, direccion_fiscal, vendedor_id, prospecto,
                                   compras_previas, monto_facturado_previo)
      values (trim(f->>'nombre'), nullif(upper(trim(f->>'tipo_persona')), ''), trim(coalesce(f->>'celular', '')),
              nullif(trim(f->>'correo'), ''), trim(f->>'direccion'), v_rfc, nullif(trim(f->>'direccion_fiscal'), ''), v_vend, false,
              v_compras::integer, round(v_monto, 2));
      n_ok := n_ok + 1;
    exception when others then
      v_err := v_err || jsonb_build_object('fila', f->'fila', 'nombre', f->>'nombre', 'error', sqlerrm);
    end;
  end loop;
  return jsonb_build_object('importados', n_ok, 'omitidos', v_omit, 'errores', v_err);
end $$;

revoke all on function public.importar_clientes(jsonb) from public, anon;
grant execute on function public.importar_clientes(jsonb) to authenticated;
