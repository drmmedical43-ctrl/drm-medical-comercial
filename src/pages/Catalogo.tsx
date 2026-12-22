import { useMemo, useState } from 'react';
import { supabase, mensajeError } from '../lib/supabase';
import { useAuth } from '../lib/auth';
import { cargarProductos, q, useCarga } from '../lib/datos';
import { pesos } from '../lib/format';
import { esDireccion, tieneRol } from '../lib/permisos';
import { compararCatalogo, leerCatalogo, type Comparacion } from '../lib/importarCatalogo';
import { leerHojas } from '../lib/leerExcel';
import { leerStock, type FilaStock } from '../lib/importarStock';
import type { Producto } from '../lib/types';
import Modal from '../components/Modal';
import TipoCambioAviso from '../components/TipoCambioAviso';
import { cargarTipoCambio, dolares, enDolares, type TipoCambio } from '../lib/tipoCambio';
import { useEffect } from 'react';

interface Vista { filas: Comparacion[]; errores: string[]; avisos: string[]; archivo: string }
interface VistaStockT { filas: FilaStock[]; errores: string[]; avisos: string[]; archivo: string; hoja: string | null }
interface EnCeroT { codigo: number; nombre: string }

export default function Catalogo() {
  const { perfil } = useAuth();
  const dir = esDireccion(perfil);
  const puedeStock = dir || tieneRol(perfil, 'almacen');
  // Solo dirección consulta costos (la tabla producto_costos ni se pide para otros puestos).
  const [tc, setTc] = useState<TipoCambio | null>(null);
  useEffect(() => { cargarTipoCambio().then(setTc).catch(() => setTc(null)); }, []);
  const { datos, cargando, recargar } = useCarga(async () => {
    const productos = await cargarProductos(dir || puedeStock);
    const costos = dir ? await q<{ codigo: number; costo_unitario: number }[]>(supabase.from('producto_costos').select('codigo,costo_unitario')) : [];
    const disp = await q<{ codigo: number; apartado: number; disponible: number }[]>(supabase.rpc('stock_disponible')).catch(() => []);
    return { productos, costos: new Map(costos.map((c) => [c.codigo, Number(c.costo_unitario)])), disp: new Map((disp ?? []).map((d) => [d.codigo, d])) };
  }, [dir, puedeStock]);
  const [busca, setBusca] = useState('');
  const [soloAlertas, setSoloAlertas] = useState(false);
  const [editar, setEditar] = useState<Producto | 'nuevo' | null>(null);
  const [stock, setStock] = useState<Producto | null>(null);
  const [vista, setVista] = useState<Vista | null>(null);
  const [vistaStock, setVistaStock] = useState<VistaStockT | null>(null);
  const [enCero, setEnCero] = useState<EnCeroT[] | null>(null);
  const [precio, setPrecio] = useState<Producto | null>(null);
  const [soloCero, setSoloCero] = useState(false);
  const [msg, setMsg] = useState('');

  const filas = useMemo(() => {
    if (!datos) return [];
    const t = busca.trim().toLowerCase();
    return datos.productos.filter((p) =>
      (!t || String(p.codigo).startsWith(t) || t.split(/\s+/).every((w) => p.nombre.toLowerCase().includes(w))) &&
      (!soloAlertas || (p.stock_minimo > 0 && (datos.disp.get(p.codigo)?.disponible ?? p.stock) <= p.stock_minimo)) &&
      (!soloCero || (p.activo && p.stock === 0)));
  }, [datos, busca, soloAlertas, soloCero]);

  if (cargando || !datos) return <div className="cargando">Cargando catálogo…</div>;
  const disponible = (p: Producto) => datos.disp.get(p.codigo)?.disponible ?? p.stock;
  const alertas = datos.productos.filter((p) => p.activo && p.stock_minimo > 0 && disponible(p) <= p.stock_minimo);

  async function leerArchivoStock(file: File) {
    setMsg('');
    try {
      const r = leerStock(await leerHojas(await file.arrayBuffer()));
      setVistaStock({ ...r, archivo: file.name });
    } catch (e) { setMsg('No pude leer el archivo: ' + (e as Error).message); }
  }

  async function leerArchivo(file: File) {
    setMsg('');
    try {
      const hojas = await leerHojas(await file.arrayBuffer());
      const r = leerCatalogo(hojas);
      setVista({ filas: compararCatalogo(r.filas, datos!.productos, datos!.costos), errores: r.errores, avisos: r.avisos, archivo: file.name });
    } catch (e) { setMsg('No pude leer el archivo: ' + (e as Error).message); }
  }

  return (
    <div>
      <div className="fila entre">
        <h1>Catálogo <span className="muted">({datos.productos.filter((p) => p.activo).length} artículos de venta)</span></h1>
        {puedeStock && (
          <div className="fila">
            <label className="btn sec">📦 Importar stock (Excel)<input aria-label="Archivo de stock" type="file" accept=".xlsx" hidden onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) leerArchivoStock(f); }} /></label>
            {dir && <label className="btn sec">📥 Importar catálogo (Excel)<input aria-label="Archivo del catálogo" type="file" accept=".xlsx" hidden onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) leerArchivo(f); }} /></label>}
            {dir && <button className="btn" onClick={() => setEditar('nuevo')}>+ Agregar insumo</button>}
          </div>
        )}
      </div>
      <TipoCambioAviso tc={tc} />
      {msg && <div className="exito">{msg}</div>}
      {puedeStock && alertas.length > 0 && (
        <div className="alerta-caja roja"><b>⚠️ {alertas.length} producto(s) en o bajo el stock mínimo:</b> {alertas.slice(0, 8).map((a) => `${a.codigo} (${disponible(a)}/${a.stock_minimo})`).join(', ')}{alertas.length > 8 && '…'}</div>
      )}
      <div className="tarjeta fila">
        <input className="caja" style={{ flex: 2, minWidth: 200 }} placeholder="Buscar por código o nombre…" value={busca} onChange={(e) => setBusca(e.target.value)} />
        {puedeStock && <label className="fila" style={{ gap: 6 }}><input type="checkbox" checked={soloAlertas} onChange={(e) => setSoloAlertas(e.target.checked)} /> Solo alertas de stock</label>}
        {puedeStock && <label className="fila" style={{ gap: 6 }}><input type="checkbox" checked={soloCero} onChange={(e) => setSoloCero(e.target.checked)} /> Solo en cero</label>}
      </div>
      <div className="tarjeta tabla-caja">
        <table className="tabla">
          <thead><tr>
            <th>Código</th><th>Producto</th><th className="num">Precio de lista</th><th className="num">USD ref.</th><th className="num">Desc. distrib.</th>
            <th className="num">Existencia</th><th className="num" title="Apartado por pedidos aceptados o autorizados, aún sin surtir">Apartado</th><th className="num">Disponible</th><th className="num">Mín.</th>
            {dir && <><th className="num">Costo</th><th className="num">Utilidad</th><th className="num">Util. %</th></>}
            {puedeStock && <th />}
          </tr></thead>
          <tbody>
            {filas.length === 0 && <tr><td colSpan={13} className="muted">Sin artículos. {dir && 'Importa el Excel del catálogo.'}</td></tr>}
            {filas.map((p) => {
              const costo = datos.costos.get(p.codigo);
              const util = costo != null ? Number(p.precio_lista) - costo : null;
              const d = datos.disp.get(p.codigo);
              const bajo = p.stock_minimo > 0 && disponible(p) <= p.stock_minimo;
              return (
                <tr key={p.codigo} style={p.activo ? undefined : { opacity: .55 }}>
                  <td><b>{p.codigo}</b></td>
                  <td>{p.nombre}{!p.activo && <> <span className="etiqueta inactivo">inactivo</span></>}</td>
                  <td className="num">{pesos(p.precio_lista)}</td>
                  <td className="num muted">{tc ? dolares(enDolares(Number(p.precio_lista), tc)) : '—'}</td>
                  <td className="num">{p.descuento_distribuidores_pct != null ? `${Number(p.descuento_distribuidores_pct)}%` : '—'}</td>
                  <td className="num">{p.stock}</td>
                  <td className="num">{d?.apartado ? d.apartado : <span className="muted">0</span>}</td>
                  <td className="num">{bajo ? <span className="etiqueta vencida">{disponible(p)}</span> : disponible(p)}</td>
                  <td className="num">{p.stock_minimo}</td>
                  {dir && <><td className="num">{costo != null ? pesos(costo) : '—'}</td><td className="num">{util != null ? pesos(util) : '—'}</td>
                    <td className="num">{util != null && Number(p.precio_lista) > 0 ? `${((util / Number(p.precio_lista)) * 100).toFixed(1)}%` : '—'}</td></>}
                  {puedeStock && <td style={{ whiteSpace: 'nowrap' }}>
                    <button className="btn texto chico" onClick={() => setStock(p)}>Stock</button>
                    {Number(p.precio_lista) === 0 && <button className="btn texto chico" onClick={() => setPrecio(p)}>Poner precio</button>}
                    {dir && <button className="btn texto chico" onClick={() => setEditar(p)}>Editar</button>}
                  </td>}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <p className="muted">Precios de lista tomados solo de las hojas «Datos» y «ARTICULOS» del Excel. El precio en dólares es solo de referencia, con el tipo de cambio de arriba.</p>

      {editar && <EditarProducto p={editar === 'nuevo' ? null : editar} costo={editar === 'nuevo' ? undefined : datos.costos.get(editar.codigo)}
        onCerrar={(m) => { setEditar(null); if (m) { setMsg(m); recargar(); } }} />}
      {stock && <AjusteStock p={stock} onCerrar={(m) => { setStock(null); if (m) { setMsg(m); recargar(); } }} />}
      {vistaStock && <VistaStock v={vistaStock} productos={datos.productos} onCerrar={(m, cero) => { setVistaStock(null); if (m) { setMsg(m); recargar(); } if (cero?.length) setEnCero(cero); }} />}
      {enCero && <EnCero lista={enCero} productos={datos.productos} onStock={(p) => setStock(p)} onCerrar={() => { setEnCero(null); recargar(); }} />}
      {precio && <PonerPrecio p={precio} onCerrar={(m) => { setPrecio(null); if (m) { setMsg(m); recargar(); } }} />}
      {vista && <VistaPrevia vista={vista} onCerrar={(m) => { setVista(null); if (m) { setMsg(m); recargar(); } }} />}
    </div>
  );
}

function VistaPrevia({ vista, onCerrar }: { vista: Vista; onCerrar: (msg?: string) => void }) {
  const [motivo, setMotivo] = useState(`Importación de ${vista.archivo}`);
  const [error, setError] = useState('');
  const [enviando, setEnviando] = useState(false);
  const nuevos = vista.filas.filter((f) => f.estado === 'nuevo');
  const cambian = vista.filas.filter((f) => f.estado === 'cambia');
  const bloqueado = vista.errores.length > 0 || nuevos.length + cambian.length === 0;

  async function confirmar() {
    setError(''); setEnviando(true);
    const filas = vista.filas.filter((f) => f.estado !== 'igual').map(({ codigo, nombre, precio_lista, venta_usd_ref, descuento_pct, costo }) =>
      ({ codigo, nombre, precio_lista, venta_usd_ref, descuento_pct, costo }));
    const { data, error: e } = await supabase.rpc('importar_productos', { p_filas: filas, p_motivo: motivo });
    setEnviando(false);
    if (e) { setError(mensajeError(e)); return; }
    const alertas = (data.alertas_stock as { codigo: number; stock: number; stock_minimo: number }[]);
    onCerrar(`Importación lista: ${data.nuevos} nuevos, ${data.actualizados} actualizados.` +
      (data.sin_precio_inactivos.length ? ` ${data.sin_precio_inactivos.length} sin precio quedaron inactivos.` : '') +
      (alertas.length ? ` Alertas de stock: ${alertas.map((a) => `${a.codigo} (${a.stock}/${a.stock_minimo})`).join(', ')}.` : ''));
  }

  return (
    <Modal titulo="Vista previa de importación" onCerrar={() => onCerrar()} ancho>
      <p>
        <span className="etiqueta ok">{nuevos.length} nuevos</span>{' '}
        <span className="etiqueta en_espera">{cambian.length} se actualizan</span>{' '}
        <span className="etiqueta">{vista.filas.length - nuevos.length - cambian.length} sin cambio</span>
      </p>
      {vista.errores.length > 0 && <div className="errores"><b>No se puede importar hasta corregir el Excel:</b><ul>{vista.errores.slice(0, 15).map((x) => <li key={x}>{x}</li>)}</ul></div>}
      {vista.avisos.length > 0 && <div className="aviso"><ul style={{ margin: 0, paddingLeft: 18 }}>{vista.avisos.map((x) => <li key={x}>{x}</li>)}</ul></div>}
      <div className="tabla-caja" style={{ maxHeight: 380, overflowY: 'auto' }}>
        <table className="tabla">
          <thead><tr><th /><th>Código</th><th>Producto</th><th className="num">Precio anterior</th><th className="num">Precio nuevo</th><th className="num">Costo</th><th>Cambia</th></tr></thead>
          <tbody>
            {[...nuevos, ...cambian].map((f) => (
              <tr key={f.codigo}>
                <td><span className={`etiqueta ${f.estado === 'nuevo' ? 'ok' : 'en_espera'}`}>{f.estado}</span></td>
                <td>{f.codigo}</td><td>{f.nombre}</td>
                <td className="num">{f.precio_anterior != null ? pesos(f.precio_anterior) : '—'}</td>
                <td className="num"><b>{pesos(f.precio_lista)}</b></td>
                <td className="num">{f.costo != null ? pesos(f.costo) : '—'}</td>
                <td className="muted">{f.cambios.join(', ')}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="campo" style={{ marginTop: 12 }}><label>Motivo (queda en bitácora) *</label><input value={motivo} onChange={(e) => setMotivo(e.target.value)} /></div>
      {error && <div className="errores">{error}</div>}
      <div className="fila" style={{ justifyContent: 'flex-end', marginTop: 12 }}>
        <button className="btn sec" onClick={() => onCerrar()}>Cancelar</button>
        <button className="btn" disabled={bloqueado || enviando || !motivo.trim()} onClick={confirmar}>{enviando ? 'Importando…' : 'Confirmar importación'}</button>
      </div>
    </Modal>
  );
}

function EditarProducto({ p, costo, onCerrar }: { p: Producto | null; costo?: number; onCerrar: (msg?: string) => void }) {
  const [f, setF] = useState({
    codigo: p ? String(p.codigo) : '', nombre: p?.nombre ?? '', precio: p ? String(p.precio_lista) : '',
    descuento: p?.descuento_distribuidores_pct != null ? String(p.descuento_distribuidores_pct) : '',
    costo: costo != null ? String(costo) : '', activo: p?.activo ?? true, motivo: '',
  });
  const [error, setError] = useState('');
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement>) => setF({ ...f, [k]: e.target.value });
  const cambiaPrecio = !!p && Number(f.precio) !== Number(p.precio_lista);

  async function guardar() {
    setError('');
    if (!f.codigo || !f.nombre.trim() || f.precio === '') { setError('Código, nombre y precio de lista son obligatorios.'); return; }
    if (cambiaPrecio && !f.motivo.trim()) { setError('Escribe el motivo del cambio de precio (queda en bitácora).'); return; }
    const { error: e } = await supabase.rpc('guardar_producto', {
      p_codigo: Number(f.codigo), p_nombre: f.nombre, p_precio: Number(f.precio),
      p_descuento_pct: f.descuento === '' ? null : Number(f.descuento), p_costo: f.costo === '' ? null : Number(f.costo),
      p_activo: f.activo, p_motivo: f.motivo,
    });
    if (e) { setError(mensajeError(e)); return; }
    onCerrar('Insumo guardado.');
  }
  return (
    <Modal titulo={p ? `Editar ${p.codigo}` : 'Agregar insumo'} onCerrar={() => onCerrar()}>
      <div className="rejilla-2">
        <div className="campo"><label>Código *</label><input type="number" value={f.codigo} onChange={set('codigo')} disabled={!!p} /></div>
        <div className="campo"><label>Precio de lista MXN *</label><input type="number" step="0.01" min={0} value={f.precio} onChange={set('precio')} /></div>
        <div className="campo" style={{ gridColumn: '1 / -1' }}><label>Producto *</label><input value={f.nombre} onChange={set('nombre')} /></div>
        <div className="campo"><label>Costo unitario (solo dirección)</label><input type="number" step="0.01" min={0} value={f.costo} onChange={set('costo')} /></div>
        <div className="campo"><label>% descuento distribuidores</label><input type="number" step="0.01" value={f.descuento} onChange={set('descuento')} /></div>
        {cambiaPrecio && <div className="campo" style={{ gridColumn: '1 / -1' }}><label>Motivo del cambio de precio *</label><input value={f.motivo} onChange={set('motivo')} /></div>}
        <label className="fila" style={{ gap: 6 }}><input type="checkbox" checked={f.activo} onChange={(e) => setF({ ...f, activo: e.target.checked })} /> Activo (se puede vender)</label>
      </div>
      {error && <div className="errores">{error}</div>}
      <div className="fila" style={{ justifyContent: 'flex-end', marginTop: 12 }}>
        <button className="btn sec" onClick={() => onCerrar()}>Cancelar</button><button className="btn" onClick={guardar}>Guardar</button>
      </div>
    </Modal>
  );
}

function AjusteStock({ p, onCerrar }: { p: Producto; onCerrar: (msg?: string) => void }) {
  const [stock, setStock] = useState(String(p.stock));
  const [min, setMin] = useState(String(p.stock_minimo));
  const [motivo, setMotivo] = useState('');
  const [error, setError] = useState('');
  async function guardar() {
    const { error: e } = await supabase.rpc('ajustar_stock', { p_codigo: p.codigo, p_stock: parseInt(stock) || 0, p_stock_minimo: parseInt(min) || 0, p_motivo: motivo });
    if (e) setError(mensajeError(e)); else onCerrar('Stock actualizado.');
  }
  return (
    <Modal titulo={`Stock · ${p.codigo}`} onCerrar={() => onCerrar()}>
      <p className="muted">{p.nombre}</p>
      <div className="rejilla-2">
        <div className="campo"><label>Existencias</label><input type="number" min={0} value={stock} onChange={(e) => setStock(e.target.value)} /></div>
        <div className="campo"><label>Stock mínimo (alerta)</label><input type="number" min={0} value={min} onChange={(e) => setMin(e.target.value)} /></div>
        <div className="campo" style={{ gridColumn: '1 / -1' }}><label>Motivo *</label><input value={motivo} onChange={(e) => setMotivo(e.target.value)} placeholder="Conteo físico, entrada de proveedor…" /></div>
      </div>
      {error && <div className="errores">{error}</div>}
      <div className="fila" style={{ justifyContent: 'flex-end', marginTop: 12 }}><button className="btn sec" onClick={() => onCerrar()}>Cancelar</button><button className="btn" onClick={guardar} disabled={!motivo.trim()}>Guardar</button></div>
    </Modal>
  );
}

/** Vista previa de la importación de existencias: qué cambia, qué no existe y errores que bloquean. */
function VistaStock({ v, productos, onCerrar }: { v: VistaStockT; productos: Producto[]; onCerrar: (msg?: string, enCero?: EnCeroT[]) => void }) {
  const [motivo, setMotivo] = useState(`Conteo de existencias (${v.archivo})`);
  const [error, setError] = useState(''); const [enviando, setEnviando] = useState(false);
  const por = new Map(productos.map((p) => [p.codigo, p]));
  const filas = v.filas.map((f) => ({ ...f, p: por.get(f.codigo) }));
  const cambiaMin = (f: typeof filas[number]) => f.minimo != null && f.p && f.p.stock_minimo !== f.minimo;
  const cambian = filas.filter((f) => f.p && (f.p.stock !== f.stock || cambiaMin(f)));
  const conMin = v.filas.some((f) => 'minimo' in f);
  const noExisten = filas.filter((f) => !f.p);
  async function confirmar() {
    setError(''); setEnviando(true);
    const { data, error: e } = await supabase.rpc('importar_stock', { p_filas: v.filas, p_motivo: motivo });
    setEnviando(false);
    if (e) { setError(mensajeError(e)); return; }
    const cero = data.en_cero as EnCeroT[];
    onCerrar(`Existencias importadas: ${data.actualizados} actualizadas, ${data.sin_cambio} sin cambio.` +
      (data.minimos ? ` Stock mínimo puesto en ${data.minimos} producto(s).` : '') +
      (data.no_encontrados.length ? ` Códigos que no están en el catálogo: ${data.no_encontrados.join(', ')}.` : '') +
      (cero.length ? ` ${cero.length} producto(s) quedaron en 0: corrobóralos.` : ''), cero);
  }
  return (
    <Modal titulo="Importar existencias" onCerrar={() => onCerrar()} ancho>
      <p>{v.hoja && <>Hoja «{v.hoja}» · </>}<span className="etiqueta en_espera">{cambian.length} cambian</span>{' '}
        <span className="etiqueta">{filas.length - cambian.length - noExisten.length} sin cambio</span>{' '}
        {noExisten.length > 0 && <span className="etiqueta cancelada">{noExisten.length} no están en el catálogo</span>}</p>
      {v.errores.length > 0 && <div className="errores"><b>Corrige el Excel antes de importar:</b><ul>{v.errores.slice(0, 15).map((x) => <li key={x}>{x}</li>)}</ul></div>}
      {v.avisos.length > 0 && <div className="aviso"><ul style={{ margin: 0, paddingLeft: 18 }}>{v.avisos.slice(0, 15).map((x) => <li key={x}>{x}</li>)}</ul></div>}
      <div className="tabla-caja" style={{ maxHeight: 360, overflowY: 'auto' }}>
        <table className="tabla">
          <thead><tr><th>Código</th><th>Producto</th><th className="num">Antes</th><th className="num">Ahora</th>{conMin && <><th className="num">Mínimo antes</th><th className="num">Mínimo ahora</th></>}</tr></thead>
          <tbody>
            {[...cambian, ...noExisten].map((f) => (
              <tr key={f.codigo}><td><b>{f.codigo}</b></td><td>{f.p?.nombre ?? <span className="etiqueta cancelada">No está en el catálogo</span>}</td>
                <td className="num">{f.p?.stock ?? '—'}</td><td className="num"><b>{f.stock}</b></td>
                {conMin && <><td className="num">{f.p?.stock_minimo ?? '—'}</td><td className="num">{f.minimo == null ? <span className="muted">igual</span> : <b>{f.minimo}</b>}</td></>}</tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="muted">{conMin ? 'La columna MÍNIMO pone el stock mínimo (vacía = se conserva). ' : ''}Los productos que no vengan en el Excel conservan su existencia. Al terminar verás los que quedaron en 0 para corroborarlos.</p>
      <div className="campo"><label htmlFor="is-motivo">Motivo *</label><input id="is-motivo" value={motivo} onChange={(e) => setMotivo(e.target.value)} /></div>
      {error && <div className="errores">{error}</div>}
      <div className="fila" style={{ justifyContent: 'flex-end', marginTop: 12 }}>
        <button className="btn sec" onClick={() => onCerrar()}>Cancelar</button>
        <button className="btn" disabled={v.errores.length > 0 || !v.filas.length || !motivo.trim() || enviando} onClick={confirmar}>{enviando ? 'Importando…' : 'Importar existencias'}</button>
      </div>
    </Modal>
  );
}

/** Después de importar: productos activos en 0 para que almacén corrobore (ajusta a mano o da de baja). */
function EnCero({ lista, productos, onStock, onCerrar }: { lista: EnCeroT[]; productos: Producto[]; onStock: (p: Producto) => void; onCerrar: () => void }) {
  const [bajas, setBajas] = useState<number[]>([]);
  const [motivo, setMotivo] = useState('Ya no se maneja');
  const [error, setError] = useState('');
  async function baja(codigo: number) {
    setError('');
    const { error: e } = await supabase.rpc('baja_producto', { p_codigo: codigo, p_motivo: motivo });
    if (e) setError(mensajeError(e)); else setBajas([...bajas, codigo]);
  }
  return (
    <Modal titulo={`${lista.length} producto(s) quedaron en 0`} onCerrar={onCerrar} ancho>
      <p className="muted">Corrobóralos: si sí hay, ajusta la existencia; si ya no se maneja, dalo de baja (queda inactivo y no aparece para cotizar; su historial se conserva).</p>
      <div className="campo" style={{ maxWidth: 360 }}><label htmlFor="ec-baja">Motivo para dar de baja</label><input id="ec-baja" value={motivo} onChange={(e) => setMotivo(e.target.value)} /></div>
      <div className="tabla-caja" style={{ maxHeight: 380, overflowY: 'auto' }}>
        <table className="tabla">
          <thead><tr><th>Código</th><th>Producto</th><th /></tr></thead>
          <tbody>{lista.map((x) => {
            const p = productos.find((y) => y.codigo === x.codigo);
            return (
              <tr key={x.codigo}><td><b>{x.codigo}</b></td><td>{x.nombre}</td>
                <td style={{ whiteSpace: 'nowrap' }}>{bajas.includes(x.codigo) ? <span className="etiqueta inactivo">dado de baja</span> : <>
                  {p && <button className="btn texto chico" onClick={() => onStock(p)}>Ajustar stock</button>}
                  <button className="btn texto chico" disabled={!motivo.trim()} onClick={() => baja(x.codigo)}>Dar de baja</button></>}</td></tr>
            );
          })}</tbody>
        </table>
      </div>
      {error && <div className="errores">{error}</div>}
      <div className="fila" style={{ justifyContent: 'flex-end', marginTop: 12 }}><button className="btn" onClick={onCerrar}>Listo</button></div>
    </Modal>
  );
}

/** Artículo sin precio (p. ej. 621 y 1000): almacén pone el primer precio y queda activo. Cambios después: dirección. */
function PonerPrecio({ p, onCerrar }: { p: Producto; onCerrar: (msg?: string) => void }) {
  const [precio, setPrecio] = useState('');
  const [motivo, setMotivo] = useState('');
  const [error, setError] = useState('');
  async function guardar() {
    const { error: e } = await supabase.rpc('poner_precio_inicial', { p_codigo: p.codigo, p_precio: Number(precio), p_motivo: motivo });
    if (e) setError(mensajeError(e)); else onCerrar(`Precio de ${p.codigo} guardado: ${pesos(Number(precio))}. Ya se puede cotizar.`);
  }
  return (
    <Modal titulo={`Poner precio · ${p.codigo}`} onCerrar={() => onCerrar()}>
      <p className="muted">{p.nombre}</p>
      <div className="rejilla-2">
        <div className="campo"><label htmlFor="pp-precio">Precio de lista (MXN) *</label><input id="pp-precio" type="number" min={0} step="0.01" value={precio} onChange={(e) => setPrecio(e.target.value)} /></div>
        <div className="campo"><label htmlFor="pp-motivo">Motivo</label><input id="pp-motivo" value={motivo} onChange={(e) => setMotivo(e.target.value)} placeholder="Precio del proveedor…" /></div>
      </div>
      {error && <div className="errores">{error}</div>}
      <div className="fila" style={{ justifyContent: 'flex-end', marginTop: 12 }}><button className="btn sec" onClick={() => onCerrar()}>Cancelar</button><button className="btn" disabled={!(Number(precio) > 0)} onClick={guardar}>Guardar precio</button></div>
    </Modal>
  );
}
