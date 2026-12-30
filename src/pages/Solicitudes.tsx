import { useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { supabase, mensajeError } from '../lib/supabase';
import { useAuth } from '../lib/auth';
import { tieneRol } from '../lib/permisos';
import { cargarClientes, cargarProductos, q, useCarga } from '../lib/datos';
import { ESTADO_SOL, FLUJO_TXT, fecha, pesos } from '../lib/format';
import { totales } from '../lib/calculos';
import { nivelCredito, PLAZO } from '../lib/credito';
import { puedeFacturar, validaCliente } from '../lib/rfc';
import type { Cliente, Cotizacion, CotizacionItem, Producto, Renglon, Solicitud, TipoPersona } from '../lib/types';
import SelectorProductos from '../components/SelectorProductos';
import Renglones from '../components/Renglones';
import ClientePicker from '../components/ClientePicker';
import DetalleSolicitud from '../components/DetalleSolicitud';
import Expediente from '../components/Expediente';
import FormasPago from '../components/FormasPago';
import { validaFormas, type Formas } from '../lib/pago';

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
    const [sols, clientes, cots] = await Promise.all([q<Solicitud[]>(x), cargarClientes(),
      soloCirugia ? Promise.resolve([] as Cotizacion[]) : q<Cotizacion[]>(supabase.from('cotizaciones').select('*').eq('estado', 'confirmada').order('fecha'))]);
    // Solo las confirmadas que aún no tienen solicitud vigente (la base tampoco deja dos por cotización)
    const conSol = new Set(sols.filter((s) => s.cotizacion_id && s.estado !== 'cancelada').map((s) => s.cotizacion_id));
    return { sols, clientes, porFacturar: cots.filter((c) => !conSol.has(c.id)) };
  }, [soloCirugia]);

  if (nueva) return <NuevaSolicitud cotizacionId={desdeCot ? Number(desdeCot) : null} cirugia={soloCirugia}
    onSalir={(id) => { setNueva(false); setParams({}); base.recargar(); if (id) setVer(id); }} />;
  if (!base.datos) return <div className="cargando">Cargando…</div>;
  const nombre = (id: number) => base.datos!.clientes.find((c) => c.id === id)?.nombre ?? '—';
  let filas = base.datos.sols.filter((s) => (!filtro || s.estado === filtro) &&
    (!busca || s.folio.toLowerCase().includes(busca.toLowerCase()) || nombre(s.cliente_id).toLowerCase().includes(busca.toLowerCase())));
  if (soloCirugia) filas = [...filas].sort((a, b) => (a.fecha_procedimiento ?? '').localeCompare(b.fecha_procedimiento ?? ''));
  const puedeCrear = tieneRol(perfil, 'vendedor', 'director', 'gerente_comercial');

  return (
    <div>
      <div className="fila entre">
        <h1>{soloCirugia ? 'Procedimientos (cirugía programada)' : 'Solicitudes'}</h1>
        {puedeCrear && <button className={soloCirugia ? 'btn' : 'btn sec'} onClick={() => setNueva(true)}>+ {soloCirugia ? 'Nuevo procedimiento' : 'Solicitud sin cotización'}</button>}
      </div>
      {!soloCirugia && puedeCrear && (
        <div className="tarjeta" data-testid="por-facturar">
          <h3 style={{ marginTop: 0 }}>Cotizaciones confirmadas por facturar ({base.datos.porFacturar.length})</h3>
          {base.datos.porFacturar.length === 0 ? <p className="muted" style={{ margin: 0 }}>No hay cotizaciones confirmadas pendientes. Cuando confirmes una, aparece aquí con todo precargado.</p> : (
            <table className="tabla">
              <thead><tr><th>Cotización</th><th>Fecha</th><th>Cliente</th><th className="num">Total</th><th /></tr></thead>
              <tbody>{base.datos.porFacturar.map((c) => (
                <tr key={c.id}><td><b>{c.folio}</b></td><td>{fecha(c.fecha)}</td><td>{nombre(c.cliente_id)}</td><td className="num">{pesos(c.total)}</td>
                  <td><button className="btn chico" onClick={() => { setParams({ cotizacion: String(c.id) }); setNueva(true); }}>Facturar</button></td></tr>
              ))}</tbody>
            </table>
          )}
        </div>
      )}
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
  const [nota, setNota] = useState('');
  const [pago15, setPago15] = useState(false);
  const [cot, setCot] = useState<Cotizacion | null>(null);
  const [pago, setPago] = useState({ metodo: '', uso: 'G03 Gastos en general' });
  const [formas, setFormas] = useState<Formas>({ forma: '', forma2: '', monto2: '', dos: false });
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
  const paqueteria = Number(cot?.paqueteria ?? 0);
  const t = totales(renglones, conIva, paqueteria);
  const ant = conAnticipo ? Number(anticipo) || 0 : 0;
  const financiado = credito ? Math.round((t.total - ant) * 100) / 100 : 0;
  const nivel = nivelCredito(financiado);
  useEffect(() => { if (cliente && !puedeFacturar(cliente)) { setTipo('remision'); setFlujo('venta_directa'); setCredito(false); } }, [cliente?.id]);
  // Remisión = solo contado: no hereda método de pago (p. ej. «parciales») ni crédito. Sí puede pedir pago a 15 días (2026-12-22).
  useEffect(() => { if (tipo === 'remision') { setCredito(false); setFlujo('venta_directa'); setPago((p) => ({ ...p, metodo: '' })); } }, [tipo]);
  const faltaFiscal = tipo === 'factura' && !!cliente && !puedeFacturar(cliente);
  useEffect(() => { if (!credito) { setConAnticipo(false); setAnticipo(''); } else setPago15(false); }, [credito]);
  const totalFormas = !credito && flujo === 'venta_directa' ? t.total : null;   // solo de contado se reparte por importe
  const pideP = tipo === 'factura' && !!cliente?.prospecto;

  const resumen = useMemo(() => {
    if (!credito) return null;
    if (nivel === 'contado') return `Financiado ${pesos(financiado)}: hasta $10,000.00 es contado, no nace crédito.`;
    return `Financiado ${pesos(financiado)} → nivel ${nivel}, ${PLAZO[nivel]} días (la base lo confirma al guardar). Requiere papelería completa.`;
  }, [credito, nivel, financiado]);

  if (!datos) return <div className="cargando">Cargando…</div>;

  async function guardar() {
    setError('');
    if (!clienteId) return setError('Selecciona el cliente.');
    if (!cliente?.telefono) return setError('Falta el celular del cliente: agrégalo arriba, en sus datos, para hacer la factura o remisión.');
    if (renglones.length === 0) return setError('Agrega al menos un insumo.');
    const sinCant = renglones.find((r) => !r.cantidad);
    if (sinCant) return setError(`Pon la cantidad del código ${sinCant.codigo}.`);
    if (flujo === 'cirugia_programada' && !proc.fecha) return setError('Captura la fecha del procedimiento.');
    if (conAnticipo && ant <= 0) return setError('Captura el monto del anticipo.');
    if (faltaFiscal) return setError('Para factura, guarda primero el RFC y la dirección fiscal del cliente.');
    const errFormas = validaFormas(formas, totalFormas);
    if (errFormas) return setError(errFormas);
    setGuardando(true);
    const { data, error: e } = await supabase.rpc('crear_solicitud', {
      p_tipo: tipo, p_flujo: flujo, p_cliente_id: clienteId, p_cotizacion_id: cot?.id ?? null,
      // Solo código, cantidad y liga a la cotización: el precio lo pone y congela la base (R1).
      p_items: renglones.map((r) => ({ codigo: r.codigo, cantidad: r.cantidad, cotizacion_item_id: r.cotizacion_item_id ?? null })),
      p_metodo_pago: tipo === 'factura' ? pago.metodo || null : 'Contado', p_uso_cfdi: tipo === 'factura' ? pago.uso || null : null, p_forma_pago: formas.forma || null,
      p_con_credito: credito, p_con_anticipo: conAnticipo, p_anticipo: ant,
      p_fecha_procedimiento: flujo === 'cirugia_programada' ? proc.fecha : null, p_notas_procedimiento: proc.notas || null,
    });
    if (e) { setGuardando(false); return setError(mensajeError(e)); }
    if (formas.dos) {
      const { error: ef } = await supabase.rpc('guardar_formas_pago', { p_id: (data as Solicitud).id, p_forma_pago: formas.forma, p_forma_pago_2: formas.forma2,
        p_monto_forma_2: totalFormas !== null && formas.monto2 !== '' ? Number(formas.monto2) : null });
      if (ef) { setGuardando(false); return setError(`La solicitud se guardó, pero no la segunda forma de pago: ${mensajeError(ef)}`); }
    }
    if (pago15) {
      const { error: ep } = await supabase.rpc('pedir_pago_15_dias', { p_id: (data as Solicitud).id, p_si: true });
      if (ep) { setGuardando(false); return setError(`La solicitud se guardó, pero no el pago a 15 días: ${mensajeError(ep)}`); }
    }
    if (nota.trim()) {
      const { error: en } = await supabase.rpc('guardar_nota_solicitud', { p_id: (data as Solicitud).id, p_nota: nota });
      if (en) { setGuardando(false); return setError(`La solicitud se guardó, pero no la nota: ${mensajeError(en)}`); }
    }
    setGuardando(false);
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
        onCambio={(i) => setClienteId(i || null)} onNuevo={(c: Cliente) => { setDatos({ ...datos, clientes: [...datos.clientes.filter((x) => x.id !== c.id), c] }); setClienteId(c.id); }} />

      <div className="tarjeta">
        <div className="fila" style={{ marginBottom: 10 }}>
          <div className="segmentos">
            <button className={tipo === 'factura' ? 'activo' : ''} onClick={() => setTipo('factura')}>Factura (IVA 16 %)</button>
            <button className={tipo === 'remision' ? 'activo' : ''} onClick={() => setTipo('remision')}>Remisión (sin IVA)</button>
          </div>
          {tipo === 'factura' && (
            <div className="segmentos">
              <button className={flujo === 'venta_directa' ? 'activo' : ''} onClick={() => setFlujo('venta_directa')}>Venta directa</button>
              <button className={flujo === 'cirugia_programada' ? 'activo' : ''} onClick={() => setFlujo('cirugia_programada')}>Cirugía programada</button>
            </div>
          )}
        </div>
        {cliente && !puedeFacturar(cliente) && tipo === 'remision' && <div className="aviso">Cliente sin RFC: remisión de contado, con opción de pago a 15 días. Si pide factura, elige «Factura» y captura sus datos fiscales.</div>}
        {faltaFiscal && cliente && <DatosFiscales cliente={cliente} onGuardado={(c) => setDatos({ ...datos, clientes: datos.clientes.map((x) => (x.id === c.id ? c : x)) })} />}
        {pideP && cliente && (
          <div data-testid="papeleria-factura">
            <div className="aviso">Cliente nuevo: sube aquí su papelería según el tipo de persona (física: INE de los dos lados, constancia fiscal y comprobante de domicilio; moral: además el acta constitutiva). Si falta alguno, la factura se envía igual: Cobranza la revisa y, si algo falta o no se lee, te lo pide en tu Flujo de trabajo.</div>
            <Expediente cliente={cliente} />
          </div>
        )}
        <h3>Insumos {cot ? '(precio heredado de la cotización y congelado)' : '(precio de lista, se congela al guardar)'}</h3>
        <Renglones renglones={renglones} onCambio={cot ? undefined : setRenglones} conIva={conIva} soloLectura={!!cot} verStock paqueteria={paqueteria} />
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
          {tipo === 'factura' ? <div className="campo"><label>Método de pago</label><input list="metodos" value={pago.metodo} onChange={(e) => setPago({ ...pago, metodo: e.target.value })} />
            <datalist id="metodos"><option value="PUE Pago en una sola exhibición" /><option value="PPD Pago en parcialidades o diferido" /></datalist></div>
            : <div className="campo"><label>Método de pago</label><div data-testid="remision-contado" style={{ padding: '8px 0' }}><b>Contado</b> <span className="muted">(la remisión es sin crédito; puede pagarse a 15 días)</span></div></div>}
          <FormasPago valor={formas} onCambio={setFormas} total={totalFormas} />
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
        {!credito && (
          <label className="fila" style={{ gap: 6, marginTop: 10 }}><input type="checkbox" checked={pago15} onChange={(e) => setPago15(e.target.checked)} /> Pago a 15 días (sin financiamiento): Cobranza lo autoriza y le da seguimiento</label>
        )}
      </div>

      <div className="tarjeta">
        <div className="campo"><label htmlFor="ns-nota">Nota para cobranza (opcional)</label>
          <textarea id="ns-nota" rows={2} value={nota} onChange={(e) => setNota(e.target.value)} placeholder="Ej. factura todo sin financiamiento, pide 15 días para pagar" /></div>
      </div>
      {error && <div className="errores">{error}</div>}
      <div className="fila" style={{ justifyContent: 'flex-end' }}>
        <span className="muted">{FLUJO_TXT[flujo]} · Total{flujo === 'cirugia_programada' ? ' estimado' : ''} <b>{pesos(t.total)}</b></span>
        <button className="btn" onClick={guardar} disabled={guardando}>{guardando ? 'Guardando…' : 'Guardar solicitud'}</button>
      </div>
    </div>
  );
}

/** Datos fiscales que faltan para facturar (el prospecto se dio de alta sin ellos). */
function DatosFiscales({ cliente, onGuardado }: { cliente: Cliente; onGuardado: (c: Cliente) => void }) {
  const [f, setF] = useState({ tipo_persona: cliente.tipo_persona ?? '', rfc: cliente.rfc ?? '', direccion_fiscal: cliente.direccion_fiscal ?? '' });
  const [error, setError] = useState(''); const [guardando, setGuardando] = useState(false);
  async function guardar() {
    const errs = validaCliente({ nombre: cliente.nombre, telefono: cliente.telefono ?? '', sin_celular: !cliente.telefono, direccion: cliente.direccion, correo: cliente.correo ?? '', ...f, tipo_persona: f.tipo_persona as TipoPersona | '' });
    if (!f.rfc.trim()) errs.unshift('Captura el RFC.');
    if (f.direccion_fiscal.trim().length < 5) errs.push('Captura la dirección fiscal.');
    if (errs.length) { setError(errs.join(' ')); return; }
    setGuardando(true);
    const { data, error: e } = await supabase.from('clientes').update({ tipo_persona: f.tipo_persona || null, rfc: f.rfc.trim().toUpperCase(), direccion_fiscal: f.direccion_fiscal.trim() })
      .eq('id', cliente.id).select().single();
    setGuardando(false);
    if (e) { setError(mensajeError(e)); return; }
    onGuardado(data as Cliente);
  }
  return (
    <div className="tarjeta celeste" data-testid="datos-fiscales">
      <b>Para facturar a {cliente.nombre} faltan sus datos fiscales</b>
      <div className="rejilla-2" style={{ marginTop: 8 }}>
        <div className="campo"><label htmlFor="df-tp">Tipo de persona</label>
          <select id="df-tp" value={f.tipo_persona} onChange={(e) => setF({ ...f, tipo_persona: e.target.value })}>
            <option value="">Sin definir</option><option value="PF">Persona física (PF)</option><option value="PM">Persona moral (PM)</option></select></div>
        <div className="campo"><label htmlFor="df-rfc">RFC *</label><input id="df-rfc" maxLength={13} value={f.rfc} onChange={(e) => setF({ ...f, rfc: e.target.value.toUpperCase() })} /></div>
        <div className="campo" style={{ gridColumn: '1 / -1' }}><label htmlFor="df-dir">Dirección fiscal *</label><input id="df-dir" value={f.direccion_fiscal} onChange={(e) => setF({ ...f, direccion_fiscal: e.target.value })} /></div>
      </div>
      {error && <div className="errores">{error}</div>}
      <div className="fila" style={{ justifyContent: 'flex-end' }}><button className="btn" disabled={guardando} onClick={guardar}>{guardando ? 'Guardando…' : 'Guardar datos fiscales'}</button></div>
    </div>
  );
}
