import { useMemo, useRef, useState } from 'react';
import type { Producto } from '../lib/types';
import { pesos } from '../lib/format';

/**
 * Selector FIJO (sticky) de productos: un solo buscador por código, nombre o lista completa.
 * Al elegir, agrega a la lista de abajo y el buscador queda limpio. No abre otro seleccionador.
 */
export default function SelectorProductos({ productos, onAgregar }: { productos: Producto[]; onAgregar: (p: Producto, cantidad: number) => void }) {
  const [texto, setTexto] = useState('');
  const [cantidad, setCantidad] = useState('');   // vacío = 1 (el «1» es solo de ejemplo)
  const [lista, setLista] = useState(false);
  const [sel, setSel] = useState(0);
  const ref = useRef<HTMLInputElement>(null);

  const resultados = useMemo(() => {
    const t = texto.trim().toLowerCase();
    if (!t) return lista ? productos : [];
    const exacto = productos.filter((p) => String(p.codigo) === t);
    const porCodigo = productos.filter((p) => String(p.codigo).startsWith(t) && String(p.codigo) !== t);
    const palabras = t.split(/\s+/);
    const porNombre = productos.filter((p) => !String(p.codigo).startsWith(t) && palabras.every((w) => p.nombre.toLowerCase().includes(w)));
    return [...exacto, ...porCodigo, ...porNombre].slice(0, 60);
  }, [texto, lista, productos]);

  function elegir(p: Producto) {
    onAgregar(p, Math.max(1, parseInt(cantidad) || 1));
    setTexto(''); setCantidad(''); setLista(false); setSel(0);
    ref.current?.focus();
  }

  return (
    <div className="selector-fijo">
      <div className="fila" style={{ gap: 8, flexWrap: 'nowrap' }}>
        <input
          ref={ref} className="caja" placeholder="Buscar insumo por código o nombre…" value={texto} style={{ flex: 1 }}
          onChange={(e) => { setTexto(e.target.value); setSel(0); }}
          onKeyDown={(e) => {
            if (e.key === 'ArrowDown') { e.preventDefault(); setSel((s) => Math.min(s + 1, resultados.length - 1)); }
            if (e.key === 'ArrowUp') { e.preventDefault(); setSel((s) => Math.max(s - 1, 0)); }
            if (e.key === 'Enter' && resultados[sel]) { e.preventDefault(); elegir(resultados[sel]); }
            if (e.key === 'Escape') { setTexto(''); setLista(false); }
          }}
        />
        <input type="number" min={1} className="caja" style={{ width: 70 }} value={cantidad} placeholder="1" aria-label="Cantidad"
          onChange={(e) => setCantidad(e.target.value.replace(/\D/g, ''))} />
        <button type="button" className={`btn chico ${lista ? '' : 'sec'}`} onClick={() => { setLista(!lista); setTexto(''); }}>
          {lista ? 'Ocultar lista' : 'Lista'}
        </button>
      </div>
      {resultados.length > 0 && (
        <div className="resultados">
          {resultados.map((p, i) => (
            <div key={p.codigo} className={`res ${i === sel ? 'sel' : ''}`} onMouseDown={(e) => { e.preventDefault(); elegir(p); }}>
              <span className="cod">{p.codigo}</span>
              <span className="nom">{p.nombre}</span>
              <span className="num"><b>{pesos(p.precio_lista)}</b></span>
            </div>
          ))}
        </div>
      )}
      {texto && resultados.length === 0 && <div className="muted" style={{ padding: 6 }}>Sin resultados en la lista de precios.</div>}
    </div>
  );
}
