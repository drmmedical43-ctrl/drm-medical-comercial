import { Fragment, useEffect, useRef, useState } from 'react';
import { toBlob, toJpeg } from 'html-to-image';
import { jpegAPdf } from '../lib/pdf';
import type { Cliente } from '../lib/types';
import { fecha, pesos } from '../lib/format';
import { cargarTipoCambio, dolares, enDolares, type TipoCambio } from '../lib/tipoCambio';
import { compartirArchivo, descargar, enlaceCorreo, enlaceWhatsApp } from '../lib/compartir';
import Modal from './Modal';

export interface LineaDoc { codigo: number; descripcion: string; cantidad: number; precio: number; importe: number }
export interface DatosDoc {
  tipo: 'cotizacion' | 'factura' | 'remision';
  folio: string; fecha: string; cliente: Cliente; vendedor?: string | null;
  lineas: LineaDoc[]; subtotal: number; iva: number; total: number;
  extras?: [string, string][];   // p. ej. método de pago, uso CFDI
}

const TITULO: Record<DatosDoc['tipo'], { banda: string; clase: string; nombre: string }> = {
  cotizacion: { banda: 'COTIZACIÓN', clase: '', nombre: 'Cotización' },
  factura: { banda: 'SOL. FACTURA', clase: 'turquesa', nombre: 'Solicitud de factura' },
  remision: { banda: 'SOL. REMISIÓN', clase: 'ambar', nombre: 'Solicitud de remisión' },
};

/** Documento formal con la identidad de DRM (banda celeste #00b0f0), listo para compartir como PNG. */
export function DocumentoFormal({ d, tc }: { d: DatosDoc; tc: TipoCambio | null }) {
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
        <div className="k">Teléfono</div><div className="v">{d.cliente.telefono}</div>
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
        <span>Precios en pesos mexicanos.{d.tipo === 'cotizacion' ? ' Cotización sujeta a disponibilidad.' : ''}</span>
        {tc && <span>Tipo de cambio {tc.valor.toFixed(4)} · {tc.es_respaldo ? tc.fuente : `${tc.fuente}, ${fecha(tc.fecha)}`}</span>}
      </div>
    </div>
  );
}

/** Vista previa + compartir como PNG, por WhatsApp y por correo. */
export default function CompartirDocumento({ d, onCerrar }: { d: DatosDoc; onCerrar: () => void }) {
  const ref = useRef<HTMLDivElement>(null);
  const [tc, setTc] = useState<TipoCambio | null>(null);
  const [msg, setMsg] = useState(''); const [error, setError] = useState('');
  const [trabajando, setTrabajando] = useState(false);
  useEffect(() => { cargarTipoCambio().then(setTc).catch(() => setTc(null)); }, []);
  const nombre = `${d.folio}.png`;
  const t = TITULO[d.tipo];
  const texto = `Hola, ${d.cliente.nombre}. Le compartimos su ${t.nombre.toLowerCase()} ${d.folio} de DRM Medical por ${pesos(d.total)}.`;

  async function png() {
    const nodo = ref.current?.querySelector('.doc-formal') as HTMLElement | null;
    if (!nodo) throw new Error('Documento no listo.');
    const op = { pixelRatio: 2, backgroundColor: '#ffffff', cacheBust: true };
    let b = await toBlob(nodo, op).catch(() => null);
    if (!b) b = await toBlob(nodo, { ...op, skipFonts: true });   // si las fuentes externas no se pueden incrustar
    if (!b) throw new Error('No se pudo generar el PNG.');
    return b;
  }
  async function pdf() {
    const nodo = ref.current?.querySelector('.doc-formal') as HTMLElement | null;
    if (!nodo) throw new Error('Documento no listo.');
    const op = { pixelRatio: 2, backgroundColor: '#ffffff', cacheBust: true, quality: 0.92 };
    let url = await toJpeg(nodo, op).catch(() => '');
    if (!url) url = await toJpeg(nodo, { ...op, skipFonts: true });
    const bin = atob(url.split(',')[1]); const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    const img = new Image(); img.src = url; await img.decode();
    return jpegAPdf(bytes, img.naturalWidth, img.naturalHeight);
  }
  async function hacer(fn: (b: Blob) => Promise<void> | void, gen: () => Promise<Blob> = png) {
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
        <button className="btn sec" disabled={trabajando} onClick={() => hacer(async (b) => {
          const r = await compartirArchivo(b, nombre, `${t.nombre} ${d.folio}`, texto);
          setMsg(r === 'compartido' ? 'Listo para compartir.' : `Se descargó ${nombre}: adjúntalo en WhatsApp o en el correo.`);
        })}>📤 Compartir PNG</button>
        <button className="btn sec" disabled={trabajando} onClick={() => hacer((b) => { descargar(b, nombre); setMsg(`Se descargó ${nombre}.`); })}>⬇ Descargar PNG</button>
        <a className="btn verde" href={enlaceWhatsApp(d.cliente.telefono, texto)} target="_blank" rel="noopener">WhatsApp</a>
        <a className={`btn marino ${d.cliente.correo ? '' : 'deshabilitado'}`} aria-disabled={!d.cliente.correo}
          href={d.cliente.correo ? enlaceCorreo(d.cliente.correo, `${t.nombre} ${d.folio} · DRM Medical`, `${texto}\n\nAdjuntamos el documento en PDF.\n\nDRM Medical`) : undefined}
          title={d.cliente.correo ? '' : 'El cliente no tiene correo registrado'}>Correo</a>
      </div>
      <p className="muted" style={{ marginBottom: 0 }}>En el celular, «Compartir PDF» abre el correo, WhatsApp, etc. con el PDF ya adjunto. En computadora, «Descargar PDF» y luego «Correo» abre el correo del cliente con el mensaje: adjunta ahí el PDF descargado.</p>
    </Modal>
  );
}
