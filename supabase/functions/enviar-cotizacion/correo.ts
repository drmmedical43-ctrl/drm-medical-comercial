// Partes puras de «enviar-cotizacion» (sin red ni secretos), para poder probarlas.

export interface ProductoCorreo { codigo?: number; descripcion: string; cantidad: number; precio: number; importe?: number }
export interface CotizacionCorreo {
  folio: string; cliente: string; correo: string; fecha?: string; vendedor?: string | null;
  con_iva?: boolean; subtotal?: number; iva?: number; total: number; productos: ProductoCorreo[];
}

export const REMITENTE_PRUEBA = 'DRM Medical <onboarding@resend.dev>';
export const correoValido = (c: string) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(c);
export const normaliza = (c: unknown) => String(c ?? '').trim().toLowerCase();

const esc = (s: unknown) => String(s ?? '').replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]!));
export const pesos = (n: number) => '$' + Number(n).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const r2 = (n: number) => Math.round(Number(n) * 100) / 100;

/** La app manda los datos que muestra; deben coincidir con la cotización guardada en la base. */
export function revisarCoincidencia(app: Partial<CotizacionCorreo>, base: CotizacionCorreo): string | null {
  if (String(app.folio ?? '') !== base.folio) return 'El folio no coincide con la cotización guardada.';
  if (normaliza(app.correo) !== normaliza(base.correo)) return 'El correo no es el que tiene capturado el cliente.';
  if (Math.abs(r2(Number(app.total)) - r2(base.total)) > 0.01) return 'El total no coincide con la cotización guardada. Guarda los cambios de la cotización antes de enviarla.';
  const a = Array.isArray(app.productos) ? app.productos : [];
  if (a.length !== base.productos.length) return 'Los productos no coinciden con la cotización guardada. Guarda los cambios de la cotización antes de enviarla.';
  for (let i = 0; i < a.length; i++) {
    if (Number(a[i].cantidad) !== Number(base.productos[i].cantidad) || Math.abs(r2(a[i].precio) - r2(base.productos[i].precio)) > 0.01) {
      return 'Las cantidades o precios no coinciden con la cotización guardada. Guarda los cambios de la cotización antes de enviarla.';
    }
  }
  return null;
}

/** En modo prueba solo se envía al correo permitido. Regresa el error o null. */
export function revisarModoPrueba(modo: string, destino: string, permitido: string): string | null {
  if (modo === 'produccion') return null;
  if (!permitido) return 'Modo prueba: falta el correo permitido (secreto RESEND_CORREO_PRUEBA).';
  if (normaliza(destino) !== normaliza(permitido)) return `Modo prueba: solo se puede enviar a ${permitido}.`;
  return null;
}

export function asunto(c: CotizacionCorreo) { return `Cotización ${c.folio} · DRM Medical`; }

export function htmlCotizacion(c: CotizacionCorreo): string {
  const filas = c.productos.map((p) => {
    const imp = p.importe ?? r2(p.precio * p.cantidad);
    return `<tr><td style="padding:6px 8px;border-bottom:1px solid #e3eaf2">${esc(p.descripcion)}</td>` +
      `<td style="padding:6px 8px;border-bottom:1px solid #e3eaf2;text-align:right">${esc(p.cantidad)}</td>` +
      `<td style="padding:6px 8px;border-bottom:1px solid #e3eaf2;text-align:right">${pesos(p.precio)}</td>` +
      `<td style="padding:6px 8px;border-bottom:1px solid #e3eaf2;text-align:right">${pesos(imp)}</td></tr>`;
  }).join('');
  const tot = (k: string, v: number, fuerte = false) =>
    `<tr><td colspan="3" style="padding:4px 8px;text-align:right;${fuerte ? 'font-weight:700;color:#003060' : 'color:#44607e'}">${k}</td>` +
    `<td style="padding:4px 8px;text-align:right;${fuerte ? 'font-weight:700;color:#003060' : ''}">${pesos(v)}</td></tr>`;
  return `<!doctype html><html><body style="margin:0;background:#f4f7fb;font-family:Arial,Helvetica,sans-serif;color:#1d2b3a">
<div style="max-width:640px;margin:0 auto;background:#ffffff">
  <div style="padding:16px 20px;font-weight:800;color:#003060;font-size:18px">INSUMOS MÉDICOS DRM</div>
  <div style="background:#00b0f0;color:#ffffff;padding:10px 20px;font-weight:700">COTIZACIÓN ${esc(c.folio)}</div>
  <div style="padding:16px 20px">
    <p>Hola, ${esc(c.cliente)}.</p>
    <p>Le compartimos su cotización <b>${esc(c.folio)}</b>${c.fecha ? ` del ${esc(c.fecha)}` : ''}.</p>
    <table style="width:100%;border-collapse:collapse;font-size:14px">
      <thead><tr style="background:#eaf6fd;color:#003060">
        <th style="padding:6px 8px;text-align:left">Producto</th><th style="padding:6px 8px;text-align:right">Cant.</th>
        <th style="padding:6px 8px;text-align:right">Precio</th><th style="padding:6px 8px;text-align:right">Importe</th></tr></thead>
      <tbody>${filas}</tbody>
      <tfoot>${c.subtotal != null ? tot('Subtotal', c.subtotal) : ''}${c.iva ? tot('IVA 16 %', c.iva) : ''}${tot('Total MXN', c.total, true)}</tfoot>
    </table>
    <p style="color:#44607e;font-size:12px">Precios en pesos mexicanos. Cotización sujeta a disponibilidad.</p>
    ${c.vendedor ? `<p>Atiende: ${esc(c.vendedor)}</p>` : ''}
    <p>DRM Medical · www.drmmedical.com</p>
  </div>
</div></body></html>`;
}

export function textoCotizacion(c: CotizacionCorreo): string {
  const l = c.productos.map((p) => `- ${p.descripcion}: ${p.cantidad} x ${pesos(p.precio)}`).join('\n');
  return `Hola, ${c.cliente}.\n\nLe compartimos su cotización ${c.folio}.\n\n${l}\n\nTotal MXN: ${pesos(c.total)}\n\nDRM Medical`;
}

/** Gmail si se pide o si están sus secretos; si no, Resend. */
export function elegirProveedor(forzado: string | undefined, hayGmail: boolean): 'gmail' | 'resend' {
  const f = String(forzado ?? '').trim().toLowerCase();
  if (f === 'gmail' || f === 'resend') return f;
  return hayGmail ? 'gmail' : 'resend';
}
