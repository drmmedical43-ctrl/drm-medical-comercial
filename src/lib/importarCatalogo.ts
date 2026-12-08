/**
 * Lectura del catálogo desde el Excel de DRM. Los precios salen SOLO de las hojas
 * «Datos (no mover)» y «ARTICULOS». Las hojas SOL. FACTURA / SOL. REMISION son ejemplos
 * (traen precios como $1,300 o $4,200) y se ignoran siempre.
 */
export interface Hoja { nombre: string; filas: unknown[][] }

export interface FilaCatalogo {
  codigo: number; nombre: string; precio_lista: number; venta_usd_ref: number | null;
  descuento_pct: number | null; costo: number | null;
}

export interface LecturaCatalogo {
  filas: FilaCatalogo[];
  errores: string[];   // bloquean la importación
  avisos: string[];    // informativos
}

const txt = (v: unknown) => String(v ?? '').replace(/\s+/g, ' ').trim();
const num = (v: unknown): number | null => {
  if (v === null || v === undefined || v === '') return null;
  const n = typeof v === 'number' ? v : Number(String(v).replace(/[$,\s]/g, ''));
  return Number.isFinite(n) ? n : null;
};
const r2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;

function tabla(h: Hoja) {
  const iCab = h.filas.findIndex((r) => r.some((c) => /^c[oó]digo$/i.test(txt(c))) && r.some((c) => /^producto$/i.test(txt(c))));
  if (iCab < 0) return null;
  const cab = h.filas[iCab].map((c) => txt(c).toUpperCase());
  const col = (re: RegExp) => cab.findIndex((c) => re.test(c));
  return {
    iCab, cab,
    iCod: col(/^C[OÓ]DIGO$/), iNom: col(/^PRODUCTO$/), iVenta: col(/^VENTA PESO MEX$/), iUsd: col(/^VENTA USD$/),
    iCosto: col(/^COSTO UNITARIO$/), iDesc: col(/DESCUENTO/),
  };
}

export function leerCatalogo(hojas: Hoja[]): LecturaCatalogo {
  const errores: string[] = [];
  const avisos: string[] = [];
  const hDatos = hojas.find((h) => /^datos/i.test(h.nombre.trim()));
  const hArt = hojas.find((h) => /^art[ií]culos$/i.test(h.nombre.trim()));
  if (!hDatos) errores.push('No encontré la hoja «Datos (no mover)».');
  if (!hArt) errores.push('No encontré la hoja «ARTICULOS».');
  if (!hDatos || !hArt) return { filas: [], errores, avisos };

  const tD = tabla(hDatos); const tA = tabla(hArt);
  if (!tD || tD.iVenta < 0) errores.push('La hoja Datos no tiene los encabezados CODIGO / PRODUCTO / VENTA PESO MEX.');
  if (!tA || tA.iVenta < 0) errores.push('La hoja ARTICULOS no tiene los encabezados CODIGO / PRODUCTO / VENTA PESO MEX.');
  if (!tD || !tA || errores.length) return { filas: [], errores, avisos };

  const art = new Map<number, { nombre: string; precio: number | null }>();
  for (const r of hArt.filas.slice(tA.iCab + 1)) {
    const cod = num(r[tA.iCod]);
    if (cod === null) continue;
    art.set(cod, { nombre: txt(r[tA.iNom]), precio: num(r[tA.iVenta]) });
  }

  const filas: FilaCatalogo[] = [];
  const vistos = new Set<number>();
  for (const r of hDatos.filas.slice(tD.iCab + 1)) {
    const cod = num(r[tD.iCod]);
    const nombre = txt(r[tD.iNom]);
    if (cod === null && !nombre) continue;
    if (cod === null || !Number.isInteger(cod)) { errores.push(`Datos: renglón «${nombre}» sin código numérico.`); continue; }
    if (vistos.has(cod)) { errores.push(`Datos: el código ${cod} está repetido.`); continue; }
    vistos.add(cod);
    const precio = num(r[tD.iVenta]);
    if (precio === null || precio < 0) { errores.push(`Código ${cod}: precio de venta vacío o inválido en Datos.`); continue; }
    const a = art.get(cod);
    if (!a) { errores.push(`Código ${cod} está en Datos pero no en ARTICULOS.`); continue; }
    if (a.precio === null || r2(a.precio) !== r2(precio)) {
      errores.push(`Código ${cod}: precio distinto entre Datos (${precio}) y ARTICULOS (${a.precio ?? 'vacío'}). Corrígelo en el Excel.`);
      continue;
    }
    if (a.nombre && a.nombre.toLowerCase() !== nombre.toLowerCase()) {
      avisos.push(`Código ${cod}: el nombre difiere entre hojas; se usa el de Datos («${nombre}»).`);
    }
    const desc = tD.iDesc >= 0 ? num(r[tD.iDesc]) : null;
    filas.push({
      codigo: cod, nombre, precio_lista: r2(precio),
      venta_usd_ref: tD.iUsd >= 0 && num(r[tD.iUsd]) !== null ? r2(num(r[tD.iUsd])!) : null,
      descuento_pct: desc, costo: tD.iCosto >= 0 && num(r[tD.iCosto]) !== null ? r2(num(r[tD.iCosto])!) : null,
    });
  }
  for (const cod of art.keys()) if (!vistos.has(cod)) errores.push(`Código ${cod} está en ARTICULOS pero no en Datos.`);
  for (const f of filas) if (f.precio_lista === 0) avisos.push(`Código ${f.codigo} («${f.nombre}») tiene precio $0: entra inactivo hasta que tenga precio.`);
  return { filas, errores, avisos };
}

export type EstadoFila = 'nuevo' | 'cambia' | 'igual';
export interface Comparacion extends FilaCatalogo { estado: EstadoFila; precio_anterior: number | null; cambios: string[] }

/** Compara contra el catálogo actual para la vista previa. */
export function compararCatalogo(
  filas: FilaCatalogo[],
  actuales: { codigo: number; nombre: string; precio_lista: number; descuento_distribuidores_pct: number | null; venta_usd_ref: number | null }[],
  costos: Map<number, number> | null,
): Comparacion[] {
  const mapa = new Map(actuales.map((p) => [p.codigo, p]));
  return filas.map((fila) => {
    let f = fila;
    const a = mapa.get(f.codigo);
    if (!a) return { ...f, estado: 'nuevo', precio_anterior: null, cambios: [] };
    // Excel en $0 y la app ya tiene precio: se conserva el de la app (igual que importar_productos)
    if (f.precio_lista === 0 && Number(a.precio_lista) > 0) f = { ...f, precio_lista: Number(a.precio_lista) };
    const cambios: string[] = [];
    if (a.nombre !== f.nombre) cambios.push('nombre');
    if (Number(a.precio_lista) !== f.precio_lista) cambios.push('precio');
    if ((a.descuento_distribuidores_pct === null ? null : Number(a.descuento_distribuidores_pct)) !== f.descuento_pct) cambios.push('descuento');
    if ((a.venta_usd_ref === null ? null : Number(a.venta_usd_ref)) !== f.venta_usd_ref) cambios.push('USD ref.');
    if (costos && f.costo !== null && costos.get(f.codigo) !== f.costo) cambios.push('costo');
    return { ...f, estado: cambios.length ? 'cambia' : 'igual', precio_anterior: Number(a.precio_lista), cambios };
  });
}
