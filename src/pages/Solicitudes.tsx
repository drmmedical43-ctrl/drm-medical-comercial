import { useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { supabase, mensajeError } from '../lib/supabase';
import { useAuth } from '../lib/auth';
import { cargarClientes, cargarProductos, q, useCarga } from '../lib/datos';
import { ESTADO_SOL, FLUJO_TXT, fecha, pesos } from '../lib/format';
import { totales } from '../lib/calculos';
import { nivelCredito, PLAZO } from '../lib/credito';
import { puedeFacturar } from '../lib/rfc';
import type { Cliente, Cotizacion, CotizacionItem, Producto, Renglon, Solicitud } from '../lib/types';
import SelectorProductos from '../components/SelectorProductos';
import Renglones from '../components/Renglones';
import ClientePicker from '../components/ClientePicker';
import DetalleSolicitud from '../components/DetalleSolicitud';

export function ListaSolicitudes({ soloCirugia }: { soloCirugia?: boolean }) {
  const { perfil } = useAuth();
  const [params, setParams] = useSearchParams();
  const desdeCot = params.get('cotizacion');
  const [nueva, setNueva] = useState(!!desdeCot);
  const [ver, setVer] = useState<number | null>(null);
  const [filtro, setFiltro] = useState('');
  const [busca, setBusca] = useState('');
  const base = useCarga(async () => {
    let x = supabase.from('solicitudes').select('*').order('id', { ascending: false }).limit(500);
    if (soloCirugia) x = x.eq('flujo', 'cirugia_programada');
    const [sols, clientes] = await Promise.all([q<Solicitud[]>(x), cargarClientes()]);
    return { sols, clientes };
  }, [soloCirugia]);

  if (nueva) return <NuevaSolicitud cotizacionId={desdeCot ? Number(desdeCot) : null} cirugia={soloCirugia}
    onSalir={(id) => { setNueva(false); setParams({}); base.recargar(); if (id) setVer(id); }} />;
  if (!base.datos) return <div className="cargando">Cargando…</div>;
  const nombre = (id: number) => base.datos!.clientes.find((c) => c.id === id)?.nombre ?? '—';
  let filas = base.datos.sols.filter((s) => (!filtro || s.estado === filtro) &&
    (!busca || s.folio.toLowerCase().includes(busca.toLowerCase()) || nombre(s.cliente_id).toLowerCase().includes(busca.toLowerCase())));
  if (soloCirugia) filas = [...filas].sort((a, b) => (a.fecha_procedimiento ?? '').localeCompare(b.fecha_procedimiento ?? ''));
  const puedeCrear = perfil?.rol && ['vendedor', 'director', 'gerente_comercial'].includes(perfil.rol);

  return (
    <div>
      <div className="fila entre">
        <h1>{soloCirugia ? 'Procedimientos (cirugía programada)' : 'Solicitudes'}</h1>
        {puedeCrear && <button className="btn" onClick={() => setNueva(true)}>+ {soloCirugia ? 'Nuevo procedimiento' : 'Nueva solicitud'}</button>}
      </div>
      <div className="tarjeta fila">
        <input className="caja" style={{ flex: 2, minWidth: 200 }} placeholder="Buscar folio o cliente…" value={busca} onChange={(e) => setBusca(e.target.value)} />
        <select className="caja" style={{ flex: 1, minWidth: 150 }} value={filtro} onChange={(e) => setFiltro(e.target.value)}>
          <option value="">Todos los estados</option>{Object.entries(ESTADO_SOL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
        </select>
      </div>
      <div className="tarjeta tabla-caja">
        <table className="tabla">
          <thead><tr><th>Folio</th>{soloCirugia ? <th>Procedimiento</th> : <th>Fecha</th>}<th>Cliente</th><th>Tipo</th><th>Estado</th><th className="num">Total{soloCirugia ? ' estimado' : ''}</th></tr></thead>
          <tbody>
            {filas.length === 0 && <tr><td colSpan={6} className="muted">Sin registros.</td></tr>}
            {filas.map((s) => (
              <tr key={s.id} className="clic" onClick={() => setVer(s.id)}>
                <td><b>{s.folio}</b></td><td>{fecha(soloCirugia ? s.fecha_procedimiento : s.fecha)}</td><td>{nombre(s.cliente_id)}</td>
                <td><span className={`etiqueta ${s.tipo}`}>{s.tipo === 'factura' ? 'Factura' : 'Remisión'}</span>{!soloCirugia && s.flujo === 'cirugia_programada' && <span className="muted"> · cirugía</span>}{s.con_credito && <span className="muted"> · crédito</span>}</td>
                <td><span className={`etiqueta ${s.estado}`}>{ESTADO_SOL[s.estado]}</span></td><td className="num">{pesos(s.total)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {ver && <DetalleSolicitud id={ver} onCerrar={(c) => { setVer(null); if (c) base.recargar(); }} />}
    </div>
  );
}

export default function Solicitudes() { return <ListaSolicitudes />; }
export function Procedimientos() { return <ListaSolicitudes soloCirugia />; }

interface RenglonSol extends Renglon { cotizacion_item_id?: number }

function NuevaSolicitud({ cotizacionId, cirugia, onSalir }: { cotizacionId: number | null; cirugia?: boolean; onSalir: (id?: number) => void }) {
  const [clienteId, setClienteId] = useState<number | null>(null);
  const [tipo, setTipo] = useState<'factura' | 'remision'>('factura');
  const [flujo, setFlujo] = useState<'venta_directa' | 'cirugia_programada'>(cirugia ? 'cirugia_programada' : 'venta_directa');
  const [renglones, setRenglones] = useState<RenglonSol[]>([]);
  const [cot, setCot] = useState<Cotizacion | null>(null);
  const [pago, setPago] = useState({ metodo: '', uso: 'G03 Gastos en general', forma: '' });
  const [credito, setCredito] = useState(false);
  const [conAnticipo, setConAnticipo] = useState(false);
  const [anticipo, setAnticipo] = useState('');
  const [proc, setProc] = useState({ fecha: '', notas: '' });
  const [error, setError] = useState('');
  const [guardando, setGuardando] = useState(false);

  const { datos, setDatos } = useCarga(async () => {
    const [productos, clientes] = await Promise.all([cargarProductos(), cargarClientes()]);
    return { productos, clientes };
  });
  useEffect(() => {
    if (!cotizacionId) return;
    (async () => {
      const c = await q<Cotizacion>(supabase.from('cotizaciones').select('*').eq('id', cotizacionId).single());
      const it = await q<CotizacionItem[]>(supabase.from('cotizacion_items').select('*').eq('cotizacion_id', cotizacionId).order('id'));
      setCot(c); setClienteId(c.cliente_id);
      setRenglones(it.map((i) => ({ codigo: i.producto_codigo, descripcion: i.descripcion, cantidad: i.cantidad, precio_lista: Number(i.precio_lista), precio_aplicado: Number(i.precio_aplicado), cotizacion_item_id: i.id })));
    })().catch((e) => setError(mensajeError(e)));
  }, [cotizacionId]);

  const cliente = datos?.clientes.find((c) => c.id === clienteId);
  const conIva = tipo === 'factura';
  const t = totales(renglones, conIva);
  const ant = conAnticipo ? Number(anticipo) || 0 : 0;
  const financiado = credito ? Math.round((t.total - ant) * 100) / 100 : 0;
  const nivel = nivelCredito(financiado);
  useEffect(() => { if (cliente && !puedeFacturar(cliente)) { setTipo('remision'); setFlujo('venta_directa'); setCredito(false); } }, [cliente]);
  useEffect(() => { if (tipo === 'remision') { setCredito(false); setFlujo('venta_directa'); } }, [tipo]);
  useEffect(() => { if (!credito) { setConAnticipo(false); setAnticipo(''); } }, [credito]);

  const resumen = useMemo(() => {
    if (!credito) return null;
    if (nivel === 'contado') return `Financiado ${pesos(financiado)}: hasta $10,000.00 es contado, no nace crédito.`;
    return `Financiado ${pesos(financiado)} → nivel ${nivel}, ${PLAZO[nivel]} días (la base lo confirma al guardar). Requiere papelería completa.`;
  }, [credito, nivel, financiado]);

  if (!datos) return <div className="cargando">Cargando…</div>;

  async function guardar() {
    setError('');
    if (!clienteId) return setError('Selecciona el cliente.');
    if (renglones.length === 0) return setError('Agrega al menos un insumo.');
    if (flujo === 'cirugia_programada' && !proc.fecha) return setError('Captura la fecha del procedimiento.');
    if (conAnticipo && ant <= 0) return setError('Captura el monto del anticipo.');
    setGuardando(true);
    const { data, error: e } = await supabase.rpc('crear_solicitud', {
      p_tipo: tipo, p_flujo: flujo, p_cliente_id: clienteId, p_cotizacion_id: cot?.id ?? null,
      // Solo código, cantidad y liga a la cotización: el precio lo pone y congela la base (R1).
      p_items: renglones.map((r) => ({ codigo: r.codigo, cantidad: r.cantidad, cotizacion_item_id: r.cotizacion_item_id ?? null })),
      p_metodo_pago: pago.metodo || null, p_uso_cfdi: tipo === 'factura' ? pago.uso || null : null, p_forma_pago: pago.forma || null,
      p_con_credito: credito, p_con_anticipo: conAnticipo, p_anticipo: ant,
      p_fecha_procedimiento: flujo === 'cirugia_programada' ? proc.fecha : null, p_notas_procedimiento: proc.notas || null,
    });
    setGuardando(false);
    if (e) return setError(mensajeError(e));
    onSalir((data as Solicitud).id);
  }

  const agregar = (p: Producto, cantidad: number) => {
    const ya = renglones.find((r) => r.codigo === p.codigo);
    if (ya) setRenglones(renglones.map((r) => (r.codigo === p.codigo ? { ...r, cantidad: r.cantidad + cantidad } : r)));
    else setRenglones([...renglones, { codigo: p.codigo, descripcion: p.nombre, cantidad, precio_lista: Number(p.precio_lista), precio_aplicado: Number(p.precio_lista) }]);
  };

  return (
    <div>
      <div className="fila entre">
        <h1>{flujo === 'cirugia_programada' ? 'Nuevo procedimiento' : 'Nueva solicitud'}{cot && <span className="muted"> · desde {cot.folio}</span>}</h1>
        <button className="btn sec" onClick={() => onSalir()}>← Volver</button>
      </div>
      {!cot && <SelectorProductos productos={datos.productos} onAgregar={agregar} />}
      <ClientePicker clientes={datos.clientes} valor={clienteId} bloqueado={!!cot}
        onCambio={(i) => setClienteId(i || null)} onNuevo={(c: Cliente) => { setDatos({ ...datos, clientes: [...datos.clientes, c] }); setClienteId(c.id); }} />

      <div className="tarjeta">
        <div className="fila" style={{ marginBottom: 10 }}>
          <div className="segmentos">
            <button className={tipo === 'factura' ? 'activo' : ''} disabled={!!cliente && !puedeFacturar(cliente)} onClick={() => setTipo('factura')}>Factura (IVA 16 %)</button>
            <button className={tipo === 'remision' ? 'activo' : ''} onClick={() => setTipo('remision')}>Remisión (sin IVA)</button>
          </div>
          {tipo === 'factura' && (
            <div className="segmentos">
              <button className={flujo === 'venta_directa' ? 'activo' : ''} onClick={() => setFlujo('venta_directa')}>Venta directa</button>
              <button className={flujo === 'cirugia_programada' ? 'activo' : ''} onClick={() => setFlujo('cirugia_programada')}>Cirugía programada</button>
            </div>
          )}
        </div>
        {cliente && !puedeFacturar(cliente) && <div className="aviso">Cliente sin RFC ni dirección fiscal: solo remisión de contado.</div>}
        <h3>Insumos {cot ? '(precio heredado de la cotización y congelado)' : '(precio de lista, se congela al guardar)'}</h3>
        <Renglones renglones={renglones} onCambio={cot ? undefined : setRenglones} conIva={conIva} soloLectura={!!cot} />
        {flujo === 'cirugia_programada' && <p className="muted">Cantidades = estimado. Se factura solo lo consumido (A8) al precio congelado.</p>}
      </div>

      {flujo === 'cirugia_programada' && (
        <div className="tarjeta rejilla-2">
          <div className="campo"><label>Fecha del procedimiento *</label><input type="date" value={proc.fecha} onChange={(e) => setProc({ ...proc, fecha: e.target.value })} /></div>
          <div className="campo"><label>Notas (hospital, médico, procedimiento)</label><input value={proc.notas} onChange={(e) => setProc({ ...proc, notas: e.target.value })} /></div>
        </div>
      )}

      <div className="tarjeta">
        <h3>Pago</h3>
        <div className="rejilla-2">
          <div className="campo"><label>Método de pago</label><input list="metodos" value={pago.metodo} onChange={(e) => setPago({ ...pago, metodo: e.target.value })} />
            <datalist id="metodos"><option value="PUE Pago en una sola exhibición" /><option value="PPD Pago en parcialidades o diferido" /></datalist></div>
          <div className="campo"><label>Forma de pago</label><input list="formas" value={pago.forma} onChange={(e) => setPago({ ...pago, forma: e.target.value })} />
            <datalist id="formas"><option value="01 Efectivo" /><option value="03 Transferencia" /><option value="04 Tarjeta de crédito" /><option value="28 Tarjeta de débito" /><option value="99 Por definir" /></datalist></div>
          {tipo === 'factura' && <div className="campo"><label>Uso CFDI</label><input value={pago.uso} onChange={(e) => setPago({ ...pago, uso: e.target.value })} /></div>}
        </div>
        {tipo === 'factura' && (
          <div style={{ marginTop: 12 }}>
            <label className="fila" style={{ gap: 6 }}><input type="checkbox" checked={credito} onChange={(e) => setCredito(e.target.checked)} /> Solicitar crédito</label>
            {credito && (
              <div className="fila" style={{ marginTop: 8 }}>
                <label className="fila" style={{ gap: 6 }}><input type="checkbox" checked={conAnticipo} onChange={(e) => setConAnticipo(e.target.checked)} /> Con anticipo</label>
                {conAnticipo && <input type="number" min={0} step="0.01" className="caja" style={{ maxWidth: 160 }} placeholder="Monto del anticipo" aria-label="Monto del anticipo" value={anticipo} onChange={(e) => setAnticipo(e.target.value)} />}
              </div>
            )}
            {resumen && <div className={nivel === 'contado' ? 'aviso' : 'exito'} style={{ marginTop: 8 }}>{resumen}</div>}
          </div>
        )}
      </div>

      {error && <div className="errores">{error}</div>}
      <div className="fila" style={{ justifyContent: 'flex-end' }}>
        <span className="muted">{FLUJO_TXT[flujo]} · Total{flujo === 'cirugia_programada' ? ' estimado' : ''} <b>{pesos(t.total)}</b></span>
        <button className="btn" onClick={guardar} disabled={guardando}>{guardando ? 'Guardando…' : 'Guardar solicitud'}</button>
      </div>
    </div>
  );
}
