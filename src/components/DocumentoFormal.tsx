import { Fragment, useEffect, useRef, useState } from 'react';
import { cotizacionAPdf, nodoAPdf } from '../lib/pdf';
import type { Cliente } from '../lib/types';
import { fecha, fechaLarga, pesos } from '../lib/format';
import { cargarTipoCambio, dolares, enDolares, type TipoCambio } from '../lib/tipoCambio';
import { compartirArchivo, descargar, enlaceCorreo, enlaceWhatsApp } from '../lib/compartir';
import Modal from './Modal';

export interface LineaDoc { codigo: number | '—'; descripcion: string; cantidad: number; precio: number; importe: number }
export interface DatosDoc {
  tipo: 'cotizacion' | 'factura' | 'remision';
  folio: string; fecha: string; cliente: Cliente; vendedor?: string | null;
  lineas: LineaDoc[]; subtotal: number; iva: number; total: number;
  extras?: [string, string][];   // p. ej. método de pago, uso CFDI
}

/** Renglón de paquetería como en el formato original (código «—»), o ninguno si no lleva. */
export const lineaPaqueteria = (monto: number | null | undefined): LineaDoc[] =>
  Number(monto) > 0 ? [{ codigo: '—', descripcion: 'Paquetería / envío', cantidad: 1, precio: Number(monto), importe: Number(monto) }] : [];

const TITULO: Record<DatosDoc['tipo'], { banda: string; clase: string; nombre: string }> = {
  cotizacion: { banda: 'COTIZACIÓN', clase: '', nombre: 'Cotización' },
  factura: { banda: 'SOL. FACTURA', clase: 'turquesa', nombre: 'Solicitud de factura' },
  remision: { banda: 'SOL. REMISIÓN', clase: 'ambar', nombre: 'Solicitud de remisión' },
};

/**
 * Cotización con el formato original de DRM (hoja carta). Textos, medidas y colores copiados de «Cotizacion_Tierra_Santa.pdf»:
 * no lleva folio ni datos fiscales porque el original no los trae; el folio va en el nombre del archivo.
 */
function HojaCotizacion({ d }: { d: DatosDoc }) {
  return (
    <div className="hoja-cot" data-testid="doc-formal">
      <img className="hc-logo" src="/logo-cotizacion.jpg" alt="DRM Medical" />
      <div className="hc-empresa">DRM MEDICAL</div>
      <div className="hc-giro">Distribución de Insumos Médicos y Quirúrgicos</div>
      <div className="hc-ciudad">Monterrey, Nuevo León, México</div>
      <div className="hc-linea" />
      <div className="hc-titulo">COTIZACIÓN</div>
      <div className="hc-datos">
        <div><b>Cliente:</b> {d.cliente.nombre}</div>
        <div><b>Fecha:</b> {fechaLarga(d.fecha)}</div>
        <div><b>Vigencia de la cotización:</b> 15 días naturales</div>
        <div><b>Forma de pago:</b> A convenir (contado / crédito según acuerdo comercial)</div>
        <div><b>Tiempo de entrega:</b> A convenir según disponibilidad de inventario</div>
      </div>
      <table>
        <colgroup><col style={{ width: '60pt' }} /><col style={{ width: '250pt' }} /><col style={{ width: '50pt' }} /><col style={{ width: '75pt' }} /><col style={{ width: '80pt' }} /></colgroup>
        <thead><tr><th>Código</th><th>Descripción</th><th>Cant.</th><th>Precio Unit.</th><th>Importe</th></tr></thead>
        <tbody>
          {d.lineas.map((l, i) => (
            <tr key={i} className={i % 2 ? 'par' : ''}><td className="c">{l.codigo}</td><td>{l.descripcion}</td><td className="c">{l.cantidad}</td><td className="n">{pesos(l.precio)}</td><td className="n">{pesos(l.importe)}</td></tr>
          ))}
        </tbody>
        <tbody className="hc-tot">
          <tr><td className="n" colSpan={4}>Subtotal</td><td className="n">{pesos(d.subtotal)}</td></tr>
          {d.iva > 0 && <tr><td className="n" colSpan={4}>IVA (16%)</td><td className="n">{pesos(d.iva)}</td></tr>}
          <tr className="t"><td className="n" colSpan={4}>TOTAL</td><td className="n">{pesos(d.total)}</td></tr>
        </tbody>
      </table>
      <div className="hc-cierre">
        <div className="hc-notas"><b>Notas:</b></div>
        <div className="hc-nota">• Precios en pesos mexicanos (MXN){d.iva > 0 ? ', más IVA' : ''}.</div>
        <div className="hc-nota">• Precios sujetos a cambio sin previo aviso una vez vencida la vigencia de esta cotización.</div>
        <div className="hc-nota">• Sujeto a disponibilidad de inventario al momento de confirmar el pedido.</div>
        <div className="hc-raya" />
        <div className="hc-atte">Atentamente,</div>
        <div className="hc-firma">DRM Medical</div>
        <div className="hc-nombre">Felix Medrano — Director General</div>
        <div className="hc-contacto">felix.medrano@drmmedical.com.mx&nbsp; |&nbsp; +52 81 1749 2695&nbsp; |&nbsp; www.drmmedical.com.mx</div>
      </div>
    </div>
  );
}

/** Documento formal: la cotización usa su formato original; las solicitudes, el formato con la identidad de la app (banda), listo para compartir en PDF. */
export function DocumentoFormal({ d, tc }: { d: DatosDoc; tc: TipoCambio | null }) {
  if (d.tipo === 'cotizacion') return <HojaCotizacion d={d} />;
  const t = TITULO[d.tipo];
  const factura = d.tipo !== 'remision';
  return (
    <div className="doc-formal" data-testid="doc-formal">
      <div className="df-cab">
        <img src="/logo-drm.png" alt="DRM Medical" />
        <div style={{ textAlign: 'right', fontSize: 12, color: '#44607e' }}>
          <div style={{ fontFamily: 'Sora, sans-serif', fontWeight: 800, color: '#003060', fontSize: 15 }}>INSUMOS MÉDICOS DRM</div>
          <div>www.drmmedical.com</div>
        </div>
      </div>
      <div className={`df-banda ${t.clase}`}><span>{t.banda}</span><span>{d.folio}</span></div>
      <div className="df-datos">
        <div className="k">Fecha</div><div className="v">{fecha(d.fecha)}</div>
        <div className="k">Cliente</div><div className="v">{d.cliente.nombre}</div>
        {factura && d.cliente.rfc && <><div className="k">RFC</div><div className="v">{d.cliente.rfc}</div></>}
        {factura && d.cliente.direccion_fiscal && <><div className="k">Dirección fiscal</div><div className="v">{d.cliente.direccion_fiscal}</div></>}
        <div className="k">Celular</div><div className="v">{d.cliente.telefono ?? '—'}</div>
        {d.vendedor && <><div className="k">Atiende</div><div className="v">{d.vendedor}</div></>}
        {d.extras?.map(([k, v]) => <Fragment key={k}><div className="k">{k}</div><div className="v">{v}</div></Fragment>)}
      </div>
      <table>
        <thead><tr><th>Código</th><th>Producto</th><th style={{ textAlign: 'right' }}>Cant.</th><th style={{ textAlign: 'right' }}>Precio</th><th style={{ textAlign: 'right' }}>Importe</th></tr></thead>
        <tbody>
          {d.lineas.map((l, i) => (
            <tr key={i}><td>{l.codigo}</td><td>{l.descripcion}</td><td style={{ textAlign: 'right' }}>{l.cantidad}</td><td style={{ textAlign: 'right' }}>{pesos(l.precio)}</td><td style={{ textAlign: 'right' }}>{pesos(l.importe)}</td></tr>
          ))}
        </tbody>
      </table>
      <div className="df-tot">
        <div><span>Subtotal</span><b>{pesos(d.subtotal)}</b></div>
        {d.iva > 0 ? <div><span>IVA 16 %</span><b>{pesos(d.iva)}</b></div> : d.tipo === 'remision' && <div><span>Sin IVA (remisión)</span><b>—</b></div>}
        <div className="t"><span>Total MXN</span><span>{pesos(d.total)}</span></div>
        {tc && <div><span>Ref. USD</span><b>{dolares(enDolares(d.total, tc))}</b></div>}
      </div>
      <div className="df-pie">
        <span>Precios en pesos mexicanos.</span>
        {tc && <span>Tipo de cambio {tc.valor.toFixed(4)} · {tc.es_respaldo ? tc.fuente : `${tc.fuente}, ${fecha(tc.fecha)}`}</span>}
      </div>
    </div>
  );
}

/** Vista previa + compartir o descargar en PDF, por WhatsApp y por correo. */
export default function CompartirDocumento({ d, onCerrar }: { d: DatosDoc; onCerrar: () => void }) {
  const ref = useRef<HTMLDivElement>(null);
  const [tc, setTc] = useState<TipoCambio | null>(null);
  const [msg, setMsg] = useState(''); const [error, setError] = useState('');
  const [trabajando, setTrabajando] = useState(false);
  useEffect(() => { cargarTipoCambio().then(setTc).catch(() => setTc(null)); }, []);
  const t = TITULO[d.tipo];
  const texto = `Hola, ${d.cliente.nombre}. Le compartimos su ${t.nombre.toLowerCase()} ${d.folio} de DRM Medical por ${pesos(d.total)}.`;

  async function pdf() {
    const nodo = ref.current?.querySelector('.doc-formal, .hoja-cot') as HTMLElement | null;
    if (!nodo) throw new Error('Documento no listo.');
    return d.tipo === 'cotizacion' ? cotizacionAPdf(nodo) : nodoAPdf(nodo);
  }
  async function hacer(fn: (b: Blob) => Promise<void> | void, gen: () => Promise<Blob> = pdf) {
    setError(''); setMsg(''); setTrabajando(true);
    try { await fn(await gen()); } catch (e) { setError((e as Error).message); }
    setTrabajando(false);
  }
  const nombrePdf = `${d.folio}.pdf`;

  return (
    <Modal titulo={`${t.nombre} ${d.folio}`} onCerrar={onCerrar} ancho>
      <div className="vista-doc" ref={ref} style={{ overflowX: 'auto' }}><DocumentoFormal d={d} tc={tc} /></div>
      {msg && <div className="exito">{msg}</div>}
      {error && <div className="errores">{error}</div>}
      <div className="fila" style={{ marginTop: 12, justifyContent: 'flex-end' }}>
        <button className="btn" disabled={trabajando} onClick={() => hacer(async (b) => {
          const r = await compartirArchivo(b, nombrePdf, `${t.nombre} ${d.folio}`, texto);
          setMsg(r === 'compartido' ? 'Listo para compartir.' : `Se descargó ${nombrePdf}: adjúntalo en el correo o en WhatsApp.`);
        }, pdf)}>📤 Compartir PDF</button>
        <button className="btn sec" disabled={trabajando} onClick={() => hacer((b) => { descargar(b, nombrePdf); setMsg(`Se descargó ${nombrePdf}.`); }, pdf)}>⬇ Descargar PDF</button>
        <a className="btn verde" href={enlaceWhatsApp(d.cliente.telefono, texto)} target="_blank" rel="noopener">WhatsApp</a>
        <a className={`btn marino ${d.cliente.correo ? '' : 'deshabilitado'}`} aria-disabled={!d.cliente.correo}
          href={d.cliente.correo ? enlaceCorreo(d.cliente.correo, `${t.nombre} ${d.folio} · DRM Medical`, `${texto}\n\nAdjuntamos el documento en PDF.\n\nDRM Medical`) : undefined}
          title={d.cliente.correo ? '' : 'El cliente no tiene correo registrado'}>Correo</a>
      </div>
      <p className="muted" style={{ marginBottom: 0 }}>En el celular, «Compartir PDF» abre el correo, WhatsApp, etc. con el PDF ya adjunto. En computadora, «Descargar PDF» y luego «Correo» abre el correo del cliente con el mensaje: adjunta ahí el PDF descargado.</p>
    </Modal>
  );
}
