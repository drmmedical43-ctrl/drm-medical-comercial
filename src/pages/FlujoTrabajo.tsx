import { useState } from 'react';
import { supabase, mensajeError } from '../lib/supabase';
import { useAuth } from '../lib/auth';
import { q, useCarga } from '../lib/datos';
import { ESTADO_CRED, fechaHora, pesos } from '../lib/format';
import { nivelCredito, PLAZO } from '../lib/credito';
import type { Cliente, Credito, Solicitud, SolicitudItem } from '../lib/types';
import DetalleSolicitud from '../components/DetalleSolicitud';

/**
 * «Flujo de trabajo» del vendedor: solo créditos en revisión y respuestas con algo faltante o aviso importante.
 * Un «aceptado» normal no aparece aquí (no hay nada que hacer).
 */
export function visibleEnFlujo(cr: Pick<Credito, 'estado' | 'aviso_importante' | 'vendedor_visto_en' | 'ajuste_en'>): boolean {
  if (cr.estado === 'en_revision') return true;
  if (cr.estado === 'aceptado_monto_menor' && !cr.ajuste_en) return true;   // falta cubrir la diferencia
  if (cr.vendedor_visto_en) return false;
  return cr.estado === 'no_aceptado' || cr.aviso_importante;
}

export default function FlujoTrabajo() {
  const { perfil } = useAuth();
  const { datos, recargar } = useCarga(async () => {
    const creditos = await q<Credito[]>(supabase.from('creditos').select('*').order('id', { ascending: false }));
    const vis = creditos.filter(visibleEnFlujo);
    const ids = vis.map((c) => c.solicitud_id);
    const [sols, clientes] = await Promise.all([
      ids.length ? q<Solicitud[]>(supabase.from('solicitudes').select('*').in('id', ids).eq('vendedor_id', perfil!.id)) : Promise.resolve([] as Solicitud[]),
      q<Cliente[]>(supabase.from('clientes').select('*')),
    ]);
    return vis.map((cr) => ({ cr, s: sols.find((s) => s.id === cr.solicitud_id), cliente: clientes.find((c) => c.id === cr.cliente_id) }))
      .filter((x) => x.s) as { cr: Credito; s: Solicitud; cliente?: Cliente }[];
  });
  if (!datos) return <div className="cargando">Cargando…</div>;
  return (
    <div>
      <h1>Flujo de trabajo</h1>
      <p className="muted">Tus solicitudes de crédito en revisión y las respuestas de Cobranza que necesitan algo de ti.</p>
      {datos.length === 0 && <div className="tarjeta muted">Nada pendiente. 🎉</div>}
      {datos.map((x) => <Aviso key={x.cr.id} cr={x.cr} s={x.s} cliente={x.cliente} onCambio={recargar} />)}
    </div>
  );
}

function Aviso({ cr, s, cliente, onCambio }: { cr: Credito; s: Solicitud; cliente?: Cliente; onCambio: () => void }) {
  const [ver, setVer] = useState(false);
  const [error, setError] = useState('');
  const falta = cr.estado === 'aceptado_monto_menor' && !cr.ajuste_en;
  const clase = cr.estado === 'no_aceptado' ? 'cancelada' : cr.estado === 'en_revision' ? 'en_espera' : falta ? 'por_vencer' : 'ok';
  async function visto() {
    const { error: e } = await supabase.rpc('marcar_aviso_credito_visto', { p_credito: cr.id });
    if (e) { setError(mensajeError(e)); return; }
    onCambio();
  }
  return (
    <div className="tarjeta" style={{ borderLeft: `4px solid ${cr.estado === 'no_aceptado' ? 'var(--error)' : falta ? 'var(--alerta)' : 'var(--azul-3)'}` }}>
      <div className="fila entre">
        <div><b>{s.folio}</b> · {cliente?.nombre ?? '—'}
          <div className="muted">Financiado {pesos(cr.monto_financiado)} · nivel {cr.nivel} · {fechaHora(cr.estado === 'en_revision' ? cr.creado_en : cr.decidido_en)}</div></div>
        <span className={`etiqueta ${clase}`}>{ESTADO_CRED[cr.estado]}</span>
      </div>
      {cr.estado === 'en_revision' && <p className="muted">Cobranza lo está revisando{cr.requiere_autorizacion_especial ? ' (el cliente tiene saldo abierto: requiere autorización especial)' : ''}.</p>}
      {cr.notas_para_vendedor && <div className={cr.estado === 'no_aceptado' ? 'errores' : 'aviso'} style={{ marginTop: 8 }}>📝 {cr.notas_para_vendedor}</div>}
      {falta && <CubrirMontoMenor cr={cr} s={s} onCambio={onCambio} />}
      <div className="fila" style={{ justifyContent: 'flex-end', marginTop: 8 }}>
        <button className="btn texto chico" onClick={() => setVer(true)}>Ver solicitud</button>
        {cr.estado !== 'en_revision' && !falta && <button className="btn sec chico" onClick={visto}>Enterado</button>}
      </div>
      {error && <div className="errores">{error}</div>}
      {ver && <DetalleSolicitud id={s.id} onCerrar={(c) => { setVer(false); if (c) onCambio(); }} />}
    </div>
  );
}

/** Regla 2026-12-08: la diferencia se cubre con más anticipo; si no, se recorta el pedido. La base valida y decide. */
function CubrirMontoMenor({ cr, s, onCambio }: { cr: Credito; s: Solicitud; onCambio: () => void }) {
  const { datos: items } = useCarga(() => q<SolicitudItem[]>(supabase.from('solicitud_items').select('*').eq('solicitud_id', s.id).order('id')), [s.id]);
  const [modo, setModo] = useState<'anticipo' | 'recorte'>('anticipo');
  const minimo = Math.max(0, Number(s.total) - Number(cr.monto_aprobado));
  const [anticipo, setAnticipo] = useState(String(minimo.toFixed(2)));
  const [cant, setCant] = useState<Record<number, number>>({});
  const [motivo, setMotivo] = useState('');
  const [error, setError] = useState('');
  if (!items) return null;
  const esFactura = s.tipo === 'factura';
  const sub = items.reduce((t, i) => t + (cant[i.id] ?? i.cantidad) * Number(i.precio_unitario), 0);
  const totalRecorte = Math.round((sub + (esFactura ? Math.round(sub * 16) / 100 : 0)) * 100) / 100;
  const financiado = modo === 'anticipo' ? Number(s.total) - Number(anticipo || 0) : totalRecorte - Number(s.anticipo);
  const alcanza = financiado <= Number(cr.monto_aprobado) + 0.001;
  // Regla 2026-12-09: ya aprobado, si baja a $10,000 o menos se abre igual con nivel C (la base decide).
  const nivel = nivelCredito(financiado) === 'contado' ? 'C' : nivelCredito(financiado);

  async function cubrir() {
    setError('');
    const { error: e } = await supabase.rpc('cubrir_monto_menor', {
      p_solicitud: s.id, p_anticipo: modo === 'anticipo' ? Number(anticipo) : null,
      p_cantidades: modo === 'recorte' ? items!.map((i) => ({ solicitud_item_id: i.id, cantidad: cant[i.id] ?? i.cantidad })) : null, p_motivo: motivo,
    });
    if (e) { setError(mensajeError(e)); return; }
    onCambio();
  }
  return (
    <div className="tarjeta celeste" style={{ marginTop: 8 }}>
      <b>Cobranza aprobó {pesos(cr.monto_aprobado)} de {pesos(cr.monto_financiado)}.</b> Faltan <b>{pesos(Number(cr.monto_financiado) - Number(cr.monto_aprobado))}</b>: súbelo al anticipo o, si el cliente no puede, recorta el pedido.
      <div className="segmentos" style={{ margin: '8px 0' }}>
        <button className={modo === 'anticipo' ? 'activo' : ''} onClick={() => setModo('anticipo')}>Más anticipo</button>
        <button className={modo === 'recorte' ? 'activo' : ''} onClick={() => setModo('recorte')}>Recortar pedido</button>
      </div>
      {modo === 'anticipo' ? (
        <div className="fila">
          <label className="campo"><span>Anticipo total (hoy {pesos(s.anticipo)}; mínimo {pesos(minimo)})</span>
            <input className="caja" type="number" min={0} step="0.01" aria-label="Anticipo nuevo" value={anticipo} onChange={(e) => setAnticipo(e.target.value)} /></label>
        </div>
      ) : (
        <table className="tabla">
          <thead><tr><th>Código</th><th>Producto</th><th className="num">Precio congelado</th><th className="num">Cantidad</th></tr></thead>
          <tbody>{items.map((i) => (
            <tr key={i.id}><td><b>{i.producto_codigo}</b></td><td>{i.descripcion}</td><td className="num">{pesos(i.precio_unitario)}</td>
              <td className="num"><input className="caja" style={{ width: 80 }} type="number" min={0} max={i.cantidad} aria-label={`Cantidad ${i.producto_codigo}`}
                value={cant[i.id] ?? i.cantidad} onChange={(e) => setCant({ ...cant, [i.id]: Math.min(i.cantidad, Math.max(0, parseInt(e.target.value) || 0)) })} /></td></tr>
          ))}</tbody>
        </table>
      )}
      <p className={alcanza ? 'muted' : 'errores'}>Financiado quedaría en <b>{pesos(financiado)}</b>{alcanza ? ` · nivel ${nivel}${`, ${PLAZO[nivel]} días`}` : ` · aún pasa del aprobado por ${pesos(financiado - Number(cr.monto_aprobado))}`}</p>
      <div className="fila">
        <input className="caja" style={{ flex: 1, minWidth: 200 }} placeholder="Motivo (p. ej. «el cliente da $8,000 más»)" value={motivo} onChange={(e) => setMotivo(e.target.value)} />
        <button className="btn" disabled={!alcanza || !motivo.trim()} onClick={cubrir}>Cubrir diferencia</button>
      </div>
      {error && <div className="errores">{error}</div>}
    </div>
  );
}
