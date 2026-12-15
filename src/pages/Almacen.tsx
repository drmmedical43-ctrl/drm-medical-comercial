import { useState } from 'react';
import { supabase } from '../lib/supabase';
import { cargarClientes, q, useCarga } from '../lib/datos';
import { ESTADO_SOL, FLUJO_TXT, fecha, pesos } from '../lib/format';
import type { Producto, Solicitud } from '../lib/types';
import DetalleSolicitud from '../components/DetalleSolicitud';
import PedidosSinStock, { type FaltaStock } from '../components/PedidosSinStock';

type Pestana = 'surtir' | 'transito' | 'consumo' | 'stock';

/** Almacén: por surtir, surtidas en tránsito, consumos de cirugía por registrar y alertas de stock. */
export default function Almacen() {
  const [p, setP] = useState<Pestana>('surtir');
  const [ver, setVer] = useState<number | null>(null);
  const { datos, recargar } = useCarga(async () => {
    const [sols, clientes, alertas, sinStock] = await Promise.all([
      q<Solicitud[]>(supabase.from('solicitudes').select('*').in('estado', ['autorizada', 'surtida', 'entregada']).order('id')),
      cargarClientes(),
      q<(Pick<Producto, 'codigo' | 'nombre' | 'stock' | 'stock_minimo'> & { apartado?: number; disponible?: number })[]>(supabase.from('v_alertas_stock').select('*').order('codigo')),
      supabase.rpc('pedidos_sin_stock').then(({ data }) => (Array.isArray(data) ? data : []) as FaltaStock[]),
    ]);
    return { sols, clientes, alertas, sinStock };
  });
  if (!datos) return <div className="cargando">Cargando…</div>;
  const nombre = (id: number) => datos.clientes.find((c) => c.id === id)?.nombre ?? '—';
  const grupos: Record<Pestana, Solicitud[]> = {
    surtir: datos.sols.filter((s) => s.estado === 'autorizada'),
    transito: datos.sols.filter((s) => s.estado === 'surtida'),
    consumo: datos.sols.filter((s) => s.estado === 'entregada' && s.flujo === 'cirugia_programada'),
    stock: [],
  };
  const titulos: Record<Pestana, string> = { surtir: 'Por surtir', transito: 'Surtidas (en tránsito)', consumo: 'Cirugías: registrar consumo', stock: 'Alertas de stock' };
  return (
    <div>
      <h1>Almacén</h1>
      <div className="pestanas">
        {(Object.keys(titulos) as Pestana[]).map((k) => (
          <button key={k} className={p === k ? 'activo' : ''} onClick={() => setP(k)}>{titulos[k]} ({k === 'stock' ? datos.alertas.length + new Set(datos.sinStock.map((f) => f.solicitud_id)).size : grupos[k].length})</button>
        ))}
      </div>
      {p !== 'stock' ? (
        <div className="tarjeta tabla-caja">
          <table className="tabla">
            <thead><tr><th>Folio</th><th>Cliente</th><th>Flujo</th><th>{p === 'surtir' ? 'Autorizada' : 'Fecha'}</th><th>Estado</th><th className="num">Total</th></tr></thead>
            <tbody>
              {grupos[p].length === 0 && <tr><td colSpan={6} className="muted">Nada pendiente.</td></tr>}
              {grupos[p].map((s) => (
                <tr key={s.id} className="clic" onClick={() => setVer(s.id)}>
                  <td><b>{s.folio}</b></td><td>{nombre(s.cliente_id)}</td>
                  <td>{FLUJO_TXT[s.flujo]}{s.fecha_procedimiento && <span className="muted"> · {fecha(s.fecha_procedimiento)}</span>}</td>
                  <td>{fecha(s.autorizada_en ?? s.fecha)}</td><td><span className={`etiqueta ${s.estado}`}>{ESTADO_SOL[s.estado]}</span></td><td className="num">{pesos(s.total)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (<>
        <div className="tarjeta tabla-caja">
          <table className="tabla">
            <thead><tr><th>Código</th><th>Producto</th><th className="num">Existencia</th><th className="num">Apartado</th><th className="num">Disponible</th><th className="num">Mínimo</th></tr></thead>
            <tbody>
              {datos.alertas.length === 0 && <tr><td colSpan={6} className="muted">Sin alertas.</td></tr>}
              {datos.alertas.map((a) => <tr key={a.codigo}><td><b>{a.codigo}</b></td><td>{a.nombre}</td><td className="num">{a.stock}</td><td className="num">{a.apartado ?? 0}</td><td className="num"><span className="etiqueta vencida">{a.disponible ?? a.stock}</span></td><td className="num">{a.stock_minimo}</td></tr>)}
            </tbody>
          </table>
        </div>
        <p className="muted">Alerta cuando lo disponible (existencia − apartado) llega al mínimo. El mínimo se cambia en Catálogo o con la columna MÍNIMO al importar existencias.</p>
        {datos.sinStock.length > 0 && (
          <section data-testid="almacen-sin-stock">
            <h2>Pedidos que no alcanzan</h2>
            <PedidosSinStock filas={datos.sinStock} cliente={nombre} onVer={setVer} />
          </section>
        )}
      </>)}
      <p className="muted">Lote, caducidad, FEFO y reserva de producto: desarrollo pendiente.</p>
      {ver && <DetalleSolicitud id={ver} onCerrar={(c) => { setVer(null); if (c) recargar(); }} />}
    </div>
  );
}
