import { Link } from 'react-router-dom';
import { useState } from 'react';
import { supabase, mensajeError } from '../lib/supabase';
import { useAuth } from '../lib/auth';
import { decideCredito, esDireccion, tieneRol } from '../lib/permisos';
import { cargarCambiosTipo, q, useCarga } from '../lib/datos';
import { ESTADO_CRED, fecha, fechaHora, pesos } from '../lib/format';
import { nivelCredito, PLAZO } from '../lib/credito';
import type { Cliente, Cotizacion, Credito, Perfil, Solicitud, SolicitudItem } from '../lib/types';
import { formasPago } from '../lib/pago';
import CambiosPorConfirmar from '../components/CambiosPorConfirmar';
import DetalleSolicitud from '../components/DetalleSolicitud';
import PedidosSinStock, { type FaltaStock } from '../components/PedidosSinStock';

/**
 * «Flujo de trabajo» (vendedora, cobranza, director y gerente): cotizaciones en espera, pedidos de contado por aceptar
 * (1 semana), créditos por revisar, financiados por autorizar y avisos de crédito para la vendedora.
 * Un crédito «aceptado» normal no aparece en los avisos de la vendedora (no hay nada que hacer).
 */
export function visibleEnFlujo(cr: Pick<Credito, 'estado' | 'aviso_importante' | 'vendedor_visto_en' | 'ajuste_en'>): boolean {
  if (cr.estado === 'en_revision') return true;
  if (cr.estado === 'aceptado_monto_menor' && !cr.ajuste_en) return true;   // falta cubrir la diferencia
  if (cr.vendedor_visto_en) return false;
  return cr.estado === 'no_aceptado' || cr.aviso_importante;
}

const DIA = 86_400_000;
/** Regla 2026-12-09: el pedido de contado tiene 1 semana desde que se genera; si no, la base lo cancela. */
export const venceEn = (creado: string) => new Date(new Date(creado).getTime() + 7 * DIA);
const diasRestantes = (creado: string) => Math.max(0, Math.ceil((venceEn(creado).getTime() - Date.now()) / DIA));

export default function FlujoTrabajo() {
  const { perfil } = useAuth();
  const vende = tieneRol(perfil, 'vendedor');
  const acepta = decideCredito(perfil);
  const dir = esDireccion(perfil);
  // Solo ventas: ve lo suyo. Quien además es Cobranza o dirección ve lo de todos, más los avisos de sus propias ventas.
  const esVend = vende && !acepta && !dir;
  const { datos, recargar } = useCarga(async () => {
    await supabase.rpc('cancelar_pedidos_vencidos');   // por si el reloj automático aún no pasa
    let solQ = supabase.from('solicitudes').select('*').eq('estado', 'pendiente');
    let cotQ = supabase.from('cotizaciones').select('*').eq('estado', 'en_espera');
    if (esVend) solQ = solQ.eq('vendedor_id', perfil!.id);
    if (!dir) cotQ = cotQ.eq('vendedor_id', perfil!.id);
    const hace14 = new Date(Date.now() - 14 * DIA).toISOString();
    let docsQ = supabase.from('solicitudes').select('*').not('docs_pedidos_en', 'is', null).not('estado', 'in', '(cancelada,cerrada)');
    docsQ = esVend ? docsQ.eq('vendedor_id', perfil!.id).is('docs_listos_en', null) : docsQ.is('docs_revisados_en', null);
    const sinStockP = supabase.rpc('pedidos_sin_stock').then(({ data }) => (Array.isArray(data) ? data : []) as FaltaStock[]);
    const [creditos, pendientes, vencidas, cots, clientes, perfiles, docsPedidos, sinStock, cambios] = await Promise.all([
      q<Credito[]>(supabase.from('creditos').select('*').order('id', { ascending: false })),
      q<Solicitud[]>(solQ.order('creado_en')),
      vende ? q<Solicitud[]>(supabase.from('solicitudes').select('*').eq('vendedor_id', perfil!.id).eq('estado', 'cancelada')
        .like('cancelada_motivo', 'Venció%').gte('creado_en', hace14).order('id', { ascending: false })) : Promise.resolve([] as Solicitud[]),
      dir || vende ? q<Cotizacion[]>(cotQ.order('fecha')) : Promise.resolve([] as Cotizacion[]),
      q<Cliente[]>(supabase.from('clientes').select('*')),
      q<Pick<Perfil, 'id' | 'nombre' | 'usuario'>[]>(supabase.from('perfiles').select('id, nombre, usuario')),
      q<Solicitud[]>(docsQ.order('docs_pedidos_en')),
      sinStockP,
      dir ? cargarCambiosTipo() : Promise.resolve([]),
    ]);
    const conCredito = new Set(creditos.map((c) => c.solicitud_id));
    const avisos = vende ? creditos.filter(visibleEnFlujo) : [];
    const solsAviso = avisos.length ? await q<Solicitud[]>(supabase.from('solicitudes').select('*').in('id', avisos.map((c) => c.solicitud_id)).eq('vendedor_id', perfil!.id)) : [];
    return {
      contado: pendientes.filter((s) => !conCredito.has(s.id)),
      porAutorizar: pendientes.filter((s) => { const cr = creditos.find((c) => c.solicitud_id === s.id); return cr && (cr.estado === 'aceptado' || (cr.estado === 'aceptado_monto_menor' && cr.ajuste_en)); }),
      enRevision: creditos.filter((c) => c.estado === 'en_revision'),
      vencidas, cots, clientes, perfiles, docsPedidos, sinStock, cambios: cambios.filter((k) => k.estado === 'pendiente'),
      avisos: avisos.map((cr) => ({ cr, s: solsAviso.find((s) => s.id === cr.solicitud_id), cliente: clientes.find((c) => c.id === cr.cliente_id) }))
        .filter((x) => x.s) as { cr: Credito; s: Solicitud; cliente?: Cliente }[],
    };
  });
  const [ver, setVer] = useState<number | null>(null);
  const [msg, setMsg] = useState('');
  if (!datos) return <div className="cargando">Cargando…</div>;
  const cli = (id: number) => datos.clientes.find((c) => c.id === id);
  const quien = (id: string | null) => { const p = datos.perfiles.find((x) => x.id === id); return p ? (p.nombre || p.usuario) : '—'; };
  const nada = !datos.contado.length && !datos.vencidas.length && !datos.cots.length && !datos.avisos.length && !(dir || acepta ? datos.enRevision.length : 0) && !(dir ? datos.porAutorizar.length : 0) && !datos.docsPedidos.length && !datos.sinStock.length && !datos.cambios.length;

  return (
    <div>
      <h1>Flujo de trabajo</h1>
      <p className="muted">{esVend ? 'Tus cotizaciones y pedidos pendientes de confirmar, y las respuestas de Cobranza que necesitan algo de ti.'
        : !dir ? 'Pedidos de contado por aceptar al recibir el pago y créditos por revisar.'
        : 'Todo lo pendiente de confirmar: cotizaciones, pedidos de contado, créditos y financiados por autorizar.'}</p>
      {msg && <div className="exito">{msg}</div>}
      {nada && <div className="tarjeta muted">Nada pendiente. 🎉</div>}

      {dir && <CambiosPorConfirmar cambios={datos.cambios} clientes={datos.clientes} perfiles={datos.perfiles} onListo={(m) => { setMsg(m); recargar(); }} />}

      {datos.sinStock.length > 0 && (
        <section data-testid="flujo-sin-stock">
          <h2>{esVend ? 'Tus pedidos que no alcanzan' : 'Pedidos que no alcanzan por stock'}</h2>
          <p className="muted">{esVend ? 'No hay existencia suficiente o lo que hay ya está apartado para otros pedidos. Avísale al cliente (entrega parcial, esperar o cambiar de producto) y coordina con almacén.'
            : 'No hay existencia suficiente o lo que hay ya está apartado. Almacén ya tiene la alerta de stock.'}</p>
          <PedidosSinStock filas={datos.sinStock} cliente={(id) => cli(id)?.nombre ?? '—'} vendedora={esVend ? undefined : (id) => quien(id) ?? '—'} onVer={setVer} />
        </section>
      )}

      {datos.docsPedidos.length > 0 && (
        <section data-testid="flujo-documentos">
          <h2>{esVend ? 'Cobranza te pide documentos' : 'Documentos pedidos a la vendedora'}</h2>
          <p className="muted">{esVend ? 'Abre la solicitud, sube al expediente lo que falta o no se lee y avisa con «Ya los subí».'
            : 'Cuando la vendedora avisa que ya los subió, revísalos: «Documentos correctos» o vuelve a pedir.'}</p>
          {datos.docsPedidos.map((s) => {
            const listos = !!s.docs_listos_en;
            return (
              <div key={s.id} className="tarjeta fila entre" style={{ borderLeft: `4px solid ${listos ? 'var(--azul-3)' : 'var(--alerta)'}` }}>
                <div><b>{s.folio}</b> · {cli(s.cliente_id)?.nombre ?? '—'}{!esVend && ` · ${quien(s.vendedor_id)}`}
                  <div className="aviso" style={{ marginTop: 4, padding: '4px 8px' }}>📄 {s.docs_pedidos_nota}</div>
                  <div className="muted">Pedido {fechaHora(s.docs_pedidos_en!)}{listos ? ` · la vendedora los subió ${fechaHora(s.docs_listos_en!)}` : ''}</div></div>
                <div className="fila">
                  {!esVend && <span className={`etiqueta ${listos ? 'ok' : 'por_vencer'}`}>{listos ? 'Por revisar' : 'Esperando a la vendedora'}</span>}
                  <button className="btn chico" onClick={() => setVer(s.id)}>{esVend ? 'Ver y subir' : 'Ver papelería'}</button>
                </div>
              </div>
            );
          })}
        </section>
      )}

      {datos.contado.length > 0 && (
        <section data-testid="flujo-contado">
          <h2>{esVend ? 'Pedidos de contado esperando pago' : 'Pedidos de contado por aceptar'}</h2>
          <p className="muted">Cobranza da «Aceptar pedido» al recibir el dinero y pasa directo a almacén. Si en 1 semana no se acepta, se cancela solo y hay que volver a subir la cotización.</p>
          {datos.contado.map((s) => <PedidoContado key={s.id} s={s} cliente={cli(s.cliente_id)} vendedora={esVend ? null : quien(s.vendedor_id)} acepta={acepta} onVer={() => setVer(s.id)} onCambio={recargar} />)}
        </section>
      )}

      {datos.vencidas.length > 0 && (
        <section data-testid="flujo-vencidas">
          <h2>Cancelados por falta de pago</h2>
          {datos.vencidas.map((s) => (
            <div key={s.id} className="tarjeta" style={{ borderLeft: '4px solid var(--error)' }}>
              <b>{s.folio}</b> · {cli(s.cliente_id)?.nombre ?? '—'} · {pesos(s.total)}
              <div className="muted">Pasó la semana sin pago. Si el cliente sigue interesado, vuelve a subir la cotización.</div>
            </div>
          ))}
        </section>
      )}

      {datos.cots.length > 0 && (
        <section data-testid="flujo-cotizaciones">
          <h2>{!dir ? 'Tus cotizaciones en espera' : 'Cotizaciones en espera'}</h2>
          <div className="tarjeta tabla-caja">
            <table className="tabla">
              <thead><tr><th>Folio</th><th>Cliente</th>{dir && <th>Vendedora</th>}<th>Fecha</th><th className="num">Total</th></tr></thead>
              <tbody>{datos.cots.map((c) => (
                <tr key={c.id}><td><b>{c.folio}</b></td><td>{cli(c.cliente_id)?.nombre ?? '—'}{cli(c.cliente_id)?.prospecto && <span className="etiqueta en_espera" style={{ marginLeft: 6 }}>Prospecto</span>}</td>
                  {dir && <td>{quien(c.vendedor_id)}</td>}<td>{fecha(c.fecha)}</td><td className="num">{pesos(c.total)}</td></tr>
              ))}</tbody>
            </table>
          </div>
          {!dir && <p className="muted">Ábrela en Cotizaciones para confirmarla y generar el pedido.</p>}
        </section>
      )}

      {(dir || acepta) && datos.enRevision.length > 0 && (
        <section data-testid="flujo-creditos">
          <h2>Créditos por revisar</h2>
          {datos.enRevision.map((cr) => (
            <div key={cr.id} className="tarjeta fila entre">
              <div><b>{cli(cr.cliente_id)?.nombre ?? '—'}</b> · financiado {pesos(cr.monto_financiado)} · nivel {cr.nivel}
                <div className="muted">Desde {fechaHora(cr.creado_en)}{cr.requiere_autorizacion_especial ? ' · requiere autorización especial' : ''}</div></div>
              <Link className="btn sec chico" to="/cobranza">Revisar en Cobranza</Link>
            </div>
          ))}
        </section>
      )}

      {dir && datos.porAutorizar.length > 0 && (
        <section data-testid="flujo-autorizar">
          <h2>Financiados listos para autorizar</h2>
          {datos.porAutorizar.map((s) => (
            <div key={s.id} className="tarjeta fila entre">
              <div><b>{s.folio}</b> · {cli(s.cliente_id)?.nombre ?? '—'} · {pesos(s.total)}<div className="muted">Crédito aceptado · vendedora {quien(s.vendedor_id)}</div></div>
              <button className="btn chico" onClick={() => setVer(s.id)}>Ver y autorizar</button>
            </div>
          ))}
        </section>
      )}

      {datos.avisos.length > 0 && (
        <section>
          {(datos.contado.length > 0 || datos.cots.length > 0) && <h2>Créditos</h2>}
          {datos.avisos.map((x) => <Aviso key={x.cr.id} cr={x.cr} s={x.s} cliente={x.cliente} onCambio={recargar} />)}
        </section>
      )}
      {ver && <DetalleSolicitud id={ver} onCerrar={(c) => { setVer(null); if (c) recargar(); }} />}
    </div>
  );
}

function PedidoContado({ s, cliente, vendedora, acepta, onVer, onCambio }: { s: Solicitud; cliente?: Cliente; vendedora: string | null; acepta: boolean; onVer: () => void; onCambio: () => void }) {
  const [nota, setNota] = useState('');
  const [error, setError] = useState('');
  const [trabajando, setTrabajando] = useState(false);
  const dias = diasRestantes(s.creado_en);
  async function aceptar(a15 = false) {
    setError(''); setTrabajando(true);
    const { error: e } = await supabase.rpc(a15 ? 'aceptar_pago_15_dias' : 'aceptar_pedido', { p_id: s.id, p_nota: nota });
    setTrabajando(false);
    if (e) { setError(mensajeError(e)); onCambio(); return; }
    onCambio();
  }
  return (
    <div className="tarjeta" style={{ borderLeft: `4px solid ${dias <= 2 ? 'var(--alerta)' : 'var(--azul-3)'}` }}>
      <div className="fila entre">
        <div><b>{s.folio}</b> · {cliente?.nombre ?? '—'}{cliente?.prospecto && <span className="etiqueta en_espera" style={{ marginLeft: 6 }}>Prospecto</span>}
          <div className="muted">{s.tipo === 'factura' ? 'Factura' : 'Remisión'} de contado · {pesos(s.total)}{vendedora ? ` · ${vendedora}` : ''} · {formasPago(s) ?? ''}{s.pago_modificado_en && <b> · pago modificado {fechaHora(s.pago_modificado_en)}</b>}</div>
          {s.pago_15_dias && <div className="aviso" style={{ marginTop: 4, padding: '4px 8px' }}>🗓 Pide pago a 15 días (sin financiamiento)</div>}
          {s.nota_vendedor && <div className="aviso" style={{ marginTop: 4, padding: '4px 8px' }}>📝 {s.nota_vendedor}</div>}
          {vendedora && s.tipo === 'factura' && cliente?.prospecto && !s.docs_pedidos_en && <div className="muted" style={{ marginTop: 4 }}>📄 Cliente nuevo: revisa su papelería en «Ver solicitud»</div>}
          {s.docs_pedidos_en && !s.docs_revisados_en && <div className="muted" style={{ marginTop: 4 }}>{s.docs_listos_en ? '📄 La vendedora ya subió los documentos pedidos' : '📄 Documentos pedidos a la vendedora'}</div>}</div>
        <span className={`etiqueta ${dias <= 2 ? 'por_vencer' : 'en_espera'}`}>{dias === 0 ? 'Vence hoy' : `Vence en ${dias} día${dias === 1 ? '' : 's'}`} · {fecha(venceEn(s.creado_en).toISOString())}</span>
      </div>
      <div className="fila" style={{ marginTop: 8 }}>
        {acepta && <input className="caja" style={{ flex: 1, minWidth: 200 }} aria-label={`Nota de pago ${s.folio}`} placeholder="Nota del pago (opcional), p. ej. «transferencia recibida»" value={nota} onChange={(e) => setNota(e.target.value)} />}
        <button className="btn texto chico" onClick={onVer}>Ver solicitud</button>
        {acepta && s.pago_15_dias && <button className="btn sec" disabled={trabajando} onClick={() => aceptar(true)}>🗓 Aceptar con pago a 15 días</button>}
        {acepta && <button className="btn" disabled={trabajando} onClick={() => aceptar()}>💵 Aceptar pedido</button>}
      </div>
      {error && <div className="errores">{error}</div>}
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
  const sub = items.reduce((t, i) => t + (cant[i.id] ?? i.cantidad) * Number(i.precio_unitario), 0) + Number(s.paqueteria ?? 0);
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
