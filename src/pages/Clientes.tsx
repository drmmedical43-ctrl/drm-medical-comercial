import { useMemo, useState } from 'react';
import { supabase, mensajeError } from '../lib/supabase';
import { useAuth } from '../lib/auth';
import { cargarClientes, cargarPerfiles, useCarga } from '../lib/datos';
import { esDireccion } from '../lib/permisos';
import { puedeFacturar } from '../lib/rfc';
import type { Cliente } from '../lib/types';
import Modal from '../components/Modal';
import ClienteForm from '../components/ClienteForm';
import Expediente from '../components/Expediente';

export default function Clientes() {
  const { perfil } = useAuth();
  const dir = esDireccion(perfil?.rol);
  const puedeEditar = dir || perfil?.rol === 'vendedor';
  const { datos, cargando, recargar } = useCarga(async () => {
    const [clientes, perfiles] = await Promise.all([cargarClientes(), cargarPerfiles()]);
    return { clientes, perfiles };
  });
  const [busca, setBusca] = useState('');
  const [editar, setEditar] = useState<Cliente | 'nuevo' | null>(null);
  const [detalle, setDetalle] = useState<Cliente | null>(null);
  const [msg, setMsg] = useState('');

  const filas = useMemo(() => {
    if (!datos) return [];
    const t = busca.toLowerCase();
    return datos.clientes.filter((c) => !t || c.nombre.toLowerCase().includes(t) || (c.rfc ?? '').toLowerCase().includes(t) || c.telefono.includes(t));
  }, [datos, busca]);

  if (cargando || !datos) return <div className="cargando">Cargando clientes…</div>;
  const vendedor = (id: string | null) => datos.perfiles.find((p) => p.id === id);

  async function reasignar(c: Cliente, vendedor_id: string) {
    const { error } = await supabase.from('clientes').update({ vendedor_id }).eq('id', c.id);
    setMsg(error ? mensajeError(error) : 'Cliente reasignado.');
    recargar(); setDetalle(null);
  }

  return (
    <div>
      <div className="fila entre"><h1>Clientes</h1>{puedeEditar && <button className="btn" onClick={() => setEditar('nuevo')}>+ Nuevo cliente</button>}</div>
      {msg && <div className="exito">{msg}</div>}
      <div className="tarjeta"><input className="caja" placeholder="Buscar por nombre, RFC o teléfono…" value={busca} onChange={(e) => setBusca(e.target.value)} /></div>
      <div className="tarjeta tabla-caja">
        <table className="tabla">
          <thead><tr><th>Nombre</th><th>RFC</th><th>Teléfono</th><th>Venta</th>{dir && <th>Vendedor</th>}</tr></thead>
          <tbody>
            {filas.length === 0 && <tr><td colSpan={5} className="muted">Sin clientes.</td></tr>}
            {filas.map((c) => {
              const v = vendedor(c.vendedor_id);
              return (
                <tr key={c.id} className="clic" onClick={() => setDetalle(c)}>
                  <td><b>{c.nombre}</b>{c.tipo_persona && <span className="muted"> · {c.tipo_persona}</span>}</td>
                  <td>{c.rfc ?? <span className="muted">sin RFC</span>}</td><td>{c.telefono}</td>
                  <td>{puedeFacturar(c) ? <span className="etiqueta factura">Factura o remisión</span> : <span className="etiqueta remision">Solo remisión (contado)</span>}</td>
                  {dir && <td>{v?.nombre || v?.usuario || '—'} {v && !v.activo && <span className="etiqueta cancelada">baja</span>}</td>}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {editar && (
        <Modal titulo={editar === 'nuevo' ? 'Nuevo cliente' : 'Editar cliente'} onCerrar={() => setEditar(null)}>
          <ClienteForm inicial={editar === 'nuevo' ? undefined : editar} onCancelar={() => setEditar(null)}
            onGuardado={() => { setEditar(null); setDetalle(null); recargar(); setMsg('Cliente guardado.'); }} />
        </Modal>
      )}
      {detalle && (
        <Modal titulo={detalle.nombre} onCerrar={() => setDetalle(null)} ancho>
          <div className="rejilla-2">
            <div><div className="muted">RFC</div><b>{detalle.rfc ?? 'Sin RFC (contado, solo remisión)'}</b></div>
            <div><div className="muted">Teléfono</div><b>{detalle.telefono}</b></div>
            <div><div className="muted">Dirección de entrega</div>{detalle.direccion}</div>
            <div><div className="muted">Dirección fiscal</div>{detalle.direccion_fiscal ?? '—'}</div>
            <div><div className="muted">Correo</div>{detalle.correo ?? '—'}</div>
            <div><div className="muted">Tipo de persona</div>{detalle.tipo_persona ?? 'Sin definir'}</div>
          </div>
          {dir && (
            <div className="campo" style={{ marginTop: 12, maxWidth: 320 }}>
              <label>Vendedor asignado</label>
              <select value={detalle.vendedor_id ?? ''} onChange={(e) => reasignar(detalle, e.target.value)}>
                <option value="" disabled>—</option>
                {datos.perfiles.filter((p) => p.rol === 'vendedor' && (p.activo || p.id === detalle.vendedor_id)).map((p) => (
                  <option key={p.id} value={p.id}>{p.nombre || p.usuario}{p.activo ? '' : ' (baja)'}</option>
                ))}
              </select>
            </div>
          )}
          <div className="tarjeta" style={{ marginTop: 14 }}><Expediente cliente={detalle} /></div>
          {puedeEditar && <div className="fila" style={{ justifyContent: 'flex-end' }}><button className="btn sec" onClick={() => setEditar(detalle)}>Editar datos</button></div>}
        </Modal>
      )}
    </div>
  );
}
