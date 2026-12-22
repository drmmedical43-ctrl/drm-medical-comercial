import { useState } from 'react';
import { CartesianGrid, Legend, Line, LineChart, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { supabase, mensajeError } from '../lib/supabase';
import { useAuth } from '../lib/auth';
import { tieneRol } from '../lib/permisos';
import { useCarga } from '../lib/datos';
import { pct, pesos } from '../lib/format';
import { pesosCortos } from '../lib/rendimiento';

export interface AvanceVendedor {
  vendedor_id: string; nombre: string; semana_inicio: string; semana_fin: string; meta_semanal: number | null; vendido_semana: number;
  mes_inicio: string; mes_fin: string; meta_mensual: number | null; vendido_mes: number; mes_pasado_al_dia: number; mes_pasado_total: number;
  crecimiento_pct: number | null; serie: { dia: number; actual: number | null; mes_pasado: number | null }[];
}

const AZUL = '#0060a0';      // este mes (serie principal)
const GRIS = '#8a99a8';      // mes pasado (contexto, punteado)
const TINTA = '#0b1f36';

/** Avance contra la meta: % y barra. Sin meta: lo dice en texto. */
export function porcentaje(vendido: number, meta: number | null): number | null {
  return meta && meta > 0 ? Math.round((Number(vendido) / Number(meta)) * 1000) / 10 : null;
}

function Barra({ titulo, vendido, meta, rango }: { titulo: string; vendido: number; meta: number | null; rango: string }) {
  const p = porcentaje(vendido, meta);
  return (
    <div className="kpi">
      <div className="k-t">{titulo} <span className="muted">· {rango}</span></div>
      <div className="k-v">{p == null ? pesos(vendido) : pct(p, 1)}</div>
      {meta ? (
        <>
          <div className="meta-barra" role="progressbar" aria-label={titulo} aria-valuenow={p ?? 0} aria-valuemin={0} aria-valuemax={100}>
            <div style={{ width: `${Math.min(100, p ?? 0)}%` }} />
          </div>
          <div className="k-s">{pesos(vendido)} de {pesos(meta)}{p != null && p >= 100 ? ' · ✓ meta cumplida' : ` · faltan ${pesos(Math.max(0, Number(meta) - Number(vendido)))}`}</div>
        </>
      ) : <div className="k-s">Sin meta asignada</div>}
    </div>
  );
}

export function Crecimiento({ v }: { v: AvanceVendedor }) {
  const c = v.crecimiento_pct;
  return (
    <div className="kpi">
      <div className="k-t">Crecimiento contra el mes pasado</div>
      <div className="k-v">{c == null ? '—' : `${c >= 0 ? '▲ +' : '▼ '}${pct(c, 1)}`}</div>
      <div className="k-s">{pesos(v.vendido_mes)} este mes contra {pesos(v.mes_pasado_al_dia)} el mes pasado a la misma fecha{c == null ? ' (sin ventas el mes pasado)' : ''}</div>
    </div>
  );
}

/** Avance de un vendedor: semana, mes, crecimiento y gráfica del acumulado contra la meta y el mes pasado. */
export function AvanceMetas({ v }: { v: AvanceVendedor }) {
  const meta = v.meta_mensual ? Number(v.meta_mensual) : null;
  return (
    <>
      <div className="rejilla">
        <Barra titulo="Meta semanal" vendido={v.vendido_semana} meta={v.meta_semanal} rango={`${v.semana_inicio.slice(8)}–${v.semana_fin.slice(8)}`} />
        <Barra titulo="Meta mensual" vendido={v.vendido_mes} meta={v.meta_mensual} rango="este mes" />
        <Crecimiento v={v} />
      </div>
      <div style={{ width: '100%', height: 240, marginTop: 10 }} role="img" aria-label="Gráfica de ventas acumuladas del mes contra la meta y el mes pasado">
        <ResponsiveContainer>
          <LineChart data={v.serie} margin={{ top: 14, right: 12, left: 4, bottom: 0 }}>
            <CartesianGrid vertical={false} stroke="#e3ebf3" />
            <XAxis dataKey="dia" tick={{ fill: '#5b6b7c', fontSize: 12 }} tickLine={false} axisLine={{ stroke: '#c9d6e3' }} interval="preserveStartEnd" minTickGap={10} />
            <YAxis tickFormatter={pesosCortos} tick={{ fill: '#5b6b7c', fontSize: 12 }} tickLine={false} axisLine={false} width={76}
              domain={[0, (max: number) => Math.max(max, meta ?? 0) * 1.08]} />
            <Tooltip formatter={(x: number, n: string) => [pesos(x), n]} labelFormatter={(d) => `Día ${d}`} labelStyle={{ color: TINTA, fontWeight: 700 }} />
            <Legend verticalAlign="top" height={26} iconType="plainline" wrapperStyle={{ fontSize: 12, color: TINTA }} />
            {meta && <ReferenceLine y={meta} stroke={TINTA} strokeDasharray="6 4" label={{ value: `Meta ${pesosCortos(meta)}`, position: 'insideTopLeft', fill: TINTA, fontSize: 12 }} />}
            <Line isAnimationActive={false} name="Mes pasado" dataKey="mes_pasado" stroke={GRIS} strokeWidth={2} strokeDasharray="4 3" dot={false} connectNulls={false} />
            <Line isAnimationActive={false} name="Este mes" dataKey="actual" stroke={AZUL} strokeWidth={2} dot={false} activeDot={{ r: 5 }} connectNulls={false} />
          </LineChart>
        </ResponsiveContainer>
      </div>
    </>
  );
}

/** Dirección: avance de todos; solo gerente_comercial captura las metas (regla 2026-12-09). */
export function MetasEquipo({ vendedor }: { vendedor: string }) {
  const { perfil } = useAuth();
  const gerente = tieneRol(perfil, 'gerente_comercial');
  const { datos, recargar } = useCarga(async () => {
    const { data, error } = await supabase.rpc('avance_metas', { p_vendedor: vendedor || null, p_fecha: null });
    if (error) throw new Error(mensajeError(error));
    return (data as { vendedores: AvanceVendedor[] }).vendedores;
  }, [vendedor]);
  const [edit, setEdit] = useState<Record<string, { semanal?: string; mensual?: string }>>({});
  const [msg, setMsg] = useState(''); const [error, setError] = useState('');
  if (!datos) return null;

  async function guardar(v: AvanceVendedor) {
    setMsg(''); setError('');
    const e = edit[v.vendedor_id] ?? {};
    for (const [tipo, inicio] of [['semanal', v.semana_inicio], ['mensual', v.mes_inicio]] as const) {
      const val = e[tipo];
      if (val === undefined || val === '') continue;
      const { error: er } = await supabase.rpc('guardar_meta', { p_vendedor: v.vendedor_id, p_tipo: tipo, p_inicio: inicio, p_monto: Number(val) });
      if (er) { setError(mensajeError(er)); return; }
    }
    setMsg(`Metas de ${v.nombre} guardadas.`); setEdit({ ...edit, [v.vendedor_id]: {} }); recargar();
  }

  return (
    <div className="tarjeta" style={{ marginTop: 14 }}>
      <h3 style={{ marginTop: 0 }}>Metas de ventas</h3>
      {vendedor && datos[0] ? <AvanceMetas v={datos[0]} /> : null}
      <div className="tabla-caja" style={{ marginTop: 8 }}>
        <table className="tabla">
          <thead><tr><th>Vendedor</th><th className="num">Meta semanal</th><th className="num">Avance semana</th><th className="num">Meta mensual</th><th className="num">Avance mes</th><th className="num">vs mes pasado</th>{gerente && <th />}</tr></thead>
          <tbody>
            {datos.map((v) => {
              const ps = porcentaje(v.vendido_semana, v.meta_semanal); const pm = porcentaje(v.vendido_mes, v.meta_mensual);
              const e = edit[v.vendedor_id] ?? {};
              return (
                <tr key={v.vendedor_id}>
                  <td>{v.nombre}</td>
                  <td className="num">{gerente ? <input className="caja" style={{ width: 110 }} type="number" min={0} aria-label={`Meta semanal ${v.nombre}`} placeholder={v.meta_semanal ? String(v.meta_semanal) : 'Sin meta'}
                    value={e.semanal ?? ''} onChange={(x) => setEdit({ ...edit, [v.vendedor_id]: { ...e, semanal: x.target.value } })} /> : (v.meta_semanal ? pesos(v.meta_semanal) : '—')}</td>
                  <td className="num">{pesos(v.vendido_semana)}{ps != null && <div className="muted">{pct(ps, 1)}</div>}</td>
                  <td className="num">{gerente ? <input className="caja" style={{ width: 120 }} type="number" min={0} aria-label={`Meta mensual ${v.nombre}`} placeholder={v.meta_mensual ? String(v.meta_mensual) : 'Sin meta'}
                    value={e.mensual ?? ''} onChange={(x) => setEdit({ ...edit, [v.vendedor_id]: { ...e, mensual: x.target.value } })} /> : (v.meta_mensual ? pesos(v.meta_mensual) : '—')}</td>
                  <td className="num">{pesos(v.vendido_mes)}{pm != null && <div className="muted">{pct(pm, 1)}</div>}</td>
                  <td className="num">{v.crecimiento_pct == null ? '—' : `${v.crecimiento_pct >= 0 ? '▲ +' : '▼ '}${pct(v.crecimiento_pct, 1)}`}</td>
                  {gerente && <td><button className="btn chico" disabled={!e.semanal && !e.mensual} onClick={() => guardar(v)}>Guardar</button></td>}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <p className="muted">{gerente ? 'Las metas se ponen para esta semana (lunes a domingo) y este mes. ' : 'Las metas las pone el gerente comercial. '}Avance = ventas con IVA (facturas, A8 y remisiones no canceladas).</p>
      {msg && <div className="exito">{msg}</div>}
      {error && <div className="errores">{error}</div>}
    </div>
  );
}

/** Vendedor: sus metas. */
export function MisMetas() {
  const { datos } = useCarga(async () => {
    const { data, error } = await supabase.rpc('avance_metas', { p_vendedor: null, p_fecha: null });
    if (error) throw new Error(mensajeError(error));
    return (data as { vendedores: AvanceVendedor[] }).vendedores[0] ?? null;
  });
  if (!datos) return null;
  return (
    <div className="tarjeta" style={{ marginTop: 14 }}>
      <h3 style={{ marginTop: 0 }}>Mis metas</h3>
      <AvanceMetas v={datos} />
    </div>
  );
}
