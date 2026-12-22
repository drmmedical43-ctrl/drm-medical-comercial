import { useState } from 'react';
import { supabase, mensajeError } from '../lib/supabase';
import { useAuth } from '../lib/auth';
import { esDireccion, puestosDe, tieneRol } from '../lib/permisos';
import { q, useCarga } from '../lib/datos';
import { fecha, fechaHora, ROL_TXT } from '../lib/format';
import { hoyMx } from '../lib/periodos';
import type { Perfil, Rol } from '../lib/types';
import { cargarPerfiles } from '../lib/datos';

export interface MarcaHoy { marca_id: number; texto: string; orden: number; hecho: boolean | null; marcado_por: string | null; marcado_en: string | null; origen: 'puesto' | 'personal' | 'auto' }
interface Pendiente { rol: Rol; usuario_id: string; nombre: string; total: number; hechos: number; no_hechos: number; sin_marcar: number; pendientes: { texto: string; origen: string; estado: 'no_hecho' | 'sin_marcar' }[] }
interface Punto { id: number; rol: Rol; usuario_id: string | null; texto: string; orden: number; activo: boolean }

const ORIGEN: Record<string, string> = { puesto: 'Del puesto', personal: 'Personal', auto: 'La app' };

const PUESTOS: Rol[] = ['vendedor', 'gerente_comercial', 'director', 'almacen', 'entrega', 'cobranza'];

export const cargarMiChecklist = () => q<MarcaHoy[]>(supabase.rpc('mi_checklist_hoy'));

/** Checklist diaria por puesto: cada quien marca hecho / no hecho (la base guarda quién y a qué hora). */
export default function Checklist() {
  const { perfil } = useAuth();
  const dir = esDireccion(perfil);
  const [tab, setTab] = useState<'mia' | 'pendientes' | 'puntos' | 'mapa'>('mia');
  return (
    <div>
      <h1>Checklist del día</h1>
      <div className="muted" style={{ marginTop: -6, marginBottom: 10 }}>{fecha(hoyMx())} · {puestosDe(perfil).map((r) => ROL_TXT[r]).join(' · ')}</div>
      <div className="pestanas">
        <button className={tab === 'mia' ? 'activo' : ''} onClick={() => setTab('mia')}>Mi checklist</button>
        {dir && <button className={tab === 'pendientes' ? 'activo' : ''} onClick={() => setTab('pendientes')}>Pendientes por puesto</button>}
        {dir && <button className={tab === 'puntos' ? 'activo' : ''} onClick={() => setTab('puntos')}>Puntos de cada puesto</button>}
        <button className={tab === 'mapa' ? 'activo' : ''} onClick={() => setTab('mapa')}>Cómo se conecta</button>
      </div>
      {tab === 'mia' && <MiChecklist />}
      {dir && tab === 'pendientes' && <Pendientes />}
      {dir && tab === 'puntos' && <Puntos />}
      {tab === 'mapa' && <Mapa />}
    </div>
  );
}

function MiChecklist() {
  const { datos, error, recargar } = useCarga(cargarMiChecklist);
  const [err, setErr] = useState('');
  async function marcar(m: MarcaHoy, hecho: boolean) {
    setErr('');
    const { error: e } = await supabase.rpc('marcar_checklist', { p_marca: m.marca_id, p_hecho: hecho });
    if (e) setErr(mensajeError(e)); else recargar();
  }
  if (error) return <div className="errores">{error}</div>;
  if (!datos) return <div className="cargando">Cargando…</div>;
  const faltan = datos.filter((m) => m.hecho === null).length;
  return (
    <div>
      {err && <div className="errores">{err}</div>}
      {datos.length === 0 ? (
        <div className="tarjeta muted">Hoy no tienes puntos en tu checklist.</div>
      ) : (
        <>
          <div className={faltan ? 'aviso' : 'exito'}>{faltan ? `Te faltan ${faltan} de ${datos.length} puntos por marcar.` : 'Checklist de hoy completa.'}</div>
          <div className="tarjeta">
            {datos.map((m) => (
              <div key={m.marca_id} className="fila entre check-punto">
                <div style={{ flex: 1, minWidth: 200 }}>
                  <div>{m.texto} <span className={`etiqueta ${m.origen === 'auto' ? 'factura' : m.origen === 'personal' ? 'remision' : ''}`}>{ORIGEN[m.origen]}</span></div>
                  {m.hecho !== null && <div className="muted">{m.hecho ? '✓ Hecho' : '✗ No hecho'} · {m.marcado_por ?? 'La app (ya no hay pendiente)'} · {fechaHora(m.marcado_en)}</div>}
                </div>
                <div className="segmentos" role="group" aria-label={m.texto}>
                  <button className={m.hecho === true ? 'activo' : ''} onClick={() => marcar(m, true)}>✓ Hecho</button>
                  <button className={m.hecho === false ? 'activo' : ''} onClick={() => marcar(m, false)}>✗ No hecho</button>
                </div>
              </div>
            ))}
          </div>
        </>
      )}
    </div>
  );
}

function Pendientes() {
  const [dia, setDia] = useState(hoyMx());
  const { datos, error } = useCarga(() => q<Pendiente[]>(supabase.rpc('checklists_pendientes', { p_fecha: dia })), [dia]);
  return (
    <div>
      <div className="campo" style={{ maxWidth: 200, marginBottom: 10 }}>
        <label htmlFor="ch-dia">Día</label>
        <input id="ch-dia" type="date" value={dia} max={hoyMx()} onChange={(e) => e.target.value && setDia(e.target.value)} />
      </div>
      {error && <div className="errores">{error}</div>}
      {datos && datos.length === 0 && <div className="tarjeta muted">No hay checklists generadas para ese día.</div>}
      {datos && datos.length > 0 && <div className="muted" style={{ marginBottom: 8 }}>{datos.filter((p) => p.total > 0 && p.hechos === p.total).length} de {datos.length} personas con su checklist completa.</div>}
      <div className="rejilla-2">
        {datos?.map((p) => (
          <div key={p.usuario_id} className="tarjeta">
            <div className="fila entre">
              <div><b>{p.nombre}</b> <span className="muted">· {ROL_TXT[p.rol]}</span></div>
              <span className={`etiqueta ${p.total && p.hechos === p.total ? 'ok' : p.no_hechos ? 'vencida' : 'pendiente'}`}>{p.hechos} de {p.total} hechos</span>
            </div>
            {p.total === 0 && <div className="muted">Sin puntos capturados.</div>}
            {p.pendientes.length > 0 && (
              <ul style={{ margin: '8px 0 0', paddingLeft: 18 }}>
                {p.pendientes.map((x, i) => <li key={i}>{x.texto} <span className="muted">· {x.estado === 'no_hecho' ? 'marcado «no hecho»' : 'sin marcar'}{x.origen === 'auto' ? ' · de la app' : ''}</span></li>)}
              </ul>
            )}
          </div>
        ))}
      </div>
    </div>
  );
}

function Puntos() {
  const [rol, setRol] = useState<Rol>('vendedor');
  const [texto, setTexto] = useState('');
  const [para, setPara] = useState('');   // '' = todo el puesto; si no, id de la persona
  const perfiles = useCarga(cargarPerfiles);
  const personas = (perfiles.datos ?? []).filter((x: Perfil) => x.activo && tieneRol(x, rol));
  const nombre = (id: string | null) => { const x = perfiles.datos?.find((y) => y.id === id); return x ? (x.nombre || x.usuario) : ''; };
  const [err, setErr] = useState(''); const [msg, setMsg] = useState('');
  const { datos, recargar } = useCarga(() => q<Punto[]>(supabase.from('checklist_puntos').select('*').eq('rol', rol).order('orden').order('id')), [rol]);
  async function agregar() {
    setErr(''); setMsg('');
    if (!texto.trim()) { setErr('Escribe el punto.'); return; }
    const orden = (datos?.reduce((m, p) => Math.max(m, p.orden), 0) ?? 0) + 10;
    const { error: e } = await supabase.from('checklist_puntos').insert({ rol, usuario_id: para || null, texto: texto.trim(), orden });
    if (e) { setErr(mensajeError(e)); return; }
    // Se agrega también a la checklist de hoy de ese puesto
    await supabase.rpc('generar_checklists', { p_fecha: hoyMx() });
    setTexto(''); setMsg(`Punto agregado${para ? ` para ${nombre(para)}` : ` para todo el puesto`}; ya aparece en la checklist de hoy.`); recargar();
  }
  async function activar(p: Punto, activo: boolean) {
    setErr('');
    const { error: e } = await supabase.from('checklist_puntos').update({ activo }).eq('id', p.id);
    if (e) setErr(mensajeError(e)); else recargar();
  }
  return (
    <div>
      <div className="aviso">Dirección captura puntos para todo un puesto o para una persona. Además, la app agrega sola los pendientes de cada quien (flujo de trabajo, papelería, ventas bajas, salidas de renta…). Un punto nuevo se agrega a la checklist de hoy; uno desactivado deja de salir desde mañana.</div>
      {err && <div className="errores">{err}</div>}
      {msg && <div className="exito">{msg}</div>}
      <div className="tarjeta">
        <div className="fila" style={{ alignItems: 'flex-end' }}>
          <div className="campo"><label htmlFor="pt-rol">Puesto</label>
            <select id="pt-rol" value={rol} onChange={(e) => { setRol(e.target.value as Rol); setPara(''); }}>
              {PUESTOS.map((r) => <option key={r} value={r}>{ROL_TXT[r]}</option>)}
            </select>
          </div>
          <div className="campo"><label htmlFor="pt-para">Para</label>
            <select id="pt-para" value={para} onChange={(e) => setPara(e.target.value)}>
              <option value="">Todo el puesto</option>
              {personas.map((x) => <option key={x.id} value={x.id}>Solo {x.nombre || x.usuario}</option>)}
            </select>
          </div>
          <div className="campo" style={{ flex: 1, minWidth: 220 }}><label htmlFor="pt-texto">Nuevo punto</label>
            <input id="pt-texto" value={texto} onChange={(e) => setTexto(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && agregar()} />
          </div>
          <button className="btn" onClick={agregar}>Agregar</button>
        </div>
      </div>
      <div className="tarjeta tabla-caja">
        <table className="tabla">
          <thead><tr><th>Punto</th><th>Para</th><th>Estado</th><th /></tr></thead>
          <tbody>
            {datos?.length === 0 && <tr><td colSpan={4} className="muted">Sin puntos para {ROL_TXT[rol]}.</td></tr>}
            {datos?.map((p) => (
              <tr key={p.id}>
                <td>{p.texto}</td>
                <td>{p.usuario_id ? nombre(p.usuario_id) : 'Todo el puesto'}</td>
                <td><span className={`etiqueta ${p.activo ? 'ok' : 'inactivo'}`}>{p.activo ? 'Activo' : 'Inactivo'}</span></td>
                <td className="num"><button className="btn sec chico" onClick={() => activar(p, !p.activo)}>{p.activo ? 'Desactivar' : 'Activar'}</button></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

/** Organigrama de la cadena: lo que termina un puesto genera el punto automático del siguiente. */
const CADENA: { titulo: string; pasos: { puesto: string; punto: string }[] }[] = [
  { titulo: 'Venta', pasos: [
    { puesto: 'Vendedora', punto: 'Dar seguimiento a cotizaciones en espera de 3 días o más' },
    { puesto: 'Vendedora', punto: 'Generar el pedido de la cotización confirmada' },
    { puesto: 'Cobranza', punto: 'Contado: aceptar el pedido al recibir el pago (1 semana o se cancela)' },
    { puesto: 'Vendedora', punto: 'Recordar el pago al cliente cuando faltan 2 días o menos' },
    { puesto: 'Cobranza', punto: 'Financiado: decidir el crédito en revisión' },
    { puesto: 'Director', punto: 'Dar o negar la autorización especial (cliente con saldo abierto)' },
    { puesto: 'Vendedora', punto: 'Atender respuestas de Cobranza y completar la papelería' },
    { puesto: 'Director / Gerente', punto: 'Autorizar el financiado con crédito aceptado' },
    { puesto: 'Almacén', punto: 'Surtir lo autorizado (el producto ya quedó apartado)' },
    { puesto: 'Entrega', punto: 'Entregar con foto' },
    { puesto: 'Almacén', punto: 'Cirugía: registrar consumo y devolución' },
    { puesto: 'Cobranza', punto: 'Cirugía: generar la factura A8' },
    { puesto: 'Director / Gerente', punto: 'Capturar en CONTPAQi la factura o remisión' },
    { puesto: 'Cobranza', punto: 'Recordar cuentas por vencer, seguir vencidas y resolver saldos a favor' },
  ] },
  { titulo: 'Inventario', pasos: [
    { puesto: 'Almacén', punto: 'Revisar productos en o bajo su mínimo (disponible = existencia − apartado)' },
    { puesto: 'Director', punto: 'Revisar compra con almacén' },
  ] },
  { titulo: 'Renta de equipo', pasos: [
    { puesto: 'Director', punto: 'Poner la tarifa fija del equipo' },
    { puesto: 'Almacén / Entrega', punto: 'Preparar la salida (hoy o mañana)' },
    { puesto: 'Almacén / Entrega', punto: 'Recibir y revisar el regreso' },
    { puesto: 'Director / Gerente', punto: 'Revisar el equipo que regresó incompleto y liberarlo' },
  ] },
  { titulo: 'Equipo de ventas', pasos: [
    { puesto: 'Gerente', punto: 'Poner la meta mensual a cada vendedora' },
    { puesto: 'Vendedora', punto: 'Ventas bajas para la meta: buscar prospectos nuevos' },
    { puesto: 'Director / Gerente', punto: 'Reasignar clientes de una vendedora dada de baja' },
  ] },
];

function Mapa() {
  return (
    <div data-testid="mapa">
      <p className="muted">Cada punto aparece solo en la checklist del puesto cuando el puesto anterior termina su parte, y se marca solo cuando ya no hay pendiente. Lo que tú marcas se respeta.</p>
      <div className="rejilla-2">
        {CADENA.map((c) => (
          <div key={c.titulo} className="tarjeta">
            <h2 style={{ marginTop: 0 }}>{c.titulo}</h2>
            {c.pasos.map((p, i) => (
              <div key={i}>
                {i > 0 && <div className="muted" style={{ textAlign: 'center', lineHeight: 1 }}>↓</div>}
                <div className="fila" style={{ gap: 8, flexWrap: 'nowrap' }}><span className="etiqueta en_espera" style={{ whiteSpace: 'nowrap' }}>{p.puesto}</span><span>{p.punto}</span></div>
              </div>
            ))}
          </div>
        ))}
      </div>
    </div>
  );
}
