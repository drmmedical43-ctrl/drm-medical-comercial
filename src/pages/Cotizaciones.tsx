import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { supabase, mensajeError, errorFuncion } from '../lib/supabase';
import { useAuth } from '../lib/auth';
import { tieneRol } from '../lib/permisos';
import { cargarClientes, cargarPerfiles, cargarProductos, q, useCarga } from '../lib/datos';
import { ESTADO_COT, fecha, pesos } from '../lib/format';
import { totales } from '../lib/calculos';
import type { Cliente, Cotizacion, CotizacionItem, EstadoCot, Producto, Renglon } from '../lib/types';
import SelectorProductos from '../components/SelectorProductos';
import Renglones from '../components/Renglones';
import ClientePicker from '../components/ClientePicker';
import CompartirDocumento, { DocumentoFormal, lineaPaqueteria, type DatosDoc } from '../components/DocumentoFormal';
import { aBase64, cotizacionAPdf } from '../lib/pdf';
import { r2 } from '../lib/calculos';

export default function Cotizaciones() {
  const { perfil } = useAuth();
  const [abierta, setAbierta] = useState<number | 'nueva' | null>(null);
  const base = useCarga(async () => {
    const [cots, clientes, perfiles] = await Promise.all([
      q<Cotizacion[]>(supabase.from('cotizaciones').select('*').order('id', { ascending: false }).limit(500)),
      cargarClientes(), cargarPerfiles(),
    ]);
    return { cots, clientes, perfiles };
  });
  const [filtro, setFiltro] = useState('');
  const [busca, setBusca] = useState('');

  if (abierta !== null) return <EditorCotizacion id={abierta === 'nueva' ? null : abierta} onSalir={() => { setAbierta(null); base.recargar(); }} />;
  if (base.cargando || !base.datos) return <div className="cargando">Cargando cotizaciones…</div>;
  const { cots, clientes, perfiles } = base.datos;
  const nombre = (id: number) => clientes.find((x) => x.id === id)?.nombre ?? '—';
  const filas = cots.filter((c) => (!filtro || c.estado === filtro) &&
    (!busca || c.folio.toLowerCase().includes(busca.toLowerCase()) || nombre(c.cliente_id).toLowerCase().includes(busca.toLowerCase())));

  return (
    <div>
      <div className="fila entre"><h1>Cotizaciones</h1>{tieneRol(perfil, 'vendedor', 'director', 'gerente_comercial') && <button className="btn" onClick={() => setAbierta('nueva')}>+ Nueva cotización</button>}</div>
      <div className="tarjeta fila">
        <input className="caja" style={{ flex: 2, minWidth: 200 }} placeholder="Buscar folio o cliente…" value={busca} onChange={(e) => setBusca(e.target.value)} />
        <select className="caja" style={{ flex: 1, minWidth: 150 }} value={filtro} onChange={(e) => setFiltro(e.target.value)}>
          <option value="">Todos los estados</option>{Object.entries(ESTADO_COT).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
        </select>
      </div>
      <div className="tarjeta tabla-caja">
        <table className="tabla">
          <thead><tr><th>Folio</th><th>Fecha</th><th>Cliente</th><th className="solo-escritorio">Vendedor</th><th>Estado</th><th className="num">Total</th></tr></thead>
          <tbody>
            {filas.length === 0 && <tr><td colSpan={6} className="muted">Sin cotizaciones.</td></tr>}
            {filas.map((c) => (
              <tr key={c.id} className="clic" onClick={() => setAbierta(c.id)}>
                <td><b>{c.folio}</b></td><td>{fecha(c.fecha)}</td><td>{nombre(c.cliente_id)}</td>
                <td className="solo-escritorio">{perfiles.find((p) => p.id === c.vendedor_id)?.nombre ?? '—'}</td>
                <td><span className={`etiqueta ${c.estado}`}>{ESTADO_COT[c.estado]}</span></td><td className="num">{pesos(c.total)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function EditorCotizacion({ id, onSalir }: { id: number | null; onSalir: () => void }) {
  const { perfil } = useAuth();
  const nav = useNavigate();
  const [clienteId, setClienteId] = useState<number | null>(null);
  const [conIva, setConIva] = useState(true);
  const [paqueteria, setPaqueteria] = useState('');   // envío fuera de la ciudad; vacío = no lleva
  const [estado, setEstado] = useState<EstadoCot | ''>('');
  const [renglones, setRenglones] = useState<Renglon[]>([]);
  const [guardada, setGuardada] = useState<Cotizacion | null>(null);
  const [error, setError] = useState('');
  const [msg, setMsg] = useState('');
  const [guardando, setGuardando] = useState(false);
  const [compartir, setCompartir] = useState(false);

  async function cargarDe(cotId: number) {
    const cot = await q<Cotizacion>(supabase.from('cotizaciones').select('*').eq('id', cotId).single());
    const items = await q<CotizacionItem[]>(supabase.from('cotizacion_items').select('*').eq('cotizacion_id', cotId).order('id'));
    setClienteId(cot.cliente_id); setConIva(cot.con_iva); setEstado(cot.estado); setGuardada(cot);
    setPaqueteria(Number(cot.paqueteria) > 0 ? String(cot.paqueteria) : '');
    setRenglones(items.map((i) => ({ codigo: i.producto_codigo, descripcion: i.descripcion, cantidad: i.cantidad, precio_lista: Number(i.precio_lista), precio_aplicado: Number(i.precio_aplicado) })));
  }

  const { datos, cargando, setDatos } = useCarga(async () => {
    const [productos, clientes] = await Promise.all([cargarProductos(), cargarClientes()]);
    if (id) await cargarDe(id);
    return { productos, clientes };
  }, [id]);

  const editable = (!guardada || (guardada.vendedor_id === perfil?.id && guardada.estado === 'en_espera'));
  const paq = r2(Number(paqueteria) || 0);
  const t = totales(renglones, conIva, paq);

  if (cargando || !datos) return <div className="cargando">Cargando…</div>;
  const cliDoc = guardada ? datos.clientes.find((c) => c.id === guardada.cliente_id) : undefined;
  const doc: DatosDoc | null = guardada && cliDoc ? {
    tipo: 'cotizacion', folio: guardada.folio, fecha: guardada.fecha, cliente: cliDoc,
    vendedor: guardada.vendedor_id === perfil?.id ? (perfil?.nombre || null) : null,
    lineas: [...renglones.map((r) => ({ codigo: r.codigo, descripcion: r.descripcion, cantidad: r.cantidad, precio: r.precio_aplicado, importe: r2(r.precio_aplicado * r.cantidad) })), ...lineaPaqueteria(guardada.paqueteria)],
    subtotal: Number(guardada.subtotal), iva: Number(guardada.iva), total: Number(guardada.total),
  } : null;

  async function guardar() {
    setError(''); setMsg('');
    if (!clienteId) return setError('Selecciona o registra el cliente.');
    // Cancelar una cotización que ya existe no necesita celular.
    if (!(guardada && estado === 'cancelada') && !datos?.clientes.find((c) => c.id === clienteId)?.telefono) return setError('Falta el celular del cliente: agrégalo arriba, en sus datos, para hacer la cotización.');
    if (renglones.length === 0) return setError('Agrega al menos un insumo.');
    const sinCant = renglones.find((r) => !r.cantidad);
    if (sinCant) return setError(`Pon la cantidad del código ${sinCant.codigo}.`);
    if (paq < 0) return setError('El monto de paquetería no puede ser negativo.');
    if (!estado) return setError('Elige el estado de la cotización: en espera, confirmada o cancelada.');
    const arriba = renglones.find((r) => r.precio_aplicado > r.precio_lista);
    if (arriba) return setError(`El precio del código ${arriba.codigo} está arriba de la lista. Solo se permite descuento.`);
    setGuardando(true);
    const { data, error: e } = await supabase.rpc('guardar_cotizacion', {
      p_id: guardada?.id ?? null, p_cliente_id: clienteId, p_con_iva: conIva, p_estado: estado,
      p_items: renglones.map((r) => ({ codigo: r.codigo, cantidad: r.cantidad, precio_aplicado: r.precio_aplicado })),
      // Solo se manda si se usa: así las cotizaciones se guardan aunque la base aún no tenga el script 39.
      ...(paq > 0 || Number(guardada?.paqueteria) > 0 ? { p_paqueteria: paq } : {}),
    });
    setGuardando(false);
    if (e) return setError(e.code === 'PGRST202' ? 'Falta correr el script 39 en Supabase para guardar la paquetería.' : mensajeError(e));
    await cargarDe((data as Cotizacion).id);
    setMsg(`Cotización ${(data as Cotizacion).folio} guardada: ${pesos((data as Cotizacion).total)}.`);
  }

  const agregar = (p: Producto, cantidad: number) => {
    const ya = renglones.find((r) => r.codigo === p.codigo);
    if (ya) setRenglones(renglones.map((r) => (r.codigo === p.codigo ? { ...r, cantidad: r.cantidad + cantidad } : r)));
    else setRenglones([...renglones, { codigo: p.codigo, descripcion: p.nombre, cantidad, precio_lista: Number(p.precio_lista), precio_aplicado: Number(p.precio_lista) }]);
  };

  return (
    <div>
      <div className="fila entre">
        <h1>{guardada ? `Cotización ${guardada.folio}` : 'Nueva cotización'} {guardada && <span className={`etiqueta ${guardada.estado}`}>{ESTADO_COT[guardada.estado]}</span>}</h1>
        <button className="btn sec" onClick={onSalir}>← Volver</button>
      </div>
      {!editable && <div className="aviso">{guardada?.estado !== 'en_espera' ? `Esta cotización está ${ESTADO_COT[guardada!.estado].toLowerCase()}: ya no se modifica.` : 'Solo quien hizo la cotización puede modificarla.'}</div>}
      {msg && <div className="exito">{msg}</div>}
      {guardada && guardada.estado !== 'cancelada' && (
        <div className="tarjeta fila entre">
          <span className="muted">Documento formal de la cotización para el cliente.</span>
          <button className="btn marino" onClick={() => setCompartir(true)}>📄 Documento formal · PDF y WhatsApp</button>
        </div>
      )}
      {guardada && guardada.estado !== 'cancelada' && doc?.cliente.correo?.trim() && (
        <EnviarPorCorreo cot={guardada} correo={doc.cliente.correo.trim()} cliente={doc.cliente.nombre} renglones={renglones} doc={doc} />
      )}
      {compartir && doc && <CompartirDocumento onCerrar={() => setCompartir(false)} d={doc} />}

      {guardada && tieneRol(perfil, 'director') && <EliminarCotizacion cot={guardada} onListo={onSalir} />}

      {/* Selector FIJO (sticky): se queda arriba mientras bajas por la lista */}
      {editable && <SelectorProductos productos={datos.productos} onAgregar={agregar} />}

      <ClientePicker clientes={datos.clientes} valor={clienteId} bloqueado={!editable || !!guardada}
        onCambio={(i) => setClienteId(i || null)} onNuevo={(c: Cliente) => { setDatos({ ...datos, clientes: [...datos.clientes.filter((x) => x.id !== c.id), c] }); setClienteId(c.id); }} />

      <div className="tarjeta">
        <div className="fila entre" style={{ marginBottom: 8 }}>
          <h3 style={{ margin: 0 }}>Insumos</h3>
          <label className="fila" style={{ gap: 6 }}><input type="checkbox" checked={conIva} disabled={!editable} onChange={(e) => setConIva(e.target.checked)} /> Con IVA 16 % (factura)</label>
        </div>
        <Renglones renglones={renglones} onCambio={setRenglones} conIva={conIva} permitirDescuento={editable} soloLectura={!editable} verStock={editable} paqueteria={paq} />
        {editable && (
          <div className="campo" style={{ marginTop: 10, maxWidth: 420 }}>
            <label htmlFor="cot-paq">Paquetería / envío fuera de la ciudad (opcional)</label>
            <input id="cot-paq" type="number" min={0} step="0.01" inputMode="decimal" placeholder="$0.00" value={paqueteria} onChange={(e) => setPaqueteria(e.target.value)} />
            <span className="muted" style={{ fontSize: '.8rem' }}>Monto antes de IVA. No se usa para el transporte local.</span>
          </div>
        )}
        {editable && <p className="muted" style={{ marginBottom: 0 }}>El descuento solo existe en la cotización: baja el precio del renglón, nunca arriba de la lista. Al confirmarla, la solicitud heredará estos precios congelados.</p>}
      </div>

      {editable && (
        <div className="tarjeta">
          <h3>Estado de la cotización *</h3>
          <div className="segmentos">
            {(['en_espera', 'confirmada', 'cancelada'] as EstadoCot[]).map((e) => (
              <button key={e} className={estado === e ? 'activo' : ''} onClick={() => setEstado(e)}>{ESTADO_COT[e]}</button>
            ))}
          </div>
          {estado === 'confirmada' && <p className="muted">Confirmada ya no se edita y queda lista para generar la solicitud (Fase 3).</p>}
          {error && <div className="errores">{error}</div>}
          <div className="fila" style={{ justifyContent: 'flex-end', marginTop: 12 }}>
            <span className="muted">Total: <b>{pesos(t.total)}</b></span>
            <button className="btn" onClick={guardar} disabled={guardando}>{guardando ? 'Guardando…' : guardada ? 'Guardar cambios' : 'Guardar cotización'}</button>
          </div>
        </div>
      )}
      {guardada?.estado === 'confirmada' && (
        <div className="tarjeta fila entre">
          <p className="muted" style={{ margin: 0 }}>La solicitud hereda los precios de esta cotización (con su descuento) y los congela.</p>
          {guardada.vendedor_id === perfil?.id && <button className="btn marino" onClick={() => nav(`/solicitudes?cotizacion=${guardada.id}`)}>Generar solicitud →</button>}
        </div>
      )}
    </div>
  );
}

interface Envio { fecha: string; enviado_por: string; correo: string; resultado: 'exito' | 'error'; detalle: string | null }

/** Envía la cotización al correo del cliente (Edge Function «enviar-cotizacion» con Gmail) y muestra los envíos. */
function EnviarPorCorreo({ cot, correo, cliente, renglones, doc }: { cot: Cotizacion; correo: string; cliente: string; renglones: Renglon[]; doc: DatosDoc }) {
  const oculto = useRef<HTMLDivElement>(null);
  const [dibujar, setDibujar] = useState(false);
  const [enviando, setEnviando] = useState(false);
  const [msg, setMsg] = useState(''); const [error, setError] = useState('');
  const [envios, setEnvios] = useState<Envio[]>([]);
  const cargar = () => { supabase.rpc('envios_cotizacion', { p_id: cot.id }).then(({ data }) => setEnvios((data as Envio[]) ?? [])); };
  useEffect(cargar, [cot.id]);

  async function enviar() {
    setMsg(''); setError(''); setEnviando(true);
    let pdf: string | null = null;
    setDibujar(true);
    await new Promise((r) => setTimeout(r, 80));   // el documento se dibuja fuera de pantalla solo para el PDF
    try {
      const nodo = oculto.current?.querySelector('.hoja-cot') as HTMLElement | null;
      if (nodo) pdf = await aBase64(await cotizacionAPdf(nodo));
    } catch { pdf = null; }   // si no se pudo dibujar, el correo sale sin adjunto (con la tabla en el cuerpo)
    setDibujar(false);
    const { data, error: ef } = await supabase.functions.invoke('enviar-cotizacion', { body: {
      pdf_base64: pdf,
      cotizacion_id: cot.id, correo, folio: cot.folio, cliente,
      productos: renglones.map((r) => ({ descripcion: r.descripcion, cantidad: r.cantidad, precio: r.precio_aplicado })),
      total: Number(cot.total),
    } });
    setEnviando(false);
    if (ef || !data?.ok) setError(ef ? await errorFuncion(ef, 'enviar-cotizacion') : (data?.error ?? 'No se pudo enviar.'));
    else setMsg(`Cotización ${cot.folio} enviada a ${data.correo}.`);
    cargar();
  }

  return (
    <div className="tarjeta" data-testid="enviar-correo">
      {dibujar && <div ref={oculto} aria-hidden style={{ position: 'fixed', left: -10000, top: 0, width: 820 }}><DocumentoFormal d={doc} tc={null} /></div>}
      <div className="fila entre">
        <span className="muted">Enviar la cotización en PDF al correo del cliente: <b>{correo}</b></span>
        <button className="btn" onClick={enviar} disabled={enviando}>{enviando ? 'Enviando…' : '✉ Enviar por correo'}</button>
      </div>
      {msg && <div className="exito">{msg}</div>}
      {error && <div className="errores">{error}</div>}
      {envios.length > 0 && (
        <table className="tabla" style={{ marginTop: 8 }}>
          <thead><tr><th>Fecha y hora</th><th>Envió</th><th>Correo</th><th>Resultado</th></tr></thead>
          <tbody>{envios.map((e, i) => (
            <tr key={i}><td>{new Date(e.fecha).toLocaleString('es-MX')}</td><td>{e.enviado_por}</td><td>{e.correo}</td>
              <td>{e.resultado === 'exito' ? '✓ Enviado' : <span title={e.detalle ?? ''}>✗ Error{e.detalle ? `: ${e.detalle}` : ''}</span>}</td></tr>
          ))}</tbody>
        </table>
      )}
    </div>
  );
}

/** Solo el director: elimina la cotización (cualquier estado) con una nota; queda copia en bitácora. */
function EliminarCotizacion({ cot, onListo }: { cot: Cotizacion; onListo: () => void }) {
  const [nota, setNota] = useState(''); const [error, setError] = useState(''); const [trabajando, setTrabajando] = useState(false);
  async function eliminar() {
    if (!window.confirm(`¿Eliminar ${cot.folio} para siempre?`)) return;
    setError(''); setTrabajando(true);
    const { error: e } = await supabase.rpc('eliminar_cotizacion', { p_id: cot.id, p_motivo: nota });
    setTrabajando(false);
    if (e) { setError(mensajeError(e)); return; }
    onListo();
  }
  return (
    <div className="tarjeta" data-testid="eliminar-cotizacion">
      <div className="fila entre">
        <span className="muted">Director: eliminar esta cotización (p. ej. de prueba o con error) para volver a hacerla.</span>
        <div className="fila">
          <input className="caja" style={{ maxWidth: 260 }} aria-label="Nota para eliminar la cotización" placeholder="Nota: por qué se elimina" value={nota} onChange={(e) => setNota(e.target.value)} />
          <button className="btn peligro" disabled={trabajando || !nota.trim()} onClick={eliminar}>🗑 Eliminar cotización</button>
        </div>
      </div>
      {error && <div className="errores">{error}</div>}
    </div>
  );
}
