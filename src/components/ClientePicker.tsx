import { useMemo, useState } from 'react';
import type { Cliente } from '../lib/types';
import { puedeFacturar } from '../lib/rfc';
import Modal from './Modal';
import ClienteForm from './ClienteForm';
import AgregarCelular from './AgregarCelular';

/** Selecciona un cliente existente o registra uno nuevo. */
export default function ClientePicker({ clientes, valor, onCambio, onNuevo, bloqueado }: {
  clientes: Cliente[]; valor: number | null; onCambio: (id: number) => void;
  /** Cliente recién registrado, o el elegido con su celular ya agregado: reemplaza al de la lista con el mismo id. */
  onNuevo: (c: Cliente) => void; bloqueado?: boolean;
}) {
  const [busca, setBusca] = useState('');
  const [nuevo, setNuevo] = useState(false);
  const sel = clientes.find((c) => c.id === valor);
  const filtrados = useMemo(() => {
    const t = busca.trim().toLowerCase();
    if (!t) return [];
    return clientes.filter((c) => c.nombre.toLowerCase().includes(t) || (c.rfc ?? '').toLowerCase().includes(t) || (c.telefono ?? '').includes(t)).slice(0, 8);
  }, [busca, clientes]);

  return (
    <div className="tarjeta celeste" style={{ marginBottom: 12 }}>
      {sel ? (
        <>
        <div className="fila entre">
          <div>
            <div className="titulo" style={{ fontSize: '1rem' }}>{sel.nombre}</div>
            <div className="muted">{sel.rfc ? <>RFC <b>{sel.rfc}</b></> : 'Sin RFC: solo remisión de contado'}{sel.telefono && <> · Tel. {sel.telefono}</>}</div>
            {sel.contacto_nombre && <div className="muted">Contacto: {sel.contacto_nombre} ({sel.contacto_puesto})</div>}
            {sel.direccion_fiscal && <div className="muted">Dirección fiscal: {sel.direccion_fiscal}</div>}
          </div>
          <div className="fila">
            {sel.prospecto && <span className="etiqueta en_espera">Prospecto</span>}
            {!puedeFacturar(sel) && <span className="etiqueta remision">Sin datos fiscales</span>}
            {!bloqueado && <button className="btn sec chico" onClick={() => onCambio(0)}>Cambiar cliente</button>}
          </div>
        </div>
        {!sel.telefono && <AgregarCelular key={sel.id} cliente={sel} onGuardado={onNuevo} />}
        </>
      ) : (
        <div>
          <div className="fila" style={{ flexWrap: 'nowrap' }}>
            <input className="caja" placeholder="Buscar cliente (nombre, RFC o teléfono)…" value={busca} onChange={(e) => setBusca(e.target.value)} />
            <button className="btn chico" onClick={() => setNuevo(true)}>+ Nuevo</button>
          </div>
          {filtrados.length > 0 && (
            <div className="resultados" style={{ background: '#fff', borderRadius: 8, marginTop: 6 }}>
              {filtrados.map((c) => (
                <div key={c.id} className="res" style={{ padding: 8, cursor: 'pointer', borderBottom: '1px solid #eef3f8' }} onClick={() => { onCambio(c.id); setBusca(''); }}>
                  <b>{c.nombre}</b> <span className="muted">· {c.rfc ?? 'sin RFC'}</span>
                </div>
              ))}
            </div>
          )}
          {busca && filtrados.length === 0 && <div className="muted" style={{ marginTop: 6 }}>No existe; regístralo con «+ Nuevo».</div>}
        </div>
      )}
      {nuevo && (
        <Modal titulo="Registrar cliente" onCerrar={() => setNuevo(false)}>
          <ClienteForm onCancelar={() => setNuevo(false)} onGuardado={(c) => { setNuevo(false); onNuevo(c); }} />
        </Modal>
      )}
    </div>
  );
}
