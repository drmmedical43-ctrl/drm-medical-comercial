import { useState } from 'react';
import { supabase, mensajeError } from '../lib/supabase';
import { useAuth } from '../lib/auth';
import { q, useCarga } from '../lib/datos';
import { ESTADO_CRED, ESTADO_SOL, FLUJO_TXT, fecha, fechaHora, pesos } from '../lib/format';
import { decideCredito, esDireccion, tieneRol } from '../lib/permisos';
import type { Cliente, Credito, DocumentoVenta, Envio, Solicitud, SolicitudItem } from '../lib/types';
import Modal from './Modal';
import CompartirDocumento, { lineaPaqueteria } from './DocumentoFormal';
import Expediente from './Expediente';
import CambiarPago from './CambiarPago';
import { formasPago } from '../lib/pago';
import { motivoFalta, type FaltaStock } from './PedidosSinStock';

/** Detalle de una solicitud con las acciones que la base permite a cada puesto. */
export default function DetalleSolicitud({ id, onCerrar }: { id: number; onCerrar: (cambio: boolean) => void }) {
  const { perfil } = useAuth();
  const dir = esDireccion(perfil);
  const cobranza = tieneRol(perfil, 'cobranza');
  const director = tieneRol(perfil, 'director');
  const almacen = tieneRol(perfil, 'almacen') || dir;
  const [msg, setMsg] = useState(''); const [error, setError] = useState('');
  const [cambio, setCambio] = useState(false);
  const [trabajando, setTrabajando] = useState(false);
  const [cant, setCant] = useState<Record<number, { surtir?: number; consumida?: number; buen?: number; danada?: number }>>({});
  const [motivo, setMotivo] = useState('');
  const [compartir, setCompartir] = useState(false);
  const [cambiarPago, setCambiarPago] = useState(false);
  const [notaDocs, setNotaDocs] = useState('');

  const { datos, recargar } = useCarga(async () => {
    const s = await q<Solicitud>(supabase.from('solicitudes').select('*').eq('id', id).single());
    const [items, cliente, credito, docs, envio, perfiles, faltas] = await Promise.all([
      q<SolicitudItem[]>(supabase.from('solicitud_items').select('*').eq('solicitud_id', id).order('id')),
      q<Cliente>(supabase.from('clientes').select('*').eq('id', s.cliente_id).single()),
      q<Credito | null>(supabase.from('creditos').select('*').eq('solicitud_id', id).maybeSingle()),
      q<DocumentoVenta[]>(supabase.from('documentos_venta').select('*').eq('solicitud_id', id)),
      q<Envio | null>(supabase.from('envios').select('*').eq('solicitud_id', id).maybeSingle()),
      q<{ id: string; nombre: string; usuario: string }[]>(supabase.from('perfiles').select('id, nombre, usuario')),
      s.estado === 'pendiente' || s.estado === 'autorizada'
        ? supabase.rpc('pedidos_sin_stock').then(({ data }) => ((Array.isArray(data) ? data : []) as FaltaStock[]).filter((f) => f.solicitud_id === id))
        : Promise.resolve([] as FaltaStock[]),
    ]);
    return { s, items, cliente, credito, docs, envio, perfiles, faltas };
  }, [id]);

  if (!datos) return <Modal titulo="Solicitud" onCerrar={() => onCerrar(cambio)}><div className="cargando">Cargando…</div></Modal>;
  const { s, items, cliente, credito, docs, envio, perfiles, faltas } = datos;
  const quien = (uid: string | null | undefined) => { const p = perfiles.find((x) => x.id === uid); return p ? (p.nombre || p.usuario) : null; };
  const rastro: [string, string | null, string | null | undefined][] = [
    ['Vendió', quien(s.vendedor_id), s.fecha], ['Autorizó', quien(s.autorizada_por), s.autorizada_en],
    ['Sacó de almacén', quien(envio?.enviado_por), envio?.enviado_en], ['Entregó', quien(envio?.entregado_por), envio?.entregado_en],
  ];
  const cirugia = s.flujo === 'cirugia_programada';
  const revisaDocs = cobranza || dir;
  const esVendedora = s.vendedor_id === perfil?.id;
  const docsPendientes = !!s.docs_pedidos_en && !s.docs_listos_en;
  const docsPorRevisar = !!s.docs_pedidos_en && !s.docs_revisados_en;
  const abierta = s.estado !== 'cancelada' && s.estado !== 'cerrada';
  const verPapeleria = (s.tipo === 'factura' || s.con_credito) && (revisaDocs || (esVendedora && !!s.docs_pedidos_en));

  async function accion(nombre: string, args: Record<string, unknown>, ok: string) {
    setError(''); setMsg(''); setTrabajando(true);
    const { error: e } = await supabase.rpc(nombre, args);
    setTrabajando(false);
    if (e) { setError(mensajeError(e)); return; }
    setMsg(ok); setCambio(true); setMotivo(''); recargar();
  }
  async function eliminar() {
    if (!window.confirm(`¿Eliminar ${s.folio} para siempre? Se borra también su factura o remisión cancelada.`)) return;
    setError(''); setMsg(''); setTrabajando(true);
    const { error: e } = await supabase.rpc('eliminar_solicitud', { p_id: s.id, p_motivo: motivo });
    setTrabajando(false);
    if (e) { setError(mensajeError(e)); return; }
    onCerrar(true);
  }
  async function verFoto(path: string) {
    const { data, error: e } = await supabase.storage.from('evidencias').createSignedUrl(path, 60);
    if (e || !data) { setError(mensajeError(e)); return; }
    window.open(data.signedUrl, '_blank', 'noopener');
  }
  const num = (i: number, k: 'surtir' | 'consumida' | 'buen' | 'danada', def: number) => cant[i]?.[k] ?? def;
  const setNum = (i: number, k: 'surtir' | 'consumida' | 'buen' | 'danada', v: string) => setCant({ ...cant, [i]: { ...cant[i], [k]: Math.max(0, parseInt(v) || 0) } });

  if (compartir) return <CompartirDocumento onCerrar={() => setCompartir(false)} d={{
    tipo: s.tipo, folio: s.folio, fecha: s.fecha, cliente,
    lineas: [...items.map((i) => ({ codigo: i.producto_codigo, descripcion: i.descripcion, cantidad: i.cantidad, precio: Number(i.precio_unitario), importe: Number(i.importe) })), ...lineaPaqueteria(s.paqueteria)],
    subtotal: Number(s.subtotal), iva: Number(s.iva), total: Number(s.total),
    extras: [...(s.metodo_pago ? [['Método de pago', s.metodo_pago] as [string, string]] : []), ...(s.forma_pago ? [['Forma de pago', formasPago(s)] as [string, string]] : []),
      ...(s.uso_cfdi ? [['Uso CFDI', s.uso_cfdi] as [string, string]] : []), ...(s.con_credito ? [['Anticipo', pesos(s.anticipo)] as [string, string]] : [])],
  }} />;

  return (
    <Modal titulo={`${s.folio} · ${FLUJO_TXT[s.flujo]}`} onCerrar={() => onCerrar(cambio)} ancho>
      <div className="fila" style={{ marginBottom: 8 }}>
        <button className="btn marino chico" onClick={() => setCompartir(true)}>📄 Documento formal · PDF</button>
        <span className={`etiqueta ${s.tipo}`}>{s.tipo === 'factura' ? 'Factura' : 'Remisión'}</span>
        <span className={`etiqueta ${s.estado}`}>{ESTADO_SOL[s.estado]}</span>
        {credito && <span className={`etiqueta ${credito.estado === 'aceptado' ? 'ok' : credito.estado === 'no_aceptado' ? 'cancelada' : 'en_espera'}`}>{ESTADO_CRED[credito.estado]} · nivel {credito.nivel}, {credito.plazo_dias} días</span>}
        {credito?.requiere_autorizacion_especial && <span className={`etiqueta ${credito.autorizacion_especial_por ? 'ok' : 'vencida'}`}>{credito.autorizacion_especial_por ? 'Autorización especial dada' : 'Requiere autorización especial'}</span>}
        {credito?.estado === 'aceptado_monto_menor' && <span className={`etiqueta ${credito.ajuste_en ? 'ok' : 'por_vencer'}`}>Aprobado {pesos(credito.monto_aprobado)}{credito.ajuste_en ? ` · cubierto (${credito.ajuste_forma?.replace(/_/g, ' ')})` : ' · falta cubrir la diferencia'}</span>}
        {s.con_credito && !credito && <span className="etiqueta">Financiado ≤ $10,000: contado, sin crédito</span>}
      </div>
      <div className="fila muted" data-testid="rastro" style={{ gap: 14, flexWrap: 'wrap', marginBottom: 8, fontSize: 13 }}>
        {rastro.map(([que, nombre, cuando]) => <span key={que}>{que}: <b>{nombre ?? '—'}</b>{nombre && cuando ? ` · ${cuando.length > 10 ? fechaHora(cuando) : fecha(cuando)}` : ''}</span>)}
        {s.pedido_nota && <span>Pago: <b>{s.pedido_nota}</b></span>}
        {s.pago_15_dias && <span className="etiqueta por_vencer" data-testid="pago15">Pago a 15 días</span>}
        {s.pago_modificado_en && <span className="etiqueta" data-testid="pago-modificado">Pago modificado · {fechaHora(s.pago_modificado_en)}</span>}
        {s.nota_vendedor && <span data-testid="nota-vendedor">📝 Nota de la vendedora: <b>{s.nota_vendedor}</b></span>}
        {s.estado === 'cancelada' && s.cancelada_motivo && <span>Cancelada: <b>{s.cancelada_motivo}</b></span>}
      </div>
      {faltas.length > 0 && (
        <div className="errores" data-testid="falta-stock">
          <b>⚠️ No alcanza el stock:</b>
          {faltas.map((f) => <div key={f.codigo}><b>{f.codigo}</b> {f.nombre}: {motivoFalta(f)}</div>)}
        </div>
      )}
      <div className="rejilla-2">
        <div><div className="muted">Cliente</div><b>{cliente.nombre}</b><div className="muted">{cliente.rfc ?? 'Sin RFC'} · {cliente.telefono ?? 'sin celular'}</div><div className="muted">{cliente.direccion}</div></div>
        <div><div className="muted">Pago</div>{s.metodo_pago ?? '—'} · {formasPago(s) ?? '—'}{s.uso_cfdi && <div className="muted">CFDI: {s.uso_cfdi}</div>}
          {s.con_credito && <div className="muted">Anticipo {pesos(s.anticipo)} · Financiado <b>{pesos(s.monto_financiado)}</b></div>}</div>
        {cirugia && <div><div className="muted">Procedimiento</div><b>{fecha(s.fecha_procedimiento)}</b><div className="muted">{s.notas_procedimiento}</div></div>}
        {credito?.notas_para_vendedor && <div><div className="muted">Nota de crédito</div>{credito.notas_para_vendedor}</div>}
      </div>

      <div className="tabla-caja" style={{ marginTop: 12 }}>
        <table className="tabla">
          <thead><tr><th>Código</th><th>Producto</th><th className="num">{cirugia ? 'Estimado' : 'Cant.'}</th><th className="num">Precio congelado</th><th className="num">Importe</th>
            {cirugia && <><th className="num">Surtido</th><th className="num">Consumido</th><th className="num">Devuelto bueno</th><th className="num">Dañado</th></>}</tr></thead>
          <tbody>
            {items.map((i) => (
              <tr key={i.id}>
                <td><b>{i.producto_codigo}</b></td><td>{i.descripcion}</td><td className="num">{i.cantidad}</td>
                <td className="num">{pesos(i.precio_unitario)}<div className="muted" style={{ fontSize: '.72rem' }}>{i.precio_origen === 'cotizacion' ? `de cotización · lista ${pesos(i.precio_lista_ref)} · −${Number(i.descuento_heredado_pct).toFixed(2)}%` : 'precio de lista'}</div></td>
                <td className="num">{pesos(i.importe)}</td>
                {cirugia && <>
                  <td className="num">{s.estado === 'autorizada' && almacen
                    ? <input type="number" min={0} className="caja" style={{ width: 70 }} aria-label={`Surtir ${i.producto_codigo}`} value={num(i.id, 'surtir', i.cantidad)} onChange={(e) => setNum(i.id, 'surtir', e.target.value)} />
                    : i.cantidad_surtida}</td>
                  {(['consumida', 'buen', 'danada'] as const).map((k) => (
                    <td key={k} className="num">{s.estado === 'entregada' && almacen
                      ? <input type="number" min={0} className="caja" style={{ width: 70 }} aria-label={`${k} ${i.producto_codigo}`} value={num(i.id, k, k === 'consumida' ? i.cantidad_surtida : 0)} onChange={(e) => setNum(i.id, k, e.target.value)} />
                      : (k === 'consumida' ? i.cantidad_consumida ?? '—' : k === 'buen' ? i.devuelta_buen_estado : i.devuelta_danada)}</td>
                  ))}
                </>}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="totales" style={{ marginTop: 8 }}>
        {Number(s.paqueteria) > 0 && <div><span>Paquetería / envío</span><span>{pesos(s.paqueteria)}</span></div>}
        <div><span>Subtotal{cirugia ? ' estimado' : ''}</span><span>{pesos(s.subtotal)}</span></div>
        <div><span>IVA 16%</span><span>{s.tipo === 'factura' ? pesos(s.iva) : 'Sin IVA'}</span></div>
        <div className="total"><span>Total{cirugia ? ' estimado' : ''}</span><span>{pesos(s.total)}</span></div>
      </div>

      {verPapeleria && (
        <div className="tarjeta" style={{ marginTop: 12 }} data-testid="papeleria-solicitud">
          <b>Papelería del cliente</b>
          {s.docs_pedidos_en && (
            <div className={`aviso ${docsPorRevisar ? '' : 'ok'}`} data-testid="docs-pedidos" style={{ marginTop: 6 }}>
              📄 Cobranza pidió documentos ({quien(s.docs_pedidos_por) ?? 'Cobranza'} · {fechaHora(s.docs_pedidos_en)}): <b>{s.docs_pedidos_nota}</b>
              {s.docs_listos_en && <div>✓ La vendedora avisó que ya los subió · {fechaHora(s.docs_listos_en)}</div>}
              {s.docs_revisados_en && <div>✓ Cobranza los dio por buenos · {fechaHora(s.docs_revisados_en)}</div>}
            </div>
          )}
          <Expediente cliente={cliente} />
          {revisaDocs && abierta && (
            <div className="fila" style={{ marginTop: 8 }}>
              <input className="caja" style={{ flex: 1, minWidth: 220 }} placeholder="Qué falta o qué no se lee (p. ej. «La INE no se lee, falta comprobante»)" aria-label="Documentos que se piden"
                value={notaDocs} onChange={(e) => setNotaDocs(e.target.value)} />
              <button className="btn sec" disabled={trabajando || !notaDocs.trim()} onClick={async () => {
                await accion('pedir_documentos', { p_id: s.id, p_nota: notaDocs }, 'Listo: a la vendedora le aparece en su Flujo de trabajo para subir los documentos.');
                setNotaDocs('');
              }}>📄 Pedir documentos a la vendedora</button>
              {docsPorRevisar && <button className="btn" disabled={trabajando} onClick={() => accion('documentos_revisados', { p_id: s.id }, 'Documentos revisados: ya no aparece como pendiente.')}>✓ Documentos correctos</button>}
            </div>
          )}
          {esVendedora && docsPendientes && abierta && (
            <div className="fila" style={{ marginTop: 8 }}>
              <span className="muted">Sube arriba los documentos que pidió Cobranza y luego avisa:</span>
              <button className="btn" disabled={trabajando} onClick={() => accion('documentos_listos', { p_id: s.id }, 'Avisado: Cobranza ya puede revisar los documentos.')}>✓ Ya los subí</button>
            </div>
          )}
        </div>
      )}
      {docs.length > 0 && <Documentos docs={docs} puedeCapturar={dir} onCambio={() => { setCambio(true); recargar(); }} />}
      {envio && (
        <div className="tarjeta celeste" style={{ marginTop: 12 }}>
          <b>Envío</b> · <span className={`etiqueta ${envio.estado}`}>{envio.estado === 'entregado' ? 'Entregado' : 'En tránsito'}</span>{' '}
          <span className="muted">Enviado {fechaHora(envio.enviado_en)}{envio.entregado_en && ` · entregado ${fechaHora(envio.entregado_en)}`}</span>
          {envio.foto_path && <button className="btn texto chico" onClick={() => verFoto(envio.foto_path!)}>Ver foto de entrega</button>}
        </div>
      )}

      {cambiarPago && s.estado === 'pendiente' && <CambiarPago s={s} credito={credito} onCancelar={() => setCambiarPago(false)}
        onListo={(m) => { setCambiarPago(false); setError(''); setMsg(m); setCambio(true); recargar(); }} />}
      {msg && <div className="exito">{msg}</div>}
      {error && <div className="errores">{error}</div>}

      <div className="fila" style={{ justifyContent: 'flex-end', marginTop: 12 }}>
        {s.estado === 'pendiente' && (dir || esVendedora) && !cambiarPago && <button className="btn sec" disabled={trabajando} onClick={() => setCambiarPago(true)}>💳 Cambiar forma de pago</button>}
        {(s.estado === 'pendiente' || (s.estado === 'autorizada' && dir)) && (dir || s.vendedor_id === perfil?.id) && (
          <>
            <input className="caja" style={{ maxWidth: 240 }} placeholder="Motivo de cancelación" value={motivo} onChange={(e) => setMotivo(e.target.value)} />
            <button className="btn peligro" disabled={trabajando || !motivo.trim()} onClick={() => accion('cancelar_solicitud', { p_id: s.id, p_motivo: motivo }, 'Solicitud cancelada.')}>Cancelar solicitud</button>
          </>
        )}
        {s.estado === 'cancelada' && director && (
          <>
            <input className="caja" style={{ maxWidth: 260 }} aria-label="Nota para eliminar" placeholder="Nota: por qué se elimina (p. ej. prueba)" value={motivo} onChange={(e) => setMotivo(e.target.value)} />
            <button className="btn peligro" disabled={trabajando || !motivo.trim()} onClick={eliminar}>🗑 Eliminar solicitud</button>
          </>
        )}
        {s.estado === 'pendiente' && !credito && (cobranza || director) && (
          <button className="btn" disabled={trabajando} onClick={() => accion('aceptar_pedido', { p_id: s.id, p_nota: null }, `Pedido aceptado: ${s.tipo === 'factura' ? 'factura' : 'remisión'} ${s.folio} generada; pasa a almacén.`)}>💵 Aceptar pedido (pago recibido)</button>
        )}
        {s.estado === 'pendiente' && !credito && dir && !cobranza && !director && <span className="muted">De contado: lo acepta Cobranza al recibir el pago.</span>}
        {s.estado === 'pendiente' && credito && dir && (
          <button className="btn" disabled={trabajando} onClick={() => accion('autorizar_solicitud', { p_id: s.id }, cirugia ? 'Autorizada: lista para surtir. La factura saldrá con la A8.' : `Autorizada: ${s.tipo === 'factura' ? 'factura' : 'remisión'} ${s.folio} generada.`)}>Autorizar</button>
        )}
        {s.estado === 'autorizada' && almacen && (
          <button className="btn" disabled={trabajando} onClick={() => accion('surtir_solicitud', { p_id: s.id, p_cantidades: cirugia ? items.map((i) => ({ solicitud_item_id: i.id, cantidad: num(i.id, 'surtir', i.cantidad) })) : null }, 'Surtida: salió de almacén y está en Envíos.')}>📦 Surtir</button>
        )}
        {s.estado === 'surtida' && almacen && envio?.estado === 'en_transito' && (
          <>
            <input className="caja" style={{ maxWidth: 240 }} placeholder="Motivo para regresar a sin surtir" value={motivo} onChange={(e) => setMotivo(e.target.value)} />
            <button className="btn sec" disabled={trabajando || !motivo.trim()} onClick={() => accion('deshacer_surtido', { p_id: s.id, p_motivo: motivo }, 'Regresó a sin surtir; el stock se repuso.')}>Regresar a sin surtir</button>
          </>
        )}
        {s.estado === 'entregada' && cirugia && almacen && (
          <button className="btn" disabled={trabajando} onClick={() => accion('registrar_consumo', { p_id: s.id, p_renglones: items.map((i) => ({ solicitud_item_id: i.id, consumida: num(i.id, 'consumida', i.cantidad_surtida), buen_estado: num(i.id, 'buen', 0), danada: num(i.id, 'danada', 0) })) }, 'Consumo registrado; lo devuelto en buen estado ya reingresó al stock.')}>Registrar consumo y devolución</button>
        )}
        {s.estado === 'consumo_registrado' && credito && decideCredito(perfil) && (
          <>
            <input className="caja" style={{ maxWidth: 240 }} placeholder="Motivo para «Re-utilizar»" value={motivo} onChange={(e) => setMotivo(e.target.value)} />
            <button className="btn sec" disabled={trabajando || !motivo.trim()} onClick={() => accion('reutilizar', { p_solicitud: s.id, p_motivo: motivo }, '«Re-utilizar» registrado: el consumo real quedó autorizado. Ya puedes generar la A8.')}>Re-utilizar</button>
          </>
        )}
        {s.estado === 'consumo_registrado' && (dir || cobranza) && (
          <button className="btn marino" disabled={trabajando} onClick={() => accion('generar_a8', { p_id: s.id }, 'Factura A8 generada solo por lo consumido.')}>Generar factura A8</button>
        )}
      </div>
    </Modal>
  );
}

function Documentos({ docs, puedeCapturar, onCambio }: { docs: DocumentoVenta[]; puedeCapturar: boolean; onCambio: () => void }) {
  const [edit, setEdit] = useState<number | null>(null);
  const [f, setF] = useState({ folio: '', uuid: '' });
  const [error, setError] = useState('');
  async function guardar(id: number) {
    const { error: e } = await supabase.rpc('capturar_contpaqi', { p_documento: id, p_folio: f.folio, p_uuid: f.uuid });
    if (e) { setError(mensajeError(e)); return; }
    setEdit(null); setError(''); onCambio();
  }
  return (
    <div className="tarjeta celeste" style={{ marginTop: 12 }}>
      {docs.map((d) => (
        <div key={d.id}>
          <div className="fila entre">
            <div><b>{d.es_a8 ? 'Factura A8' : d.tipo === 'factura' ? 'Factura' : 'Remisión'} {d.folio}</b> · {pesos(d.total)} {d.cancelado && <span className="etiqueta cancelada">cancelada</span>}
              <div className="muted">CONTPAQi: {d.contpaqi_folio ?? 'folio pendiente'} · {d.contpaqi_uuid ?? 'UUID pendiente'}</div></div>
            {puedeCapturar && edit !== d.id && <button className="btn sec chico" onClick={() => { setEdit(d.id); setF({ folio: d.contpaqi_folio ?? '', uuid: d.contpaqi_uuid ?? '' }); }}>Capturar CONTPAQi</button>}
          </div>
          {edit === d.id && (
            <div className="fila" style={{ marginTop: 6 }}>
              <input className="caja" style={{ maxWidth: 160 }} placeholder="Folio CONTPAQi" value={f.folio} onChange={(e) => setF({ ...f, folio: e.target.value })} />
              <input className="caja" style={{ maxWidth: 340 }} placeholder="UUID (folio fiscal)" value={f.uuid} onChange={(e) => setF({ ...f, uuid: e.target.value })} />
              <button className="btn chico" onClick={() => guardar(d.id)}>Guardar</button>
            </div>
          )}
        </div>
      ))}
      {error && <div className="errores">{error}</div>}
    </div>
  );
}
