import { useMemo, useState } from 'react';
import { supabase, mensajeError } from '../lib/supabase';
import { useAuth } from '../lib/auth';
import { cargarCambiosTipo, cargarClientes, cargarPerfiles, useCarga } from '../lib/datos';
import { esDireccion, tieneRol } from '../lib/permisos';
import { infoPendiente, puedeFacturar } from '../lib/rfc';
import type { CambioTipoCliente, Cliente, Perfil } from '../lib/types';
import Modal from '../components/Modal';
import ClienteForm, { TIPO_CLIENTE } from '../components/ClienteForm';
import CambiosPorConfirmar from '../components/CambiosPorConfirmar';
import AgregarCelular from '../components/AgregarCelular';
import Expediente from '../components/Expediente';
import ImportarExcel from '../components/ImportarExcel';
import { COLUMNAS_CLIENTES } from '../lib/importarTablas';
import { pesos } from '../lib/format';

export default function Clientes() {
  const { perfil } = useAuth();
  const dir = esDireccion(perfil);
  const puedeEditar = dir || tieneRol(perfil, 'vendedor');
  const { datos, error, recargar } = useCarga(async () => {
    const [clientes, perfiles, cambios] = await Promise.all([cargarClientes(), cargarPerfiles(), puedeEditar ? cargarCambiosTipo() : Promise.resolve([])]);
    return { clientes, perfiles, cambios };
  });
  const [busca, setBusca] = useState('');
  const [editar, setEditar] = useState<Cliente | 'nuevo' | null>(null);
  const [detalle, setDetalle] = useState<Cliente | null>(null);
  const [msg, setMsg] = useState('');
  const [eliminar, setEliminar] = useState<Cliente | null>(null);
  const [verProspectos, setVerProspectos] = useState(false);
  const [soloPendientes, setSoloPendientes] = useState(false);
  const veProspectos = dir || tieneRol(perfil, 'vendedor');

  const filas = useMemo(() => {
    if (!datos) return [];
    const t = busca.toLowerCase();
    return datos.clientes.filter((c) => (c.prospecto ?? false) === verProspectos).filter((c) => !soloPendientes || infoPendiente(c).length > 0).filter((c) => !t || c.nombre.toLowerCase().includes(t) || (c.rfc ?? '').toLowerCase().includes(t) || (c.telefono ?? '').includes(t) || (c.contacto_nombre ?? '').toLowerCase().includes(t));
  }, [datos, busca, verProspectos, soloPendientes]);

  if (error && !datos) return <div className="errores">No se pudieron cargar los clientes: {error}</div>;
  // Al recargar se conserva lo que ya estaba en pantalla (una ventana abierta no pierde lo escrito).
  if (!datos) return <div className="cargando">Cargando clientes…</div>;
  const vendedor = (id: string | null) => datos.perfiles.find((p) => p.id === id);

  const conPendientes = datos.clientes.filter((c) => infoPendiente(c).length > 0);
  // Con el filtro puesto, las pestañas cuentan solo los que tienen información pendiente.
  const contados = soloPendientes ? conPendientes : datos.clientes;
  const otrosPendientes = (c: Cliente) => infoPendiente(c).filter((x) => x !== 'celular');   // el celular lleva su propia alerta

  const pendiente = (c: Cliente) => datos.cambios.find((k) => k.cliente_id === c.id && k.estado === 'pendiente');

  /** Se pidió, se retiró o (dirección) ya se aplicó el cambio desde «Editar datos». */
  function cambioTipo(c: Cliente, k: CambioTipoCliente) {
    if (k.estado === 'aprobado') {
      const nuevo = { ...c, prospecto: k.a_prospecto };
      setEditar(nuevo); setDetalle(nuevo); setVerProspectos(k.a_prospecto);
    }
    recargar();
  }

  async function reasignar(c: Cliente, vendedor_id: string) {
    const { error } = await supabase.from('clientes').update({ vendedor_id }).eq('id', c.id);
    setMsg(error ? mensajeError(error) : 'Cliente reasignado.');
    recargar(); setDetalle(null);
  }

  return (
    <div>
      <div className="fila entre"><h1>Clientes</h1>{puedeEditar && (
        <div className="fila">
          <ImportarExcel boton="📥 Importar clientes (Excel)" titulo="Importar clientes que ya tenías" queEs="clientes" columnas={COLUMNAS_CLIENTES}
            rpc="importar_clientes" plantilla="/plantillas/plantilla_clientes.xlsx" onListo={recargar}
            explicacion={<>Para pasar tu cartera de clientes a la app: entran como <b>clientes en base de datos</b> (no prospectos){dir ? '' : ' y a tu nombre'}. Obligatorias: <b>Nombre y Celular</b>; también <b>Dirección</b> de entrega. Opcionales: Correo, Tipo de persona (PF/PM), RFC, Dirección fiscal{dir ? ', Vendedor' : ''}, Veces que ha comprado y Monto facturado (su historial antes de la app; no toca existencias). Los que ya existan (mismo RFC, o mismo nombre y celular) no se duplican.</>}
            vista={[{ titulo: 'Nombre', valor: (f) => String(f.nombre ?? '') }, { titulo: 'Celular', valor: (f) => String(f.celular ?? '') },
              { titulo: 'Dirección', valor: (f) => String(f.direccion ?? '') }, { titulo: 'RFC', valor: (f) => String(f.rfc ?? '') },
              ...(dir ? [{ titulo: 'Vendedor', valor: (f: Record<string, unknown>) => String(f.vendedor ?? '') }] : [])]} />
          <button className="btn" onClick={() => setEditar('nuevo')}>+ Nuevo cliente</button>
        </div>
      )}</div>
      {msg && <div className="exito">{msg}</div>}
      {dir && <ClientesDeBajas clientes={datos.clientes} perfiles={datos.perfiles} onListo={(m) => { setMsg(m); recargar(); }} />}
      {dir && <CambiosPorConfirmar cambios={datos.cambios} clientes={datos.clientes} perfiles={datos.perfiles} onListo={(m) => { setMsg(m); recargar(); }} />}
      {(conPendientes.length > 0 || soloPendientes) && (
        <div style={{ margin: '12px 0' }}>
          <button className={`burbuja ${soloPendientes ? 'activa' : ''}`} aria-pressed={soloPendientes} onClick={() => setSoloPendientes(!soloPendientes)}>
            ⚠ Información pendiente <b>{conPendientes.length}</b>{soloPendientes && <span> · ✕ Ver todos</span>}</button>
        </div>
      )}
      {veProspectos && (
        <div className="segmentos" style={{ marginBottom: 8 }}>
          <button className={!verProspectos ? 'activo' : ''} onClick={() => setVerProspectos(false)}>Clientes ({contados.filter((c) => !c.prospecto).length})</button>
          <button className={verProspectos ? 'activo' : ''} onClick={() => setVerProspectos(true)}>Prospectos ({contados.filter((c) => c.prospecto).length})</button>
        </div>
      )}
      {verProspectos && <p className="muted">Prospectos: clientes con cotización que aún no tienen un pedido confirmado. Pasan a Clientes cuando Cobranza acepta su pedido de contado o se autoriza uno financiado. Si ya era cliente, en «Editar datos» está «Pasar a clientes» (lo confirma el gerente).</p>}
      <div className="tarjeta"><input className="caja" placeholder="Buscar por nombre, contacto, RFC o teléfono…" value={busca} onChange={(e) => setBusca(e.target.value)} /></div>
      <div className="tarjeta tabla-caja">
        <table className="tabla">
          <thead><tr><th>Nombre</th><th>RFC</th><th>Teléfono</th><th>Venta</th>{dir && <th>Vendedor</th>}</tr></thead>
          <tbody>
            {filas.length === 0 && <tr><td colSpan={5} className="muted">{verProspectos ? 'Sin prospectos' : 'Sin clientes'}{soloPendientes ? ' con información pendiente' : ''}.</td></tr>}
            {filas.map((c) => {
              const v = vendedor(c.vendedor_id);
              return (
                <tr key={c.id} className="clic" onClick={() => { setMsg(''); setDetalle(c); }}>
                  <td><b>{c.nombre}</b>{c.tipo_persona && <span className="muted"> · {c.tipo_persona}</span>}
                    {pendiente(c) && <span className="etiqueta en_espera" style={{ marginLeft: 6 }}>Por pasar a {pendiente(c)!.a_prospecto ? 'prospectos' : 'clientes'}</span>}
                    {c.contacto_nombre && <div className="muted">Contacto: {c.contacto_nombre} ({c.contacto_puesto})</div>}
                    {otrosPendientes(c).length > 0 && <div className="falta">⚠ Falta: {otrosPendientes(c).join(', ')}</div>}</td>
                  <td>{c.rfc ?? <span className="muted">sin RFC</span>}</td><td>{c.telefono ?? <span className="etiqueta en_espera">⚠ Falta celular</span>}</td>
                  <td>{puedeFacturar(c) ? <span className="etiqueta factura">Factura o remisión</span> : <span className="etiqueta remision">Solo remisión (contado)</span>}</td>
                  {dir && <td>{v?.nombre || v?.usuario || '—'} {v && !v.activo && <span className="etiqueta cancelada">baja</span>}</td>}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {detalle && (
        <Modal titulo={detalle.nombre} onCerrar={() => setDetalle(null)} ancho>
          {msg && <div className="exito">{msg}</div>}
          {otrosPendientes(detalle).length > 0 && (
            <div className="aviso fila entre" data-testid="info-pendiente"><span><b>⚠ Información pendiente:</b> {otrosPendientes(detalle).join(', ')}.</span>
              {puedeEditar && <button className="btn chico" onClick={() => setEditar(detalle)}>Completar</button>}</div>
          )}
          {!detalle.telefono && <AgregarCelular cliente={detalle} onGuardado={puedeEditar ? (c) => { setDetalle(c); recargar(); setMsg('Celular guardado.'); } : undefined} />}
          <div className="rejilla-2">
            <div><div className="muted">RFC</div><b>{detalle.rfc ?? 'Sin RFC (contado, solo remisión)'}</b></div>
            <div><div className="muted">Teléfono</div><b>{detalle.telefono ?? 'Sin celular'}</b></div>
            <div><div className="muted">Tipo de cliente</div>{detalle.tipo_cliente ? TIPO_CLIENTE[detalle.tipo_cliente]
              : <>Sin definir{puedeEditar && <button className="btn sec chico" style={{ marginLeft: 8 }} onClick={() => setEditar(detalle)}>Elegir clínica o persona física</button>}</>}</div>
            {detalle.contacto_nombre && <div><div className="muted">Contacto</div><b>{detalle.contacto_nombre}</b> · {detalle.contacto_puesto}</div>}
            <div><div className="muted">Dirección de entrega</div>{detalle.direccion}</div>
            <div><div className="muted">Dirección fiscal</div>{detalle.direccion_fiscal ?? '—'}</div>
            <div><div className="muted">Correo</div>{detalle.correo ?? '—'}</div>
            <div><div className="muted">Tipo de persona</div>{detalle.tipo_persona ?? 'Sin definir'}</div>
            <div><div className="muted">Está en</div>{detalle.prospecto ? 'Prospectos' : 'Clientes'}{pendiente(detalle) && <span className="etiqueta en_espera" style={{ marginLeft: 6 }}>Por confirmar: pasar a {pendiente(detalle)!.a_prospecto ? 'prospectos' : 'clientes'}</span>}</div>
            {!detalle.prospecto && (detalle.compras_previas != null || detalle.monto_facturado_previo != null) && (
              <div data-testid="historial-previo"><div className="muted">Antes de la app</div>
                <b>{detalle.compras_previas ?? '—'} compra(s)</b> · facturado {detalle.monto_facturado_previo != null ? pesos(detalle.monto_facturado_previo) : '—'}</div>
            )}
          </div>
          {dir && (
            <div className="campo" style={{ marginTop: 12, maxWidth: 320 }}>
              <label>Vendedor asignado</label>
              <select value={detalle.vendedor_id ?? ''} onChange={(e) => reasignar(detalle, e.target.value)}>
                <option value="" disabled>—</option>
                {datos.perfiles.filter((p) => tieneRol(p, 'vendedor') && (p.activo || p.id === detalle.vendedor_id)).map((p) => (
                  <option key={p.id} value={p.id}>{p.nombre || p.usuario}{p.activo ? '' : ' (baja)'}</option>
                ))}
              </select>
            </div>
          )}
          <div className="tarjeta" style={{ marginTop: 14 }}><Expediente cliente={detalle} /></div>
          <div className="fila" style={{ justifyContent: 'flex-end' }}>
            {tieneRol(perfil, 'director') && <button className="btn texto" style={{ color: 'var(--error)' }} onClick={() => setEliminar(detalle)}>Eliminar cliente</button>}
            {puedeEditar && <button className="btn sec" onClick={() => setEditar(detalle)}>Editar datos</button>}
          </div>
        </Modal>
      )}
      {/* Va después de la ficha: las ventanas comparten z-index y queda enfrente la última que se dibuja. */}
      {editar && (
        <Modal titulo={editar === 'nuevo' ? 'Nuevo cliente' : 'Editar cliente'} onCerrar={() => setEditar(null)}>
          <ClienteForm inicial={editar === 'nuevo' ? undefined : editar} cambios={editar === 'nuevo' ? undefined : datos.cambios.filter((k) => k.cliente_id === editar.id)}
            onCambioTipo={editar === 'nuevo' ? undefined : (k) => cambioTipo(editar, k)} onCancelar={() => setEditar(null)}
            onGuardado={(c) => { setDetalle(editar === 'nuevo' ? null : c); setEditar(null); recargar(); setMsg('Cliente guardado.'); }} />
        </Modal>
      )}
      {eliminar && <EliminarCliente c={eliminar} onCerrar={(m) => { setEliminar(null); if (m) { setDetalle(null); setMsg(m); recargar(); } }} />}
    </div>
  );
}

/** Solo el director. La base revisa que el cliente no tenga ventas, créditos, cuentas ni rentas, y guarda la nota en bitácora. */
function EliminarCliente({ c, onCerrar }: { c: Cliente; onCerrar: (m?: string) => void }) {
  const [motivo, setMotivo] = useState('');
  const [error, setError] = useState('');
  const [trabajando, setTrabajando] = useState(false);
  async function confirmar() {
    setError(''); setTrabajando(true);
    const { data: rutas, error: e } = await supabase.rpc('eliminar_cliente', { p_id: c.id, p_motivo: motivo });
    if (e) { setTrabajando(false); setError(mensajeError(e)); return; }
    if (Array.isArray(rutas) && rutas.length) await supabase.storage.from('expediente').remove(rutas as string[]);
    setTrabajando(false);
    onCerrar(`Cliente «${c.nombre}» eliminado. La nota quedó en bitácora.`);
  }
  return (
    <Modal titulo="Eliminar cliente" onCerrar={() => onCerrar()}>
      <p>Vas a eliminar a <b>{c.nombre}</b> con sus cotizaciones y su expediente. No se puede deshacer.</p>
      <p className="muted">Si el cliente ya tiene ventas, créditos, cuentas o rentas, no se elimina, para no perder ese historial.</p>
      <div className="campo"><label htmlFor="ec-motivo">¿Por qué se elimina? *</label>
        <input id="ec-motivo" value={motivo} onChange={(e) => setMotivo(e.target.value)} placeholder="Ej. lo puse de ejemplo" /></div>
      {error && <div className="errores">{error}</div>}
      <div className="fila" style={{ justifyContent: 'flex-end', marginTop: 12 }}>
        <button className="btn sec" onClick={() => onCerrar()}>Cancelar</button>
        <button className="btn peligro" disabled={!motivo.trim() || trabajando} onClick={confirmar}>{trabajando ? 'Eliminando…' : 'Eliminar'}</button>
      </div>
    </Modal>
  );
}

/** Vendedores dados de baja que aún tienen clientes: «Pasar todos sus clientes a…» (director y gerente). */
function ClientesDeBajas({ clientes, perfiles, onListo }: { clientes: Cliente[]; perfiles: Perfil[]; onListo: (m: string) => void }) {
  const bajas = perfiles.filter((p) => tieneRol(p, 'vendedor') && !p.activo).map((p) => ({ p, n: clientes.filter((c) => c.vendedor_id === p.id).length })).filter((x) => x.n > 0);
  const activos = perfiles.filter((p) => tieneRol(p, 'vendedor') && p.activo);
  const [a, setA] = useState<Record<string, string>>({});
  const [motivo, setMotivo] = useState<Record<string, string>>({});
  const [error, setError] = useState('');
  if (!bajas.length) return null;
  async function pasar(de: Perfil) {
    setError('');
    const { data, error: e } = await supabase.rpc('reasignar_clientes', { p_de: de.id, p_a: a[de.id], p_motivo: motivo[de.id] ?? '' });
    if (e) { setError(mensajeError(e)); return; }
    const destino = activos.find((x) => x.id === a[de.id]);
    onListo(`${data} cliente(s) de ${de.nombre || de.usuario} pasaron a ${destino?.nombre || destino?.usuario}.`);
  }
  return (
    <div className="aviso" data-testid="clientes-bajas">
      {bajas.map(({ p, n }) => (
        <div key={p.id} className="fila" style={{ marginBottom: 6 }}>
          <span><b>{p.nombre || p.usuario}</b> (dado de baja) tiene <b>{n}</b> cliente(s).</span>
          <select aria-label={`Pasar clientes de ${p.nombre || p.usuario} a`} value={a[p.id] ?? ''} onChange={(e) => setA({ ...a, [p.id]: e.target.value })}>
            <option value="">Pasar todos sus clientes a…</option>
            {activos.map((v) => <option key={v.id} value={v.id}>{v.nombre || v.usuario}</option>)}
          </select>
          <input className="caja" style={{ maxWidth: 220 }} aria-label={`Motivo ${p.nombre || p.usuario}`} placeholder="Motivo" value={motivo[p.id] ?? ''} onChange={(e) => setMotivo({ ...motivo, [p.id]: e.target.value })} />
          <button className="btn chico" disabled={!a[p.id] || !(motivo[p.id] ?? '').trim()} onClick={() => pasar(p)}>Pasar</button>
        </div>
      ))}
      {error && <div className="errores">{error}</div>}
    </div>
  );
}
