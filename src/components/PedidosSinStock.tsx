/** Pedidos cuyo producto no alcanza: por falta de stock o porque lo que hay ya está apartado para otros pedidos. */
export interface FaltaStock {
  solicitud_id: number; folio: string; estado: string; vendedor_id: string; cliente_id: number;
  codigo: number; nombre: string; pedido: number; stock: number; apartado: number; disponible: number;
}

/** Texto de por qué no alcanza un renglón. */
export function motivoFalta(f: Pick<FaltaStock, 'estado' | 'pedido' | 'stock' | 'apartado' | 'disponible'>): string {
  if (f.estado === 'autorizada') return `Hay ${f.stock} y ya se apartaron ${f.apartado}: faltan ${-f.disponible} para surtir todo lo apartado`;
  if (f.stock <= 0) return `Pide ${f.pedido} y no hay existencia`;
  if (f.disponible <= 0) return `Pide ${f.pedido}: las ${f.stock} que hay ya están apartadas para otros pedidos`;
  return `Pide ${f.pedido} y solo hay ${f.disponible} disponibles${f.apartado > 0 ? ` (${f.apartado} apartadas para otros pedidos)` : ''}`;
}

export default function PedidosSinStock({ filas, cliente, vendedora, onVer }: {
  filas: FaltaStock[]; cliente: (id: number) => string; vendedora?: (id: string) => string; onVer: (id: number) => void;
}) {
  const porSol = new Map<number, FaltaStock[]>();
  filas.forEach((f) => porSol.set(f.solicitud_id, [...(porSol.get(f.solicitud_id) ?? []), f]));
  return (
    <>
      {[...porSol.values()].map((fs) => (
        <div key={fs[0].solicitud_id} className="tarjeta fila entre" style={{ borderLeft: '4px solid var(--error)' }}>
          <div><b>{fs[0].folio}</b> · {cliente(fs[0].cliente_id)}{vendedora && ` · ${vendedora(fs[0].vendedor_id)}`}
            <span className={`etiqueta ${fs[0].estado}`} style={{ marginLeft: 6 }}>{fs[0].estado === 'pendiente' ? 'Pendiente' : 'Apartado'}</span>
            {fs.map((f) => <div key={f.codigo} className="muted">⚠️ <b>{f.codigo}</b> {f.nombre}: {motivoFalta(f)}</div>)}</div>
          <button className="btn sec chico" onClick={() => onVer(fs[0].solicitud_id)}>Ver solicitud</button>
        </div>
      ))}
    </>
  );
}
