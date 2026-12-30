import type { Renglon } from '../lib/types';
import { pesos } from '../lib/format';
import { descuentoPct, r2, totales } from '../lib/calculos';
import { supabase } from '../lib/supabase';
import { useCarga } from '../lib/datos';
import { motivoFalta } from './PedidosSinStock';

type Disp = { codigo: number; stock: number; apartado: number; disponible: number };

/**
 * Lista de insumos con importe y desglose. En cotización se puede bajar el precio (descuento);
 * nunca subirlo arriba de la lista (la base también lo rechaza).
 */
export default function Renglones({ renglones, onCambio, conIva, permitirDescuento, soloLectura, verStock, paqueteria = 0 }: {
  renglones: Renglon[]; onCambio?: (r: Renglon[]) => void; conIva: boolean; permitirDescuento?: boolean; soloLectura?: boolean;
  /** Avisa en cada renglón si lo pedido no alcanza (sin existencia o ya apartado para otros pedidos). */
  verStock?: boolean;
  /** Envío fuera de la ciudad: se suma al subtotal. */
  paqueteria?: number;
}) {
  const { datos: disp } = useCarga(async () => {
    if (!verStock) return new Map<number, Disp>();
    const { data } = await supabase.rpc('stock_disponible');
    return new Map(((Array.isArray(data) ? data : []) as Disp[]).map((d) => [d.codigo, d]));
  }, [verStock]);
  const t = totales(renglones, conIva, paqueteria);
  const set = (i: number, cambio: Partial<Renglon>) => onCambio?.(renglones.map((r, j) => (j === i ? { ...r, ...cambio } : r)));

  return (
    <div>
      <div className="tabla-caja">
        <table className="tabla">
          <thead><tr><th>Código</th><th>Producto</th><th className="num">Cant.</th><th className="num">Precio</th><th className="num">Desc.</th><th className="num">Importe</th>{!soloLectura && <th />}</tr></thead>
          <tbody>
            {renglones.length === 0 && <tr><td colSpan={7} className="muted">Agrega insumos con el buscador fijo de arriba.</td></tr>}
            {renglones.map((r, i) => {
              const arriba = r.precio_aplicado > r.precio_lista;
              const d = descuentoPct(r.precio_lista, r.precio_aplicado);
              return (
                <tr key={r.codigo}>
                  <td><b>{r.codigo}</b></td>
                  <td>{r.descripcion}</td>
                  <td className="num">
                    {soloLectura ? r.cantidad : (
                      <input type="number" min={1} className="caja" value={r.cantidad || ''} placeholder="1" aria-label={`Cantidad ${r.codigo}`}
                        style={{ width: 70, borderColor: r.cantidad ? undefined : 'var(--error)' }}
                        onChange={(e) => set(i, { cantidad: Math.max(0, parseInt(e.target.value) || 0) })} />
                    )}
                    {(() => {
                      const d = disp?.get(r.codigo); const pide = r.cantidad || 1;
                      if (!d || pide <= d.disponible) return null;
                      return <div data-testid={`falta-${r.codigo}`} style={{ color: 'var(--error)', fontSize: '.75rem', textAlign: 'left', maxWidth: 220 }}>⚠️ No alcanza: {motivoFalta({ estado: 'pendiente', pedido: pide, ...d })}</div>;
                    })()}
                  </td>
                  <td className="num">
                    {permitirDescuento && !soloLectura ? (
                      <div>
                        <input type="number" step="0.01" min={0} max={r.precio_lista} className="caja" aria-label={`Precio ${r.codigo}`}
                          style={{ width: 110, borderColor: arriba ? 'var(--error)' : undefined }}
                          value={r.precio_aplicado} onChange={(e) => set(i, { precio_aplicado: r2(parseFloat(e.target.value) || 0) })} />
                        <div className="muted" style={{ fontSize: '.75rem' }}>Lista {pesos(r.precio_lista)}</div>
                        {arriba && <div style={{ color: 'var(--error)', fontSize: '.75rem' }}>No puede ser mayor a la lista</div>}
                      </div>
                    ) : <>{pesos(r.precio_aplicado)}{d > 0 && <div className="muted" style={{ fontSize: '.75rem' }}>Lista {pesos(r.precio_lista)}</div>}</>}
                  </td>
                  <td className="num">{d > 0 ? `${d.toFixed(2)}%` : '—'}</td>
                  <td className="num"><b>{pesos(r2(r.precio_aplicado * r.cantidad))}</b></td>
                  {!soloLectura && <td><button type="button" className="btn texto" onClick={() => onCambio?.(renglones.filter((_, j) => j !== i))} aria-label={`Quitar ${r.codigo}`}>✕</button></td>}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <div className="totales" style={{ marginTop: 10 }}>
        {paqueteria > 0 && <div><span>Paquetería / envío</span><span>{pesos(paqueteria)}</span></div>}
        <div><span>Subtotal</span><span>{pesos(t.subtotal)}</span></div>
        <div><span>IVA 16%</span><span>{conIva ? pesos(t.iva) : 'Sin IVA'}</span></div>
        <div className="total"><span>Total</span><span>{pesos(t.total)}</span></div>
      </div>
    </div>
  );
}
