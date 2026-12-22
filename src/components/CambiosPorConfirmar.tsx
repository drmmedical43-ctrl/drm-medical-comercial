import { useState } from 'react';
import { supabase, mensajeError } from '../lib/supabase';
import { fechaHora } from '../lib/format';
import type { CambioTipoCliente, Cliente, Perfil } from '../lib/types';

/** gerente_comercial y director: peticiones de las vendedoras para pasar entre clientes y prospectos. Sale en Flujo de trabajo y en Clientes. */
export default function CambiosPorConfirmar({ cambios, clientes, perfiles, onListo }: {
  cambios: CambioTipoCliente[]; clientes: Cliente[]; perfiles: Pick<Perfil, 'id' | 'nombre' | 'usuario'>[]; onListo: (m: string) => void;
}) {
  const pendientes = cambios.filter((k) => k.estado === 'pendiente');
  if (!pendientes.length) return null;
  const quien = (id: string | null) => { const p = perfiles.find((x) => x.id === id); return p ? (p.nombre || p.usuario) : '—'; };
  return (
    <section data-testid="cambios-tipo">
      <h2>Cambios entre prospectos y clientes por confirmar</h2>
      {pendientes.map((k) => <Peticion key={k.id} k={k} nombre={clientes.find((c) => c.id === k.cliente_id)?.nombre ?? '—'} quien={quien(k.solicitado_por) ?? '—'} onListo={onListo} />)}
    </section>
  );
}

function Peticion({ k, nombre, quien, onListo }: { k: CambioTipoCliente; nombre: string; quien: string; onListo: (m: string) => void }) {
  const [rechazar, setRechazar] = useState(false);
  const [nota, setNota] = useState('');
  const [error, setError] = useState('');
  const [trabajando, setTrabajando] = useState(false);
  const [de, a] = k.a_prospecto ? ['clientes', 'prospectos'] : ['prospectos', 'clientes'];
  async function resolver(confirmar: boolean) {
    setError(''); setTrabajando(true);
    const { error: e } = await supabase.rpc('resolver_cambio_tipo_cliente', { p_cambio: k.id, p_confirmar: confirmar, p_nota: confirmar ? null : nota });
    setTrabajando(false);
    if (e) { setError(mensajeError(e)); return; }
    onListo(confirmar ? `«${nombre}» pasó a ${a}.` : `«${nombre}» se queda en ${de}. La vendedora ve tu nota.`);
  }
  return (
    <div className="tarjeta" style={{ borderLeft: '4px solid var(--alerta)' }}>
      <div className="fila entre">
        <div><b>{nombre}</b> · de {de} a <b>{a}</b>
          <div>«{k.motivo}»</div>
          <div className="muted">{quien} · {fechaHora(k.solicitado_en)}</div></div>
        {!rechazar && (
          <div className="fila">
            <button className="btn texto chico" disabled={trabajando} onClick={() => setRechazar(true)}>No aceptar</button>
            <button className="btn chico" disabled={trabajando} onClick={() => resolver(true)}>✓ Confirmar</button>
          </div>
        )}
      </div>
      {rechazar && (
        <div className="fila" style={{ marginTop: 8 }}>
          <input className="caja" style={{ flex: 1, minWidth: 200 }} aria-label={`Por qué no: ${nombre}`} placeholder="Por qué no (lo ve la vendedora)" value={nota} onChange={(e) => setNota(e.target.value)} />
          <button className="btn texto chico" onClick={() => { setRechazar(false); setError(''); }}>Regresar</button>
          <button className="btn peligro chico" disabled={!nota.trim() || trabajando} onClick={() => resolver(false)}>No aceptar</button>
        </div>
      )}
      {error && <div className="errores">{error}</div>}
    </div>
  );
}
