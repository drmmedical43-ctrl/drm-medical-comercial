/**
 * Lectura flexible de Excel para importar cartera (Cobranza) y clientes. Busca en cada hoja el renglón de
 * encabezados que tenga las columnas obligatorias (acepta varios nombres por columna, sin importar acentos
 * ni mayúsculas) y regresa un objeto por renglón con el número de renglón del Excel.
 */
import type { Hoja } from './importarCatalogo';

export interface Columna { clave: string; nombres: string[]; obligatoria?: boolean; tipo?: 'texto' | 'numero' | 'fecha' }
export interface Lectura { filas: Record<string, unknown>[]; errores: string[]; hoja: string | null; columnas: string[] }

const norm = (v: unknown) => String(v ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/gi, ' ').trim().toLowerCase();
const txt = (v: unknown) => String(v ?? '').replace(/\s+/g, ' ').trim();

export function numero(v: unknown): number | null {
  if (v === null || v === undefined || v === '') return null;
  if (typeof v === 'number') return v;
  const n = Number(String(v).replace(/[$,\s]/g, ''));
  return Number.isFinite(n) ? n : null;
}

/** Fecha a AAAA-MM-DD. Acepta fecha de Excel, número de serie, «dd/mm/aaaa», «dd-mm-aa» y «aaaa-mm-dd». */
export function fechaISO(v: unknown): string | null {
  if (v === null || v === undefined || v === '') return null;
  const dos = (n: number) => String(n).padStart(2, '0');
  if (v instanceof Date && !isNaN(v.getTime())) return `${v.getUTCFullYear()}-${dos(v.getUTCMonth() + 1)}-${dos(v.getUTCDate())}`;
  if (typeof v === 'number' && v > 20000 && v < 80000) {   // número de serie de Excel
    const d = new Date(Date.UTC(1899, 11, 30) + v * 86_400_000);
    return `${d.getUTCFullYear()}-${dos(d.getUTCMonth() + 1)}-${dos(d.getUTCDate())}`;
  }
  const s = txt(v);
  let m = /^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})/.exec(s);
  if (m) return valida(+m[1], +m[2], +m[3]);
  m = /^(\d{1,2})[-/.](\d{1,2})[-/.](\d{2,4})$/.exec(s);
  if (m) { const a = +m[3] < 100 ? 2000 + +m[3] : +m[3]; return valida(a, +m[2], +m[1]); }
  return null;
  function valida(a: number, mes: number, d: number) {
    const f = new Date(Date.UTC(a, mes - 1, d));
    return f.getUTCMonth() === mes - 1 && f.getUTCDate() === d ? `${a}-${dos(mes)}-${dos(d)}` : null;
  }
}

export function leerTabla(hojas: Hoja[], columnas: Columna[], queEs: string): Lectura {
  const nombres = columnas.map((c) => ({ ...c, n: c.nombres.map(norm) }));
  const oblig = nombres.filter((c) => c.obligatoria);
  for (const h of hojas) {
    const iCab = h.filas.slice(0, 30).findIndex((r) => oblig.every((c) => r.some((x) => c.n.includes(norm(x)))));
    if (iCab < 0) continue;
    const cab = h.filas[iCab].map(norm);
    const idx = new Map(nombres.map((c) => [c.clave, cab.findIndex((x) => c.n.includes(x))]));
    const filas: Record<string, unknown>[] = []; const errores: string[] = [];
    h.filas.slice(iCab + 1).forEach((r, k) => {
      const renglon = iCab + k + 2;
      if (!r.some((x) => txt(x) !== '')) return;
      const o: Record<string, unknown> = { fila: renglon };
      for (const c of nombres) {
        const i = idx.get(c.clave)!; if (i < 0) continue;
        const v = r[i];
        if (c.tipo === 'numero') {
          const n = numero(v);
          if (txt(v) !== '' && n === null) errores.push(`Renglón ${renglon}: «${c.nombres[0]}» no es un número («${txt(v)}»).`);
          o[c.clave] = n;
        } else if (c.tipo === 'fecha') {
          const f = fechaISO(v);
          if (txt(v) !== '' && !f) errores.push(`Renglón ${renglon}: «${c.nombres[0]}» no es una fecha («${txt(v)}»).`);
          o[c.clave] = f;
        } else o[c.clave] = txt(v);
      }
      filas.push(o);
    });
    if (!filas.length) errores.push(`La hoja «${h.nombre}» no trae renglones de ${queEs}.`);
    return { filas, errores, hoja: h.nombre, columnas: nombres.filter((c) => idx.get(c.clave)! >= 0).map((c) => c.nombres[0]) };
  }
  return { filas: [], errores: [`No encontré los encabezados de ${queEs}: ${oblig.map((c) => `«${c.nombres[0]}»`).join(', ')}. Usa la plantilla.`], hoja: null, columnas: [] };
}

export const COLUMNAS_CARTERA: Columna[] = [
  { clave: 'cliente', nombres: ['Cliente', 'Nombre', 'Razon social', 'Nombre del cliente'], obligatoria: true },
  { clave: 'folio', nombres: ['Folio', 'Factura', 'Folio factura', 'No factura', 'Num factura', 'Documento'], obligatoria: true },
  { clave: 'fecha', nombres: ['Fecha', 'Fecha de entrega', 'Fecha factura', 'Fecha de factura', 'Fecha inicio'], obligatoria: true, tipo: 'fecha' },
  { clave: 'total', nombres: ['Total', 'Monto', 'Importe', 'Monto total', 'Total factura'], obligatoria: true, tipo: 'numero' },
  { clave: 'pagado', nombres: ['Pagado', 'Abonado', 'Abonos', 'Monto pagado'], tipo: 'numero' },
  { clave: 'saldo', nombres: ['Saldo', 'Adeudo', 'Saldo pendiente', 'Debe', 'Por cobrar'], tipo: 'numero' },
  { clave: 'plazo', nombres: ['Plazo', 'Dias', 'Plazo dias', 'Dias de credito', 'Credito'] },
  { clave: 'celular', nombres: ['Celular', 'Telefono', 'WhatsApp', 'Tel'] },
  { clave: 'rfc', nombres: ['RFC'] },
  { clave: 'correo', nombres: ['Correo', 'Email', 'E mail'] },
  { clave: 'vendedor', nombres: ['Vendedor', 'Vendedora', 'Asesor', 'Agente'] },
  { clave: 'compras_previas', nombres: ['Veces que ha comprado', 'Compras', 'Numero de compras', 'Veces'], tipo: 'numero' },
  { clave: 'monto_facturado_previo', nombres: ['Monto facturado', 'Total facturado', 'Monto facturado total', 'Facturado'], tipo: 'numero' },
];

export const COLUMNAS_CLIENTES: Columna[] = [
  { clave: 'nombre', nombres: ['Nombre', 'Cliente', 'Razon social', 'Nombre o razon social'], obligatoria: true },
  { clave: 'celular', nombres: ['Celular', 'Telefono', 'WhatsApp', 'Tel'], obligatoria: true },
  { clave: 'direccion', nombres: ['Direccion', 'Direccion de entrega', 'Domicilio'] },
  { clave: 'correo', nombres: ['Correo', 'Email', 'E mail'] },
  { clave: 'tipo_persona', nombres: ['Tipo de persona', 'Tipo persona', 'Persona', 'PF PM'] },
  { clave: 'rfc', nombres: ['RFC'] },
  { clave: 'direccion_fiscal', nombres: ['Direccion fiscal', 'Domicilio fiscal'] },
  { clave: 'vendedor', nombres: ['Vendedor', 'Vendedora', 'Asesor', 'Agente'] },
  { clave: 'compras_previas', nombres: ['Veces que ha comprado', 'Compras', 'Numero de compras', 'Veces'], tipo: 'numero' },
  { clave: 'monto_facturado_previo', nombres: ['Monto facturado', 'Total facturado', 'Monto facturado total', 'Facturado'], tipo: 'numero' },
];
