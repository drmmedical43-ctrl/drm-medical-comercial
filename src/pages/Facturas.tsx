import { useState } from 'react';
import { supabase } from '../lib/supabase';
import { cargarClientes, q, useCarga } from '../lib/datos';
import { fecha, pesos } from '../lib/format';
import type { DocumentoVenta } from '../lib/types';
import DetalleSolicitud from '../components/DetalleSolicitud';

/** Facturas (incluidas A8) y remisiones con su folio interno y los datos CONTPAQi. */
export default function Facturas() {
  const { datos, recargar } = useCarga(async () => {
    const [docs, clientes] = await Promise.all([
      q<DocumentoVenta[]>(supabase.from('documentos_venta').select('*').order('id', { ascending: false }).limit(1000)), cargarClientes()]);
    return { docs, clientes };
  });
  const [filtro, setFiltro] = useState('');
  const [busca, setBusca] = useState('');
  const [ver, setVer] = useState<number | null>(null);
  if (!datos) return <div className="cargando">Cargando…</div>;
  const nombre = (id: number) => datos.clientes.find((c) => c.id === id)?.nombre ?? '—';
  const filas = datos.docs.filter((d) => (!filtro || (filtro === 'a8' ? d.es_a8 : filtro === 'sin_contpaqi' ? !d.contpaqi_uuid && !d.cancelado : d.tipo === filtro)) &&
    (!busca || d.folio.toLowerCase().includes(busca.toLowerCase()) || nombre(d.cliente_id).toLowerCase().includes(busca.toLowerCase()) || (d.contpaqi_folio ?? '').toLowerCase().includes(busca.toLowerCase())));
  return (
    <div>
      <h1>Facturas y remisiones</h1>
      <div className="tarjeta fila">
        <input className="caja" style={{ flex: 2, minWidth: 200 }} placeholder="Buscar folio, folio CONTPAQi o cliente…" value={busca} onChange={(e) => setBusca(e.target.value)} />
        <select className="caja" style={{ flex: 1, minWidth: 150 }} value={filtro} onChange={(e) => setFiltro(e.target.value)}>
          <option value="">Todas</option><option value="factura">Facturas</option><option value="a8">Facturas A8 (cirugía)</option><option value="remision">Remisiones</option><option value="sin_contpaqi">Sin UUID CONTPAQi</option>
        </select>
      </div>
      <div className="tarjeta tabla-caja">
        <table className="tabla">
          <thead><tr><th>Folio</th><th>Fecha</th><th>Cliente</th><th>Tipo</th><th>CONTPAQi</th><th className="num">Subtotal</th><th className="num">IVA</th><th className="num">Total</th></tr></thead>
          <tbody>
            {filas.length === 0 && <tr><td colSpan={8} className="muted">Sin documentos.</td></tr>}
            {filas.map((d) => (
              <tr key={d.id} className="clic" onClick={() => setVer(d.solicitud_id)} style={d.cancelado ? { opacity: .5 } : undefined}>
                <td><b>{d.folio}</b></td><td>{fecha(d.fecha)}</td><td>{nombre(d.cliente_id)}</td>
                <td><span className={`etiqueta ${d.tipo}`}>{d.es_a8 ? 'Factura A8' : d.tipo === 'factura' ? 'Factura' : 'Remisión'}</span>{d.cancelado && <span className="etiqueta cancelada"> cancelada</span>}</td>
                <td className="muted">{d.contpaqi_folio ?? '—'}{d.contpaqi_uuid ? ' · UUID ✓' : ''}</td>
                <td className="num">{pesos(d.subtotal)}</td><td className="num">{d.tipo === 'factura' ? pesos(d.iva) : '—'}</td><td className="num"><b>{pesos(d.total)}</b></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {ver && <DetalleSolicitud id={ver} onCerrar={(c) => { setVer(null); if (c) recargar(); }} />}
    </div>
  );
}
