import { toJpeg } from 'html-to-image';

/** Dibuja un nodo (el documento formal) y lo convierte en PDF de una página. */
export async function nodoAPdf(nodo: HTMLElement): Promise<Blob> {
  const op = { pixelRatio: 2, backgroundColor: '#ffffff', cacheBust: true, quality: 0.92 };
  let url = await toJpeg(nodo, op).catch(() => '');
  if (!url) url = await toJpeg(nodo, { ...op, skipFonts: true });   // si las fuentes externas no se pueden incrustar
  const bin = atob(url.split(',')[1]); const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  const img = new Image(); img.src = url; await img.decode();
  return jpegAPdf(bytes, img.naturalWidth, img.naturalHeight);
}

/** Blob a base64 (sin el prefijo data:). */
export async function aBase64(b: Blob): Promise<string> {
  const bytes = new Uint8Array(await b.arrayBuffer()); let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}

/**
 * PDF de una sola página con una imagen JPEG (el documento formal ya dibujado), sin librerías externas.
 * La página mide carta de ancho (612 pt) con margen de 24 pt y el alto que necesite el documento.
 */
export function jpegAPdf(jpeg: Uint8Array, anchoPx: number, altoPx: number): Blob {
  const margen = 24, anchoPag = 612, anchoImg = anchoPag - 2 * margen;
  const altoImg = Math.round((anchoImg * altoPx) / anchoPx), altoPag = altoImg + 2 * margen;
  const enc = new TextEncoder();
  const partes: Uint8Array[] = []; const offsets: number[] = []; let largo = 0;
  const push = (x: string | Uint8Array) => { const b = typeof x === 'string' ? enc.encode(x) : x; partes.push(b); largo += b.length; };
  const obj = (n: number, cuerpo: string | (string | Uint8Array)[]) => {
    offsets[n] = largo; push(`${n} 0 obj\n`);
    (Array.isArray(cuerpo) ? cuerpo : [cuerpo]).forEach(push); push('\nendobj\n');
  };
  const contenido = `q ${anchoImg} 0 0 ${altoImg} ${margen} ${margen} cm /Im0 Do Q`;
  push('%PDF-1.4\n%\xE2\xE3\xCF\xD3\n');
  obj(1, '<< /Type /Catalog /Pages 2 0 R >>');
  obj(2, '<< /Type /Pages /Kids [3 0 R] /Count 1 >>');
  obj(3, `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${anchoPag} ${altoPag}] /Resources << /XObject << /Im0 4 0 R >> >> /Contents 5 0 R >>`);
  obj(4, [`<< /Type /XObject /Subtype /Image /Width ${anchoPx} /Height ${altoPx} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${jpeg.length} >>\nstream\n`, jpeg, '\nendstream']);
  obj(5, `<< /Length ${contenido.length} >>\nstream\n${contenido}\nendstream`);
  const xref = largo;
  push(`xref\n0 6\n0000000000 65535 f \n${offsets.slice(1).map((o) => String(o).padStart(10, '0') + ' 00000 n \n').join('')}`);
  push(`trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`);
  return new Blob(partes as BlobPart[], { type: 'application/pdf' });
}
