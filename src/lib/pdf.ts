import { toJpeg, toSvg } from 'html-to-image';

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
  const margen = 24, ancho = 612 - 2 * margen, alto = Math.round((ancho * altoPx) / anchoPx);
  return armarPdf([{ jpeg, anchoPx, altoPx }], { anchoPag: 612, altoPag: alto + 2 * margen, margen });
}

interface PaginaJpeg { jpeg: Uint8Array; anchoPx: number; altoPx: number }

/** Arma el PDF: una imagen JPEG por página, todas del mismo tamaño. */
export function armarPdf(paginas: PaginaJpeg[], { anchoPag, altoPag, margen }: { anchoPag: number; altoPag: number; margen: number }): Blob {
  const enc = new TextEncoder();
  const partes: Uint8Array[] = []; const offsets: number[] = []; let largo = 0;
  const push = (x: string | Uint8Array) => { const b = typeof x === 'string' ? enc.encode(x) : x; partes.push(b); largo += b.length; };
  const obj = (n: number, cuerpo: string | (string | Uint8Array)[]) => {
    offsets[n] = largo; push(`${n} 0 obj\n`);
    (Array.isArray(cuerpo) ? cuerpo : [cuerpo]).forEach(push); push('\nendobj\n');
  };
  const contenido = `q ${anchoPag - 2 * margen} 0 0 ${altoPag - 2 * margen} ${margen} ${margen} cm /Im0 Do Q`;
  push('%PDF-1.4\n%\xE2\xE3\xCF\xD3\n');
  obj(1, '<< /Type /Catalog /Pages 2 0 R >>');
  obj(2, `<< /Type /Pages /Kids [${paginas.map((_, i) => `${3 + i * 3} 0 R`).join(' ')}] /Count ${paginas.length} >>`);
  paginas.forEach((p, i) => {
    const n = 3 + i * 3;
    obj(n, `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${anchoPag} ${altoPag}] /Resources << /XObject << /Im0 ${n + 1} 0 R >> >> /Contents ${n + 2} 0 R >>`);
    obj(n + 1, [`<< /Type /XObject /Subtype /Image /Width ${p.anchoPx} /Height ${p.altoPx} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${p.jpeg.length} >>\nstream\n`, p.jpeg, '\nendstream']);
    obj(n + 2, `<< /Length ${contenido.length} >>\nstream\n${contenido}\nendstream`);
  });
  const xref = largo, total = offsets.length;
  push(`xref\n0 ${total}\n0000000000 65535 f \n${offsets.slice(1).map((o) => String(o).padStart(10, '0') + ' 00000 n \n').join('')}`);
  push(`trailer\n<< /Size ${total} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`);
  return new Blob(partes as BlobPart[], { type: 'application/pdf' });
}

/**
 * Reparte el contenido en hojas. `cortes` son las posiciones donde se puede cortar (nunca a media fila), en orden;
 * `primera` y `resto` son lo que cabe en la primera hoja y en las siguientes. Regresa [desde, hasta] de cada hoja.
 */
export function repartirHojas(cortes: number[], fin: number, primera: number, resto: number): [number, number][] {
  const hojas: [number, number][] = []; let desde = 0;
  while (fin - desde > (hojas.length ? resto : primera) + 0.5) {
    const tope = desde + (hojas.length ? resto : primera);
    const corte = cortes.filter((c) => c > desde && c <= tope).pop() ?? tope;
    hojas.push([desde, corte]); desde = corte;
  }
  hojas.push([desde, fin]);
  return hojas;
}

const FUENTES: [string, string, string][] = [['regular', '400', 'normal'], ['bold', '700', 'normal'], ['italic', '400', 'italic']];
let fuentesCss: Promise<string> | null = null;
/** Las letras del formato van incrustadas para que el PDF salga igual en cualquier celular o computadora. */
function cssFuentes(): Promise<string> {
  fuentesCss ??= Promise.all(FUENTES.map(async ([archivo, peso, estilo]) => {
    const r = await fetch(`/fuentes/drm-serif-${archivo}.woff2`);
    if (!r.ok) throw new Error('No se pudieron cargar las letras del documento. Revisa tu conexión e intenta de nuevo.');
    return `@font-face{font-family:'DRM Serif';font-weight:${peso};font-style:${estilo};src:url(data:font/woff2;base64,${await aBase64(await r.blob())}) format('woff2')}`;
  })).then((x) => x.join('\n')).catch((e) => { fuentesCss = null; throw e; });
  return fuentesCss;
}

/** Dibuja el nodo a tamaño exacto. html-to-image achica las letras (13.33 px → 12.9 px): aquí se les regresa su medida real. */
async function dibujar(nodo: HTMLElement, css: string, escala: number): Promise<HTMLCanvasElement> {
  let svg = decodeURIComponent((await toSvg(nodo, { backgroundColor: '#ffffff', cacheBust: true, fontEmbedCSS: css })).split('utf-8,')[1]);
  const medidas = new Set([nodo, ...nodo.querySelectorAll('*')].map((e) => parseFloat(getComputedStyle(e).fontSize)));
  medidas.forEach((m) => { svg = svg.split(`font-size: ${Math.floor(m) - 0.1}px`).join(`font-size: ${m}px`); });
  const img = new Image(); img.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`; await img.decode();
  const c = document.createElement('canvas'); c.width = Math.round(nodo.offsetWidth * escala); c.height = Math.round(nodo.offsetHeight * escala);
  const g = c.getContext('2d')!;
  const pintar = () => { g.fillStyle = '#ffffff'; g.fillRect(0, 0, c.width, c.height); g.drawImage(img, 0, 0, c.width, c.height); };
  pintar();
  // Safari puede omitir el logo y las letras la primera vez que dibuja.
  if (/^((?!chrome|android).)*safari/i.test(navigator.userAgent)) { await new Promise((r) => setTimeout(r, 300)); pintar(); }
  return c;
}

/** Cotización en hojas tamaño carta (612 × 792 pt). Si los insumos no caben en una, sigue en otra con el encabezado de la tabla. */
export async function cotizacionAPdf(nodo: HTMLElement): Promise<Blob> {
  const css = await cssFuentes();
  await Promise.all(FUENTES.map(([, peso, estilo]) => document.fonts.load(`${estilo} ${peso} 10pt 'DRM Serif'`)));
  const logo = nodo.querySelector('img'); if (logo) await logo.decode().catch(() => undefined);

  const caja = nodo.getBoundingClientRect(); const px = nodo.offsetWidth / 612;   // px de pantalla por punto
  const y = (el: Element) => el.getBoundingClientRect().top - caja.top;
  const cab = nodo.querySelector('thead')!; const altoCab = cab.getBoundingClientRect().height;
  const cierre = nodo.querySelector('.hc-cierre')!; const totales = nodo.querySelector('.hc-tot')!;
  const cortes = [...[...nodo.querySelectorAll('tbody:not(.hc-tot) tr')].slice(1).map(y), y(totales), y(cierre)];
  const fin = cierre.getBoundingClientRect().bottom - caja.top;
  const arriba = 45 * px, alto = 792 * px;
  const hojas = repartirHojas(cortes, fin, alto - arriba, alto - 2 * arriba - altoCab);

  // Máximo de px por lienzo en iPhone (~16.7 millones).
  const k = Math.min(2.75, Math.sqrt(16e6 / (nodo.offsetWidth * nodo.offsetHeight)));
  const todo = await dibujar(nodo, css, k);
  const s = todo.width / nodo.offsetWidth;

  const paginas = await Promise.all(hojas.map(async ([a, b], i) => {
    const c = document.createElement('canvas'); c.width = todo.width; c.height = Math.round(alto * s);
    const g = c.getContext('2d')!; g.fillStyle = '#ffffff'; g.fillRect(0, 0, c.width, c.height);
    const copiar = (de: number, hasta: number, en: number) => {
      const h = Math.round((hasta - de) * s);
      if (h > 0) g.drawImage(todo, 0, Math.round(de * s), todo.width, h, 0, Math.round(en * s), todo.width, h);
    };
    if (i === 0) copiar(a, b, 0);
    else {
      const conTabla = a < y(cierre) - 1;
      if (conTabla) copiar(y(cab), y(cab) + altoCab, arriba);
      copiar(a, b, arriba + (conTabla ? altoCab : 0));
    }
    const blob = await new Promise<Blob>((ok, mal) => c.toBlob((x) => (x ? ok(x) : mal(new Error('No se pudo crear el PDF.'))), 'image/jpeg', 0.92));
    return { jpeg: new Uint8Array(await blob.arrayBuffer()), anchoPx: c.width, altoPx: c.height };
  }));
  return armarPdf(paginas, { anchoPag: 612, altoPag: 792, margen: 0 });
}
