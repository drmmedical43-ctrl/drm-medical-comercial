import { useState } from 'react';
import { supabase, mensajeError } from '../lib/supabase';
import { useAuth } from '../lib/auth';
import { q, useCarga } from '../lib/datos';
import { ESTADO_CRED, FLUJO_TXT, RECOMENDACION, DOC_TXT, fecha, fechaHora, pesos } from '../lib/format';
import { decideCredito } from '../lib/permisos';
import { nivelCredito } from '../lib/credito';
import { hoyMx, periodo, type TipoPeriodo } from '../lib/periodos';
import { ESTADO_CUENTA, SECCIONES, alertaPrincipal, exportarDeudores, type CuentaCobranza, type PagoCobranza, type Restructura } from '../lib/cobranza';
import type { Cliente, Credito, EstadoPapeleria, HistorialCredito, KpiCobranza, Perfil, Solicitud } from '../lib/types';
import Modal from '../components/Modal';
import DetalleSolicitud from '../components/DetalleSolicitud';
import { enlaceCorreo, enlaceWhatsApp } from '../lib/compartir';
import ImportarExcel from '../components/ImportarExcel';
import { COLUMNAS_CARTERA } from '../lib/importarTablas';

type Pestana = 'cuentas' | 'creditos' | 'favor' | 'kpi';

/** Cobranza: cuentas seccionadas 30/60/90/otros, «Créditos nuevos» y KPI. El saldo nunca se captura: lo calcula la vista. */
export default function Cobranza() {
  const [pestana, setPestana] = useState<Pestana>('cuentas');
  const { datos: enRevision, recargar } = useCarga(async () => {
    const { count } = await supabase.from('creditos').select('id', { count: 'exact', head: true }).eq('estado', 'en_revision');
    return count ?? 0;
  });
  return (
    <div>
      <h1>Cobranza</h1>
      <div className="pestanas">
        <button className={pestana === 'cuentas' ? 'activo' : ''} onClick={() => setPestana('cuentas')}>Cuentas</button>
        <button className={pestana === 'creditos' ? 'activo' : ''} onClick={() => setPestana('creditos')}>
          Créditos nuevos {enRevision ? <span className="etiqueta por_vencer">{enRevision}</span> : null}
        </button>
        <button className={pestana === 'favor' ? 'activo' : ''} onClick={() => setPestana('favor')}>Saldos a favor</button>
        <button className={pestana === 'kpi' ? 'activo' : ''} onClick={() => setPestana('kpi')}>KPI</button>
      </div>
      {pestana === 'cuentas' && <Cuentas />}
      {pestana === 'creditos' && <CreditosNuevos onCambio={recargar} />}
      {pestana === 'favor' && <SaldosFavor />}
      {pestana === 'kpi' && <Kpis />}
    </div>
  );
}

// ---------------------------------------------------------------- Cuentas
function Cuentas() {
  const { perfil } = useAuth();
  const { datos, recargar } = useCarga(() => q<CuentaCobranza[]>(supabase.from('v_cobranza_cuentas').select('*').order('fecha_vencimiento', { ascending: true, nullsFirst: false })));
  const [seccion, setSeccion] = useState<string>('30');
  const [filtro, setFiltro] = useState('saldo');
  const [busca, setBusca] = useState('');
  const [ver, setVer] = useState<CuentaCobranza | null>(null);
  const [msg, setMsg] = useState('');
  if (!datos) return <div className="cargando">Cargando…</div>;

  const conSaldo = datos.filter((c) => !c.provisional && Number(c.saldo) > 0);
  const extremas = datos.filter((c) => c.alerta_extrema).length;
  const vencidas = datos.filter((c) => c.alerta_vencida).length;
  const porVencer = datos.filter((c) => c.alerta_por_vencer).length;
  const filas = datos.filter((c) => (seccion === 'todas' || c.seccion === seccion) &&
    (filtro === 'todas' || (filtro === 'saldo' && !c.provisional && Number(c.saldo) > 0) || (filtro === 'alertas' && (c.alerta_extrema || c.alerta_vencida || c.alerta_por_vencer)) ||
      (filtro === 'liquidadas' && c.estado === 'liquidada') || (filtro === 'provisionales' && c.provisional)) &&
    (!busca || `${c.cliente} ${c.folio ?? ''} ${c.vendedor ?? ''}`.toLowerCase().includes(busca.toLowerCase())));

  async function excel() {
    const n = await exportarDeudores(datos!, hoyMx());
    setMsg(`Excel de deudores descargado: ${n} cuenta(s) con saldo.`);
  }

  return (
    <>
      {(perfil?.rol === 'cobranza' || perfil?.rol === 'director') && (
        <div className="fila" style={{ justifyContent: 'flex-end', marginBottom: 8 }}>
          <ImportarExcel boton="📥 Importar cartera (Excel)" titulo="Importar cartera de financiamiento" queEs="cartera" columnas={COLUMNAS_CARTERA}
            rpc="importar_cartera" plantilla="/plantillas/plantilla_cartera.xlsx" onListo={recargar}
            explicacion={<>Sube tu Excel de clientes con adeudo. Columnas obligatorias: <b>Cliente, Folio, Fecha</b> (desde cuándo corre el plazo) y <b>Total</b>. Opcionales: Pagado o Saldo, Plazo (30/60/90; vacío = según el monto), Celular (obligatorio si el cliente no existe), RFC, Correo, Vendedor. La app calcula vencimiento y estado. Subir el mismo archivo otra vez no duplica.</>}
            vista={[{ titulo: 'Cliente', valor: (f) => String(f.cliente ?? '') }, { titulo: 'Folio', valor: (f) => String(f.folio ?? '') },
              { titulo: 'Fecha', valor: (f) => (f.fecha ? fecha(String(f.fecha)) : '—') }, { titulo: 'Total', valor: (f) => (f.total != null ? pesos(Number(f.total)) : '—') },
              { titulo: 'Pagado / saldo', valor: (f) => (f.pagado != null ? `pagado ${pesos(Number(f.pagado))}` : f.saldo != null ? `saldo ${pesos(Number(f.saldo))}` : '—') },
              { titulo: 'Plazo', valor: (f) => String(f.plazo || 'según monto') }, { titulo: 'Vendedor', valor: (f) => String(f.vendedor ?? '') }]} />
        </div>
      )}
      {(extremas > 0 || vencidas > 0 || porVencer > 0) && (
        <div className="alerta-caja" style={{ marginBottom: 12 }}>
          {extremas > 0 && <b style={{ color: 'var(--error)' }}>⚠ {extremas} cuenta(s) EXTREMA (vencidas sin ningún pago). </b>}
          {vencidas > 0 && <span>{vencidas} vencida(s). </span>}{porVencer > 0 && <span>{porVencer} por vencer en 3 días o menos.</span>}
        </div>
      )}
      <div className="tarjeta fila">
        <div className="segmentos">
          {SECCIONES.map((s) => (
            <button key={s.clave} className={seccion === s.clave ? 'activo' : ''} onClick={() => setSeccion(s.clave)}>
              {s.texto} <span className="muted">({conSaldo.filter((c) => c.seccion === s.clave).length})</span>
            </button>
          ))}
          <button className={seccion === 'todas' ? 'activo' : ''} onClick={() => setSeccion('todas')}>Todas</button>
        </div>
        <select className="caja" style={{ maxWidth: 190 }} value={filtro} onChange={(e) => setFiltro(e.target.value)} aria-label="Filtro de cuentas">
          <option value="saldo">Con saldo</option><option value="alertas">Con alerta</option><option value="liquidadas">Liquidadas</option>
          <option value="provisionales">Provisionales (cirugía)</option><option value="todas">Todas</option>
        </select>
        <input className="caja" style={{ flex: 1, minWidth: 180 }} placeholder="Buscar cliente, folio o vendedor…" value={busca} onChange={(e) => setBusca(e.target.value)} />
        <button className="btn marino" onClick={excel}>⬇ Excel de deudores</button>
      </div>
      {msg && <div className="exito">{msg}</div>}
      <div className="tarjeta tabla-caja">
        <table className="tabla">
          <thead><tr><th>Folio</th><th>Cliente</th><th className="num">Total</th><th className="num">Anticipo</th><th className="num">Pagado</th><th className="num">Saldo</th><th>Vence</th><th>Estado</th></tr></thead>
          <tbody>
            {filas.length === 0 && <tr><td colSpan={8} className="muted">Sin cuentas en esta sección.</td></tr>}
            {filas.map((c) => {
              const a = alertaPrincipal(c);
              return (
                <tr key={c.id} className="clic" onClick={() => setVer(c)}>
                  <td><b>{c.folio ?? 'Por facturar'}</b><div className="muted">{c.plazo_dias} días</div></td>
                  <td>{c.cliente}<div className="muted">{c.vendedor ?? ''}</div></td>
                  <td className="num">{pesos(c.total)}</td><td className="num">{pesos(c.anticipo)}</td><td className="num">{pesos(c.pagado)}</td>
                  <td className="num"><b>{pesos(c.saldo)}</b></td>
                  <td>{c.fecha_vencimiento ? fecha(c.fecha_vencimiento) : <span className="muted">al entregar</span>}</td>
                  <td>{a ? <span className={`etiqueta ${a.clase}`}>{a.texto}</span> : <span className={`etiqueta ${c.estado}`}>{ESTADO_CUENTA[c.estado]}</span>}</td>
                </tr>
              );
            })}
          </tbody>
          {filas.length > 0 && <tfoot><tr><td colSpan={5}><b>Saldo de la lista</b></td><td className="num"><b>{pesos(filas.reduce((s, c) => s + Number(c.saldo), 0))}</b></td><td colSpan={2} /></tr></tfoot>}
        </table>
      </div>
      {ver && <DetalleCuenta cuenta={ver} onCerrar={(cambio) => { setVer(null); if (cambio) recargar(); }} />}
    </>
  );
}

function DetalleCuenta({ cuenta, onCerrar }: { cuenta: CuentaCobranza; onCerrar: (cambio: boolean) => void }) {
  const { perfil } = useAuth();
  const decide = decideCredito(perfil?.rol);
  const { datos, recargar } = useCarga(async () => {
    const [c, pagos, restr, cli] = await Promise.all([
      q<CuentaCobranza>(supabase.from('v_cobranza_cuentas').select('*').eq('id', cuenta.id).single()),
      q<PagoCobranza[]>(supabase.from('cobranza_pagos').select('*').eq('cuenta_id', cuenta.id).order('id')),
      q<Restructura[]>(supabase.from('cobranza_restructuras').select('*').eq('cuenta_id', cuenta.id).order('id')),
      q<Cliente | null>(supabase.from('clientes').select('*').eq('id', cuenta.cliente_id).maybeSingle()),
    ]);
    return { c, pagos, restr, cli };
  }, [cuenta.id]);
  const [tipo, setTipo] = useState<'abono' | 'liquidacion'>('abono');
  const [monto, setMonto] = useState('');
  const [plazo, setPlazo] = useState('');
  const [motivo, setMotivo] = useState('');
  const [error, setError] = useState(''); const [msg, setMsg] = useState('');
  const [cambio, setCambio] = useState(false);
  const [verSol, setVerSol] = useState(false);
  if (!datos) return <Modal titulo="Cuenta" onCerrar={() => onCerrar(cambio)}><div className="cargando">Cargando…</div></Modal>;
  const { c, pagos, restr, cli } = datos;
  const recordatorio = `Hola, ${c.cliente}. Le recordamos de DRM Medical que su cuenta ${c.folio ?? ''} tiene un saldo de ${pesos(c.saldo)}${c.fecha_vencimiento ? (c.alerta_vencida ? `, vencido desde el ${fecha(c.fecha_vencimiento)}` : ` con vencimiento el ${fecha(c.fecha_vencimiento)}`) : ''}. Quedamos atentos. Gracias.`;
  const a = alertaPrincipal(c);
  const abierta = !c.provisional && Number(c.saldo) > 0;

  async function rpc(nombre: string, args: Record<string, unknown>, ok: string) {
    setError(''); setMsg('');
    const { error: e } = await supabase.rpc(nombre, args);
    if (e) { setError(mensajeError(e)); return; }
    setMsg(ok); setCambio(true); setMonto(''); setMotivo(''); setPlazo(''); recargar();
  }

  return (
    <Modal titulo={`Cuenta ${c.folio ?? ''} · ${c.cliente}`} onCerrar={() => onCerrar(cambio)} ancho>
      <div className="fila" style={{ marginBottom: 10 }}>
        {a ? <span className={`etiqueta ${a.clase}`}>{a.texto}</span> : <span className={`etiqueta ${c.estado}`}>{ESTADO_CUENTA[c.estado]}</span>}
        <span className="etiqueta">{c.seccion === 'otros' ? 'Otros plazos' : `Sección ${c.seccion} días`}</span>
        {c.solicitud_id && <button className="btn texto chico" onClick={() => setVerSol(true)}>Ver solicitud</button>}
        {abierta && cli && <>
          <a className="btn verde chico" href={enlaceWhatsApp(cli.telefono, recordatorio)} target="_blank" rel="noopener">Recordar por WhatsApp</a>
          {cli.correo && <a className="btn marino chico" href={enlaceCorreo(cli.correo, `Saldo de su cuenta ${c.folio ?? ''} · DRM Medical`, recordatorio)}>Recordar por correo</a>}
        </>}
      </div>
      <div className="rejilla">
        <div className="kpi"><div className="k-t">Total</div><div className="k-v">{pesos(c.total)}</div></div>
        <div className="kpi"><div className="k-t">Anticipo</div><div className="k-v">{pesos(c.anticipo)}</div></div>
        <div className="kpi"><div className="k-t">Pagado</div><div className="k-v">{pesos(c.pagado)}</div></div>
        <div className="kpi"><div className="k-t">Saldo (calculado)</div><div className="k-v">{pesos(c.saldo)}</div><div className="k-s">total − anticipo − pagos</div></div>
      </div>
      <p className="muted">Plazo {c.plazo_dias} días · inicio {c.fecha_inicio ? fecha(c.fecha_inicio) : 'al entregar'} · vence {c.fecha_vencimiento ? fecha(c.fecha_vencimiento) : '—'}{c.liquidada_en && ` · liquidada ${fecha(c.liquidada_en)}`}</p>

      <h3>Pagos</h3>
      <div className="tabla-caja"><table className="tabla">
        <thead><tr><th>Fecha</th><th>Tipo</th><th className="num">Monto</th></tr></thead>
        <tbody>
          {Number(c.anticipo) > 0 && <tr><td className="muted">Con la solicitud</td><td>Anticipo</td><td className="num">{pesos(c.anticipo)}</td></tr>}
          {pagos.map((p) => <tr key={p.id}><td>{fecha(p.fecha)}</td><td>{p.tipo === 'abono' ? 'Abono' : 'Liquidación'}</td><td className="num">{pesos(p.monto)}</td></tr>)}
          {pagos.length === 0 && Number(c.anticipo) === 0 && <tr><td colSpan={3} className="muted">Sin pagos registrados.</td></tr>}
        </tbody>
      </table></div>

      {abierta && (
        <div className="tarjeta celeste" style={{ marginTop: 10 }}>
          <b>Registrar pago</b>
          <div className="fila" style={{ marginTop: 6 }}>
            <div className="segmentos">
              <button className={tipo === 'abono' ? 'activo' : ''} onClick={() => { setTipo('abono'); setMonto(''); }}>Abono</button>
              <button className={tipo === 'liquidacion' ? 'activo' : ''} onClick={() => { setTipo('liquidacion'); setMonto(String(c.saldo)); }}>Liquidación</button>
            </div>
            <input className="caja" style={{ maxWidth: 160 }} type="number" min={0} step="0.01" aria-label="Monto del pago" placeholder="Monto"
              value={monto} readOnly={tipo === 'liquidacion'} onChange={(e) => setMonto(e.target.value)} />
            <button className="btn" disabled={!(Number(monto) > 0)} onClick={() => rpc('registrar_pago', { p_cuenta_id: c.id, p_tipo: tipo, p_monto: Number(monto) }, tipo === 'abono' ? 'Abono registrado.' : 'Cuenta liquidada.')}>Registrar</button>
          </div>
          <div className="muted">{tipo === 'liquidacion' ? 'La liquidación es solo por el saldo exacto.' : 'Un abono no puede ser igual o mayor al saldo: para cerrar usa «Liquidación».'}</div>
        </div>
      )}

      <h3>Plazo y restructuras</h3>
      {restr.length === 0 ? <p className="muted">Sin restructuras.</p> : (
        <ul>{restr.map((r) => <li key={r.id}>{fechaHora(r.hecho_en)}: {r.plazo_anterior} → <b>{r.plazo_nuevo} días</b> · {r.motivo}</li>)}</ul>
      )}
      {abierta && decide && (
        <div className="fila">
          <select className="caja" style={{ maxWidth: 160 }} aria-label="Plazo nuevo" value={plazo} onChange={(e) => setPlazo(e.target.value)}>
            <option value="">Plazo nuevo…</option>
            {[30, 60, 90].filter((d) => d !== c.plazo_dias).map((d) => <option key={d} value={d}>{d} días</option>)}
            <option value="otro">Otro plazo…</option>
          </select>
          {plazo === 'otro' && <input className="caja" style={{ maxWidth: 110 }} type="number" min={1} placeholder="Días" aria-label="Días del plazo" onChange={(e) => setPlazo(e.target.value ? 'otro:' + e.target.value : 'otro')} />}
          <input className="caja" style={{ flex: 1, minWidth: 200 }} placeholder="Motivo (obligatorio)" value={motivo} onChange={(e) => setMotivo(e.target.value)} />
          <button className="btn sec" disabled={!plazo || plazo === 'otro' || !motivo.trim()}
            onClick={() => rpc('restructurar_plazo', { p_cuenta: c.id, p_plazo_nuevo: Number(plazo.replace('otro:', '')), p_motivo: motivo }, 'Plazo restructurado y registrado en bitácora.')}>Restructurar plazo</button>
        </div>
      )}
      {abierta && !decide && <p className="muted">«Restructurar plazo» es solo para Cobranza o Director.</p>}
      {msg && <div className="exito">{msg}</div>}
      {error && <div className="errores">{error}</div>}
      {verSol && c.solicitud_id && <DetalleSolicitud id={c.solicitud_id} onCerrar={(x) => { setVerSol(false); if (x) { setCambio(true); recargar(); } }} />}
    </Modal>
  );
}

// ---------------------------------------------------------------- Créditos nuevos
interface FilaCredito { cr: Credito; s: Solicitud; cliente: Cliente | undefined; vendedor: Perfil | undefined }

function CreditosNuevos({ onCambio }: { onCambio: () => void }) {
  const [verTodos, setVerTodos] = useState(false);
  const { datos, recargar } = useCarga(async () => {
    let x = supabase.from('creditos').select('*').order('id', { ascending: false });
    if (!verTodos) x = x.eq('estado', 'en_revision');
    const creditos = await q<Credito[]>(x.limit(200));
    const ids = creditos.map((c) => c.solicitud_id);
    const [sols, clientes, perfiles] = await Promise.all([
      ids.length ? q<Solicitud[]>(supabase.from('solicitudes').select('*').in('id', ids)) : Promise.resolve([] as Solicitud[]),
      q<Cliente[]>(supabase.from('clientes').select('*')), q<Perfil[]>(supabase.from('perfiles').select('*')),
    ]);
    return creditos.map((cr) => {
      const s = sols.find((y) => y.id === cr.solicitud_id)!;
      return { cr, s, cliente: clientes.find((c) => c.id === cr.cliente_id), vendedor: perfiles.find((p) => p.id === s?.vendedor_id) };
    }).filter((f) => f.s) as FilaCredito[];
  }, [verTodos]);
  const [abierto, setAbierto] = useState<number | null>(null);
  if (!datos) return <div className="cargando">Cargando…</div>;
  return (
    <>
      <div className="tarjeta fila entre">
        <span className="muted">Respuestas: aceptado · no aceptado · aceptado por monto menor. La nota llega al «Flujo de trabajo» del vendedor.</span>
        <label className="fila" style={{ gap: 6 }}><input type="checkbox" checked={verTodos} onChange={(e) => setVerTodos(e.target.checked)} /> Ver también los decididos</label>
      </div>
      {datos.length === 0 && <div className="tarjeta muted">No hay créditos {verTodos ? '' : 'en revisión'}.</div>}
      {datos.map((f) => (
        <TarjetaCredito key={f.cr.id} f={f} abierto={abierto === f.cr.id} onAbrir={() => setAbierto(abierto === f.cr.id ? null : f.cr.id)}
          onCambio={() => { recargar(); onCambio(); }} />
      ))}
    </>
  );
}

function TarjetaCredito({ f, abierto, onAbrir, onCambio }: { f: FilaCredito; abierto: boolean; onAbrir: () => void; onCambio: () => void }) {
  const { perfil } = useAuth();
  const decide = decideCredito(perfil?.rol);
  const { cr, s, cliente, vendedor } = f;
  const [extra, setExtra] = useState<{ hist: HistorialCredito; pap: EstadoPapeleria } | null>(null);
  const [motivoR3, setMotivoR3] = useState('');
  const [notas, setNotas] = useState('');
  const [monto, setMonto] = useState('');
  const [aviso, setAviso] = useState(false);
  const [error, setError] = useState(''); const [msg, setMsg] = useState('');
  const [verSol, setVerSol] = useState(false);

  async function abrir() {
    onAbrir();
    if (!extra && !abierto) {
      const [h, p] = await Promise.all([supabase.rpc('historial_credito_cliente', { p_cliente: cr.cliente_id }), supabase.rpc('papeleria_estado', { p_cliente: cr.cliente_id })]);
      if (h.error || p.error) { setError(mensajeError(h.error ?? p.error)); return; }
      setExtra({ hist: h.data as HistorialCredito, pap: (Array.isArray(p.data) ? p.data[0] : p.data) as EstadoPapeleria });
    }
  }
  async function rpc(nombre: string, args: Record<string, unknown>, ok: string) {
    setError(''); setMsg('');
    const { error: e } = await supabase.rpc(nombre, args);
    if (e) { setError(mensajeError(e)); return; }
    setMsg(ok); onCambio();
  }
  const r3Pendiente = cr.requiere_autorizacion_especial && !cr.autorizacion_especial_por;
  const rec = extra ? RECOMENDACION[extra.hist.recomendacion] : null;

  return (
    <div className="tarjeta" style={{ borderLeft: `4px solid ${r3Pendiente ? 'var(--error)' : 'var(--azul-3)'}` }}>
      <div className="fila entre clic" onClick={abrir}>
        <div>
          <b>{s.folio}</b> · {cliente?.nombre ?? '—'} <span className="muted">· {FLUJO_TXT[s.flujo]} · {vendedor?.nombre || vendedor?.usuario || ''}</span>
          <div className="muted">Total {pesos(s.total)} − anticipo {pesos(s.anticipo)} = financiado <b>{pesos(cr.monto_financiado)}</b> · nivel {cr.nivel}, {cr.plazo_dias} días · {fechaHora(cr.creado_en)}</div>
        </div>
        <div className="fila" style={{ gap: 6 }}>
          {cr.requiere_autorizacion_especial && <span className={`etiqueta ${r3Pendiente ? 'vencida' : 'ok'}`}>{r3Pendiente ? `Requiere autorización especial · abierto ${pesos(cr.saldo_abierto_al_solicitar)}` : 'Autorización especial dada'}</span>}
          <span className={`etiqueta ${cr.estado === 'en_revision' ? 'en_espera' : cr.estado === 'no_aceptado' ? 'cancelada' : 'ok'}`}>{ESTADO_CRED[cr.estado]}</span>
          <span aria-hidden>{abierto ? '▲' : '▼'}</span>
        </div>
      </div>
      {abierto && (
        <div style={{ marginTop: 10 }}>
          {extra && (
            <div className="rejilla-2">
              <div className="tarjeta celeste">
                <b>Historial (solo cuentas liquidadas)</b> {rec && <span className={`etiqueta ${rec.clase}`}>{rec.texto}</span>}
                <div className="muted">Liquidadas: {extra.hist.liquidadas} ({extra.hist.a_tiempo} a tiempo, {extra.hist.tarde} tarde){extra.hist.dias_promedio != null && ` · ${extra.hist.dias_promedio} días promedio`}</div>
                <div className="muted">Abierto hoy: {pesos(extra.hist.saldo_abierto)} en {extra.hist.abiertas} cuenta(s){extra.hist.vencidas > 0 && ` · ${pesos(extra.hist.saldo_vencido)} vencido`}</div>
                {Number(extra.hist.saldo_a_favor) > 0 && <div className="muted">Saldo a favor: {pesos(extra.hist.saldo_a_favor)}</div>}
              </div>
              <div className="tarjeta celeste">
                <b>Papelería {extra.pap.tipo_persona ?? ''}</b> <span className={`etiqueta ${extra.pap.completa ? 'ok' : 'vencida'}`}>{extra.pap.completa ? 'Completa' : 'Incompleta'}</span>
                {!extra.pap.completa && <div className="muted">Falta: {extra.pap.faltantes.map((x) => DOC_TXT[x] ?? x).join(', ')}</div>}
              </div>
            </div>
          )}
          {cr.autorizacion_especial_motivo && <p className="muted">Autorización especial {fechaHora(cr.autorizacion_especial_en)}: {cr.autorizacion_especial_motivo}</p>}
          {cr.estado !== 'en_revision' && (
            <p className="muted">Decidido {fechaHora(cr.decidido_en)}{cr.monto_aprobado != null && ` · aprobado ${pesos(cr.monto_aprobado)}`}{cr.notas_para_vendedor && ` · nota: ${cr.notas_para_vendedor}`}
              {cr.estado === 'aceptado_monto_menor' && (cr.ajuste_en ? ` · cubierto por ${cr.ajuste_forma?.replace(/_/g, ' ')}: financiado ${pesos(cr.financiado_final)}` : ' · el vendedor aún no cubre la diferencia')}</p>
          )}
          {cr.estado === 'en_revision' && !decide && <div className="aviso">Solo Cobranza o Director deciden créditos y dan la autorización especial.</div>}
          {cr.estado === 'en_revision' && decide && (
            <>
              {r3Pendiente && (
                <div className="fila" style={{ marginBottom: 8 }}>
                  <input className="caja" style={{ flex: 1, minWidth: 220 }} placeholder="Motivo de la autorización especial (obligatorio)" value={motivoR3} onChange={(e) => setMotivoR3(e.target.value)} />
                  <button className="btn peligro" disabled={!motivoR3.trim()} onClick={() => rpc('autorizar_especial', { p_credito: cr.id, p_motivo: motivoR3 }, 'Autorización especial registrada en bitácora.')}>Dar autorización especial</button>
                </div>
              )}
              <div className="fila">
                <input className="caja" style={{ flex: 1, minWidth: 220 }} placeholder="Nota para el vendedor (obligatoria si no se acepta o es monto menor)" value={notas} onChange={(e) => setNotas(e.target.value)} />
                <label className="fila" style={{ gap: 6 }}><input type="checkbox" checked={aviso} onChange={(e) => setAviso(e.target.checked)} /> Aviso importante</label>
              </div>
              <div className="fila" style={{ marginTop: 8 }}>
                <button className="btn" disabled={r3Pendiente} onClick={() => rpc('decidir_credito', { p_credito: cr.id, p_estado: 'aceptado', p_monto: null, p_notas: notas, p_aviso_importante: aviso }, 'Crédito aceptado.')}>Aceptar</button>
                <button className="btn peligro" onClick={() => rpc('decidir_credito', { p_credito: cr.id, p_estado: 'no_aceptado', p_monto: null, p_notas: notas, p_aviso_importante: true }, 'Crédito no aceptado; el vendedor verá la nota.')}>No aceptar</button>
                <input className="caja" style={{ maxWidth: 150 }} type="number" min={0} step="0.01" placeholder="Monto aprobado" aria-label="Monto aprobado" value={monto} onChange={(e) => setMonto(e.target.value)} />
                {Number(monto) > 0 && <span className="muted">nivel {nivelCredito(Number(monto))}</span>}
                <button className="btn sec" disabled={r3Pendiente || !(Number(monto) > 0)} onClick={() => rpc('decidir_credito', { p_credito: cr.id, p_estado: 'aceptado_monto_menor', p_monto: Number(monto), p_notas: notas, p_aviso_importante: true }, 'Aceptado por monto menor: el vendedor debe subir el anticipo o recortar.')}>Aceptar por monto menor</button>
              </div>
            </>
          )}
          <button className="btn texto chico" onClick={() => setVerSol(true)}>Ver solicitud</button>
          {msg && <div className="exito">{msg}</div>}
          {error && <div className="errores">{error}</div>}
          {verSol && <DetalleSolicitud id={s.id} onCerrar={() => setVerSol(false)} />}
        </div>
      )}
    </div>
  );
}

// ---------------------------------------------------------------- Saldos a favor
interface SaldoFavor { id: number; cliente_id: number; cliente: string; folio: string; monto: number; aplicado: number; devuelto: number; disponible: number; creado_en: string }

/** Regla 2026-12-09: el cliente decide (aplicar a otra cuenta suya o devolver) y Cobranza lo autoriza. */
function SaldosFavor() {
  const { perfil } = useAuth();
  const decide = decideCredito(perfil?.rol);
  const { datos, recargar } = useCarga(async () => {
    const [saldos, cuentas] = await Promise.all([
      q<SaldoFavor[]>(supabase.from('v_saldos_favor').select('*').order('id', { ascending: false })),
      q<CuentaCobranza[]>(supabase.from('v_cobranza_cuentas').select('*').gt('saldo', 0).eq('provisional', false)),
    ]);
    return { saldos, cuentas };
  });
  const [sel, setSel] = useState<number | null>(null);
  const [tipo, setTipo] = useState<'aplicacion' | 'devolucion'>('aplicacion');
  const [monto, setMonto] = useState(''); const [cuenta, setCuenta] = useState(''); const [decision, setDecision] = useState('');
  const [error, setError] = useState(''); const [msg, setMsg] = useState('');
  if (!datos) return <div className="cargando">Cargando…</div>;
  async function usar(f: SaldoFavor) {
    setError(''); setMsg('');
    const { error: e } = await supabase.rpc('usar_saldo_favor', { p_saldo_favor: f.id, p_tipo: tipo, p_monto: Number(monto), p_cuenta: tipo === 'aplicacion' ? Number(cuenta) : null, p_decision_cliente: decision });
    if (e) { setError(mensajeError(e)); return; }
    setMsg(tipo === 'aplicacion' ? 'Saldo a favor aplicado a la cuenta.' : 'Devolución registrada.'); setMonto(''); setDecision(''); setCuenta(''); setSel(null); recargar();
  }
  return (
    <>
      <div className="tarjeta muted">El sobrante del anticipo queda a favor del cliente. El cliente decide si se aplica a otra de sus cuentas o se le devuelve; Cobranza o Director lo autorizan.</div>
      {msg && <div className="exito">{msg}</div>}
      <div className="tarjeta tabla-caja">
        <table className="tabla">
          <thead><tr><th>Cliente</th><th>Origen</th><th className="num">Saldo a favor</th><th className="num">Aplicado</th><th className="num">Devuelto</th><th className="num">Disponible</th><th /></tr></thead>
          <tbody>
            {datos.saldos.length === 0 && <tr><td colSpan={7} className="muted">Sin saldos a favor.</td></tr>}
            {datos.saldos.map((f) => (
              <tr key={f.id}>
                <td>{f.cliente}</td><td>{f.folio}<div className="muted">{fecha(f.creado_en)}</div></td>
                <td className="num">{pesos(f.monto)}</td><td className="num">{pesos(f.aplicado)}</td><td className="num">{pesos(f.devuelto)}</td><td className="num"><b>{pesos(f.disponible)}</b></td>
                <td>{decide && Number(f.disponible) > 0 && <button className="btn sec chico" onClick={() => { setSel(sel === f.id ? null : f.id); setMonto(String(f.disponible)); }}>Usar</button>}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {sel && (() => {
        const f = datos.saldos.find((x) => x.id === sel)!;
        const suyas = datos.cuentas.filter((c) => c.cliente_id === f.cliente_id);
        return (
          <div className="tarjeta celeste">
            <b>Saldo a favor de {f.cliente}: {pesos(f.disponible)} disponible</b>
            <div className="fila" style={{ marginTop: 8 }}>
              <div className="segmentos">
                <button className={tipo === 'aplicacion' ? 'activo' : ''} onClick={() => setTipo('aplicacion')}>Aplicar a una cuenta</button>
                <button className={tipo === 'devolucion' ? 'activo' : ''} onClick={() => setTipo('devolucion')}>Devolver al cliente</button>
              </div>
              {tipo === 'aplicacion' && (
                <select className="caja" style={{ maxWidth: 260 }} aria-label="Cuenta a la que se aplica" value={cuenta} onChange={(e) => setCuenta(e.target.value)}>
                  <option value="">{suyas.length ? 'Cuenta del cliente…' : 'El cliente no tiene cuentas con saldo'}</option>
                  {suyas.map((c) => <option key={c.id} value={c.id}>{c.folio} · saldo {pesos(c.saldo)}</option>)}
                </select>
              )}
              <input className="caja" style={{ maxWidth: 150 }} type="number" min={0} step="0.01" aria-label="Monto a usar" value={monto} onChange={(e) => setMonto(e.target.value)} />
            </div>
            <div className="fila" style={{ marginTop: 8 }}>
              <input className="caja" style={{ flex: 1, minWidth: 220 }} placeholder="Qué decidió el cliente (obligatorio)" value={decision} onChange={(e) => setDecision(e.target.value)} />
              <button className="btn" disabled={!(Number(monto) > 0) || !decision.trim() || (tipo === 'aplicacion' && !cuenta)} onClick={() => usar(f)}>Autorizar</button>
            </div>
          </div>
        );
      })()}
      {error && <div className="errores">{error}</div>}
    </>
  );
}

// ---------------------------------------------------------------- KPI
const PERIODOS: { clave: TipoPeriodo; texto: string }[] = [
  { clave: 'dia', texto: 'Día' }, { clave: 'semana', texto: 'Semana' }, { clave: 'mes', texto: 'Mes' }, { clave: 'personalizado', texto: 'Personalizado' },
];

function Kpis() {
  const [tipo, setTipo] = useState<TipoPeriodo>('dia');
  const [desde, setDesde] = useState(''); const [hasta, setHasta] = useState('');
  const { datos, error } = useCarga(async () => {
    const p = periodo(tipo, hoyMx(), desde, hasta);
    const { data, error: e } = await supabase.rpc('kpi_cobranza', { p_desde: p.desde, p_hasta: p.hasta });
    if (e) throw new Error(mensajeError(e));
    return data as KpiCobranza;
  }, [tipo, desde, hasta]);
  const k = datos;
  return (
    <>
      <div className="tarjeta fila">
        <div className="segmentos">{PERIODOS.map((p) => <button key={p.clave} className={tipo === p.clave ? 'activo' : ''} onClick={() => setTipo(p.clave)}>{p.texto}</button>)}</div>
        {tipo === 'personalizado' && <>
          <input className="caja" type="date" aria-label="Desde" style={{ maxWidth: 170 }} value={desde} onChange={(e) => setDesde(e.target.value)} />
          <input className="caja" type="date" aria-label="Hasta" style={{ maxWidth: 170 }} value={hasta} onChange={(e) => setHasta(e.target.value)} />
        </>}
        {k && <span className="muted">{fecha(k.desde)} – {fecha(k.hasta)}</span>}
      </div>
      {error && tipo !== 'personalizado' && <div className="errores">{error}</div>}
      {error && tipo === 'personalizado' && (desde && hasta) && <div className="errores">{error}</div>}
      {k && (
        <>
          <h3>Del periodo</h3>
          <div className="rejilla">
            <div className="kpi"><div className="k-t">Cobrado (abonos y liquidaciones)</div><div className="k-v">{pesos(k.cobrado)}</div><div className="k-s">{k.num_pagos} pago(s)</div></div>
            <div className="kpi"><div className="k-t">Clientes que liquidaron</div><div className="k-v">{k.clientes_que_liquidaron}</div><div className="k-s">{k.cuentas_liquidadas} cuenta(s) liquidada(s)</div></div>
            <div className="kpi"><div className="k-t">Anticipos aplicados</div><div className="k-v">{pesos(k.anticipos)}</div>{Number(k.saldo_favor_aplicado) > 0 && <div className="k-s">+ {pesos(k.saldo_favor_aplicado)} de saldo a favor (no es cobro nuevo)</div>}</div>
            <div className="kpi"><div className="k-t">Créditos nuevos</div><div className="k-v">{k.creditos_nuevos}</div><div className="k-s">{k.creditos_aceptados} aceptado(s) · {k.creditos_no_aceptados} no aceptado(s)</div></div>
          </div>
          <h3>Hoy</h3>
          <div className="rejilla">
            <div className="kpi"><div className="k-t">Cartera abierta</div><div className="k-v">{pesos(k.cartera_abierta)}</div><div className="k-s">{k.cuentas_abiertas} cuenta(s)</div></div>
            <div className="kpi" style={{ borderLeftColor: 'var(--error)' }}><div className="k-t">Saldo vencido</div><div className="k-v">{pesos(k.saldo_vencido)}</div><div className="k-s">{k.vencidas} vencida(s) · {k.extremas} EXTREMA</div></div>
            <div className="kpi" style={{ borderLeftColor: 'var(--alerta)' }}><div className="k-t">Por vencer (3 días)</div><div className="k-v">{k.por_vencer}</div></div>
            <div className="kpi"><div className="k-t">Créditos en revisión</div><div className="k-v">{k.en_revision}</div></div>
          </div>
          <p className="muted">«Clientes que liquidaron» cuenta solo cuando la cuenta queda en $0; antes, lo pagado suma en «Cobrado». Las cuentas provisionales de cirugía no entran hasta la A8.</p>
        </>
      )}
    </>
  );
}
