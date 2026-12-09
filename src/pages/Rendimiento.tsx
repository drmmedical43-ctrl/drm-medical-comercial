import { useState } from 'react';
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { supabase, mensajeError } from '../lib/supabase';
import { useAuth } from '../lib/auth';
import { q, useCarga } from '../lib/datos';
import { fecha, pesos } from '../lib/format';
import { esDireccion } from '../lib/permisos';
import { hoyMx, periodo, type TipoPeriodo } from '../lib/periodos';
import { MetasEquipo, MisMetas } from '../components/Metas';
import { etiquetaSerie, pesosCortos, type DatosRendimiento } from '../lib/rendimiento';

const PERIODOS: { clave: TipoPeriodo; texto: string }[] = [
  { clave: 'dia', texto: 'Día' }, { clave: 'semana', texto: 'Semana' }, { clave: 'mes', texto: 'Mes' }, { clave: 'personalizado', texto: 'Personalizado' },
];
// Una sola serie por gráfica: azul de marca (validado: contraste ≥ 3:1 sobre blanco). Texto siempre en tinta, nunca en color de serie.
const AZUL = '#0060a0';
const TINTA = '#0b1f36';
const GRIS = '#5b6b7c';

/** Rendimiento: personal para el vendedor; general (o por vendedor) para director y gerente_comercial. */
export default function Rendimiento() {
  const { perfil } = useAuth();
  const dir = esDireccion(perfil?.rol);
  const [tipo, setTipo] = useState<TipoPeriodo>('mes');
  const [desde, setDesde] = useState(''); const [hasta, setHasta] = useState('');
  const [vendedor, setVendedor] = useState('');
  const [verTabla, setVerTabla] = useState(false);
  const { datos: vendedores } = useCarga(() => (dir ? q<{ id: string; nombre: string }[]>(supabase.rpc('vendedores_activos')) : Promise.resolve([])), [dir]);
  const { datos: r, error } = useCarga(async () => {
    const p = periodo(tipo, hoyMx(), desde, hasta);
    const { data, error: e } = await supabase.rpc('rendimiento', { p_desde: p.desde, p_hasta: p.hasta, p_vendedor: dir && vendedor ? vendedor : null });
    if (e) throw new Error(mensajeError(e));
    return data as DatosRendimiento;
  }, [tipo, desde, hasta, vendedor, dir]);

  const titulo = !dir ? 'Mi rendimiento' : vendedor ? `Rendimiento de ${vendedores?.find((v) => v.id === vendedor)?.nombre ?? 'vendedor'}` : 'Rendimiento general';
  const serie = (r?.serie ?? []).map((p) => ({ ...p, etiqueta: etiquetaSerie(p.fecha, r!.agrupado) }));

  return (
    <div>
      <h1>{titulo}</h1>
      <div className="tarjeta fila">
        <div className="segmentos">{PERIODOS.map((p) => <button key={p.clave} className={tipo === p.clave ? 'activo' : ''} onClick={() => setTipo(p.clave)}>{p.texto}</button>)}</div>
        {tipo === 'personalizado' && <>
          <input className="caja" type="date" aria-label="Desde" style={{ maxWidth: 170 }} value={desde} onChange={(e) => setDesde(e.target.value)} />
          <input className="caja" type="date" aria-label="Hasta" style={{ maxWidth: 170 }} value={hasta} onChange={(e) => setHasta(e.target.value)} />
        </>}
        {dir && (
          <select className="caja" style={{ maxWidth: 230 }} aria-label="Vendedor" value={vendedor} onChange={(e) => setVendedor(e.target.value)}>
            <option value="">Todos los vendedores</option>
            {(vendedores ?? []).map((v) => <option key={v.id} value={v.id}>{v.nombre}</option>)}
          </select>
        )}
        {r && <span className="muted">{fecha(r.desde)} – {fecha(r.hasta)}</span>}
      </div>
      {error && (tipo !== 'personalizado' || (desde && hasta)) && <div className="errores">{error}</div>}
      {tipo === 'personalizado' && (!desde || !hasta) && <div className="tarjeta muted">Elige la fecha inicial y la final.</div>}

      {dir ? <MetasEquipo vendedor={vendedor} /> : <MisMetas />}

      {r && (
        <>
          <h3>Indicadores del periodo</h3>
          <div className="rejilla">
            <div className="kpi"><div className="k-t">Ventas (con IVA)</div><div className="k-v">{pesos(r.ventas)}</div><div className="k-s">{pesos(r.ventas_sin_iva)} sin IVA</div></div>
            <div className="kpi"><div className="k-t">Documentos</div><div className="k-v">{r.documentos}</div><div className="k-s">{r.facturas} factura(s) · {r.facturas_a8} A8 · {r.remisiones} remisión(es)</div></div>
            <div className="kpi"><div className="k-t">Ticket promedio</div><div className="k-v">{pesos(r.ticket_promedio)}</div></div>
            <div className="kpi"><div className="k-t">Cotizaciones</div><div className="k-v">{r.cotizaciones}</div><div className="k-s">{r.cotizaciones_confirmadas} confirmada(s) · conversión {r.conversion_pct}%</div></div>
            <div className="kpi"><div className="k-t">Solicitudes</div><div className="k-v">{r.solicitudes}</div><div className="k-s">{r.cirugias} cirugía(s) · {r.con_credito} a crédito</div></div>
            <div className="kpi"><div className="k-t">Clientes nuevos</div><div className="k-v">{r.clientes_nuevos}</div></div>
            <div className="kpi"><div className="k-t">Cobrado</div><div className="k-v">{pesos(r.cobrado)}</div></div>
            <div className="kpi"><div className="k-t">Clientes que liquidaron</div><div className="k-v">{r.clientes_que_liquidaron}</div><div className="k-s">cuenta solo al liquidar</div></div>
            <div className="kpi"><div className="k-t">Cartera abierta hoy</div><div className="k-v">{pesos(r.cartera_abierta)}</div><div className="k-s">{pesos(r.cartera_vencida)} vencida</div></div>
          </div>

          <div className="tarjeta" style={{ marginTop: 14 }}>
            <div className="fila entre">
              <h3 style={{ margin: 0 }}>Ventas por {r.agrupado === 'mes' ? 'mes' : 'día'}</h3>
              <button className="btn texto chico" onClick={() => setVerTabla(!verTabla)}>{verTabla ? 'Ver gráfica' : 'Ver tabla'}</button>
            </div>
            {verTabla ? (
              <div className="tabla-caja"><table className="tabla">
                <thead><tr><th>{r.agrupado === 'mes' ? 'Mes' : 'Día'}</th><th className="num">Documentos</th><th className="num">Ventas</th></tr></thead>
                <tbody>{serie.map((p) => <tr key={p.fecha}><td>{p.etiqueta}</td><td className="num">{p.documentos}</td><td className="num">{pesos(p.ventas)}</td></tr>)}</tbody>
              </table></div>
            ) : (
              <div style={{ width: '100%', height: 260 }} aria-label="Gráfica de ventas" role="img">
                <ResponsiveContainer>
                  <BarChart data={serie} margin={{ top: 10, right: 8, left: 4, bottom: 0 }} barCategoryGap={2}>
                    <CartesianGrid vertical={false} stroke="#e3ebf3" />
                    <XAxis dataKey="etiqueta" tick={{ fill: GRIS, fontSize: 12 }} tickLine={false} axisLine={{ stroke: '#c9d6e3' }} interval="preserveStartEnd" minTickGap={12} />
                    <YAxis tickFormatter={pesosCortos} tick={{ fill: GRIS, fontSize: 12 }} tickLine={false} axisLine={false} width={76} />
                    <Tooltip cursor={{ fill: 'rgba(0,96,160,.08)' }} formatter={(v: number) => [pesos(v), 'Ventas']} labelStyle={{ color: TINTA, fontWeight: 700 }} />
                    <Bar isAnimationActive={false} dataKey="ventas" fill={AZUL} radius={[4, 4, 0, 0]} maxBarSize={36} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            )}
          </div>

          <div className="rejilla-2" style={{ marginTop: 14 }}>
            {r.por_vendedor && (
              <div className="tarjeta">
                <h3 style={{ marginTop: 0 }}>Ventas por vendedor</h3>
                <div style={{ width: '100%', height: Math.max(120, r.por_vendedor.length * 44) }} aria-label="Gráfica de ventas por vendedor" role="img">
                  <ResponsiveContainer>
                    <BarChart data={r.por_vendedor} layout="vertical" margin={{ top: 0, right: 16, left: 4, bottom: 0 }} barCategoryGap={8}>
                      <XAxis type="number" tickFormatter={pesosCortos} tick={{ fill: GRIS, fontSize: 12 }} tickLine={false} axisLine={false} />
                      <YAxis type="category" dataKey="nombre" tick={{ fill: TINTA, fontSize: 12 }} tickLine={false} axisLine={false} width={110} />
                      <Tooltip cursor={{ fill: 'rgba(0,96,160,.08)' }} formatter={(v: number) => [pesos(v), 'Ventas']} />
                      <Bar isAnimationActive={false} dataKey="ventas" fill={AZUL} radius={[0, 4, 4, 0]} maxBarSize={24} />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
                <table className="tabla" style={{ marginTop: 8 }}>
                  <thead><tr><th>Vendedor</th><th className="num">Documentos</th><th className="num">Cotizaciones</th><th className="num">Ventas</th></tr></thead>
                  <tbody>{r.por_vendedor.map((v) => <tr key={v.vendedor_id}><td>{v.nombre}</td><td className="num">{v.documentos}</td><td className="num">{v.cotizaciones} ({v.confirmadas} conf.)</td><td className="num"><b>{pesos(v.ventas)}</b></td></tr>)}</tbody>
                </table>
              </div>
            )}
            <div className="tarjeta">
              <h3 style={{ marginTop: 0 }}>Productos más vendidos</h3>
              <table className="tabla">
                <thead><tr><th>Código</th><th>Producto</th><th className="num">Piezas</th><th className="num">Importe sin IVA</th></tr></thead>
                <tbody>
                  {r.top_productos.length === 0 && <tr><td colSpan={4} className="muted">Sin ventas en el periodo.</td></tr>}
                  {r.top_productos.map((p) => <tr key={p.codigo}><td><b>{p.codigo}</b></td><td>{p.nombre}</td><td className="num">{p.cantidad}</td><td className="num">{pesos(p.importe)}</td></tr>)}
                </tbody>
              </table>
            </div>
          </div>
          <p className="muted">Ventas = facturas (incluidas A8) y remisiones no canceladas, por su fecha. Conversión = confirmadas ÷ (confirmadas + canceladas); las que siguen en espera no cuentan. </p>
        </>
      )}
    </div>
  );
}
