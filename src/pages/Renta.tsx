import { useMemo, useState } from 'react';
import { supabase, mensajeError } from '../lib/supabase';
import { useAuth } from '../lib/auth';
import { esDireccion, tieneRol } from '../lib/permisos';
import { cargarClientes, q, useCarga } from '../lib/datos';
import { fecha, fechaHora, pesos } from '../lib/format';
import { prepararArchivo } from '../lib/imagen';
import { hoyMx } from '../lib/periodos';
import type { Cliente } from '../lib/types';
import Modal from '../components/Modal';
import ClientePicker from '../components/ClientePicker';

interface Equipo { id: number; nombre: string; numero_serie: string | null; descripcion: string | null; estado: 'disponible' | 'en_revision' | 'baja'; tarifa: number | null }
interface Componente { id: number; equipo_id: number; nombre: string; cantidad: number; activo: boolean }
interface RentaCal { id: number; folio: string; equipo_id: number; equipo: string; cliente_id: number; cliente: string; vendedor_id: string | null; fecha_inicio: string; fecha_fin: string; estado: string; importe: number; con_credito: boolean; anticipo: number; con_iva: boolean; iva: number; total: number; tarifa_base: number | null }
interface Ocupado { fecha_inicio: string; fecha_fin: string; estado: string }
interface Movimiento { id: number; renta_id: number; tipo: 'salida' | 'regreso'; foto_path: string; completo: boolean | null; notas: string | null; registrado_en: string }

const ESTADO_RENTA: Record<string, { t: string; c: string }> = {
  reservada: { t: 'Reservada', c: 'pendiente' }, en_curso: { t: 'En curso', c: '' }, regresada: { t: 'Regresada', c: 'ok' }, cancelada: { t: 'Cancelada', c: 'cancelada' },
};
const ESTADO_EQUIPO: Record<string, { t: string; c: string }> = {
  disponible: { t: 'Disponible', c: 'ok' }, en_revision: { t: 'En revisión', c: 'vencida' }, baja: { t: 'Baja', c: 'inactivo' },
};

/** Renta de equipo (torre Stryker): calendario por equipo, alta, salida y regreso con foto y revisión de componentes. */
export default function Renta() {
  const { perfil } = useAuth();
  const dir = esDireccion(perfil);
  const registra = tieneRol(perfil, 'vendedor') || dir;
  const mueve = tieneRol(perfil, 'almacen', 'entrega', 'director');
  const [tab, setTab] = useState<'rentas' | 'equipos'>('rentas');
  const [equipoSel, setEquipoSel] = useState<number | null>(null);
  const [nueva, setNueva] = useState(false);
  const [mov, setMov] = useState<{ renta: RentaCal; tipo: 'salida' | 'regreso' } | null>(null);
  const [cancelar, setCancelar] = useState<RentaCal | null>(null);
  const [liberar, setLiberar] = useState<Equipo | null>(null);
  const [msg, setMsg] = useState(''); const [error, setError] = useState('');

  const { datos, recargar } = useCarga(async () => {
    const [equipos, componentes, rentas] = await Promise.all([
      q<Equipo[]>(supabase.from('equipos').select('*').order('id')),
      q<Componente[]>(supabase.from('equipo_componentes').select('*').order('id')),
      q<RentaCal[]>(supabase.from('v_calendario_rentas').select('*').order('fecha_inicio', { ascending: false })),
    ]);
    const movs = rentas.length ? await q<Movimiento[]>(supabase.from('renta_movimientos').select('*').in('renta_id', rentas.map((r) => r.id))) : [];
    return { equipos, componentes, rentas, movs };
  });
  const equipo = datos?.equipos.find((e) => e.id === equipoSel) ?? datos?.equipos.find((e) => e.estado !== 'baja') ?? null;
  const ocup = useCarga(() => (equipo ? q<Ocupado[]>(supabase.rpc('ocupacion_equipo', { p_equipo: equipo.id })) : Promise.resolve([] as Ocupado[])), [equipo?.id, datos]);

  async function verFoto(path: string) {
    const { data, error: e } = await supabase.storage.from('evidencias').createSignedUrl(path, 60);
    if (e || !data) { setError(mensajeError(e)); return; }
    window.open(data.signedUrl, '_blank', 'noopener');
  }
  const listo = (t: string) => { setMsg(t); setError(''); recargar(); };

  if (!datos) return <div className="cargando">Cargando…</div>;
  const rentasEquipo = datos.rentas.filter((r) => !equipo || r.equipo_id === equipo.id);
  return (
    <div>
      <div className="fila entre">
        <h1>Renta de equipo</h1>
        {registra && tab === 'rentas' && equipo?.estado === 'disponible' && <button className="btn" onClick={() => { setMsg(''); setNueva(true); }}>+ Nueva renta</button>}
      </div>
      {dir && (
        <div className="pestanas">
          <button className={tab === 'rentas' ? 'activo' : ''} onClick={() => setTab('rentas')}>Rentas y calendario</button>
          <button className={tab === 'equipos' ? 'activo' : ''} onClick={() => setTab('equipos')}>Equipos y componentes</button>
        </div>
      )}
      {msg && <div className="exito">{msg}</div>}
      {error && <div className="errores">{error}</div>}

      {tab === 'equipos' && dir ? <Equipos equipos={datos.equipos} componentes={datos.componentes} onCambio={recargar} esDirector={tieneRol(perfil, 'director')} /> : (
        <>
          {datos.equipos.length === 0 && <div className="tarjeta muted">Aún no hay equipos de renta. {dir ? 'Dalo de alta en «Equipos y componentes».' : 'Dirección los da de alta.'}</div>}
          {equipo && (
            <div className="tarjeta celeste">
              <div className="fila entre">
                <div className="fila">
                  {datos.equipos.length > 1 ? (
                    <div className="campo"><label htmlFor="r-equipo">Equipo</label>
                      <select id="r-equipo" value={equipo.id} onChange={(e) => setEquipoSel(Number(e.target.value))}>
                        {datos.equipos.map((e) => <option key={e.id} value={e.id}>{e.nombre}</option>)}
                      </select>
                    </div>
                  ) : <b>{equipo.nombre}</b>}
                  {equipo.numero_serie && <span className="muted">Serie {equipo.numero_serie}</span>}
                  <span className="muted">Tarifa: {equipo.tarifa ? <b>{pesos(equipo.tarifa)}</b> : 'pendiente (la pone el director)'}</span>
                  <span className={`etiqueta ${ESTADO_EQUIPO[equipo.estado].c}`}>{ESTADO_EQUIPO[equipo.estado].t}</span>
                </div>
                {dir && equipo.estado === 'en_revision' && <button className="btn verde chico" onClick={() => setLiberar(equipo)}>Liberar equipo</button>}
              </div>
              {equipo.estado === 'en_revision' && <div className="alerta-caja roja" style={{ marginTop: 8 }}>Regresó incompleto: no se puede rentar hasta que dirección lo revise y lo libere.</div>}
            </div>
          )}
          {equipo && <Calendario ocupado={ocup.datos ?? []} />}
          {equipo && (
            <div className="tarjeta tabla-caja">
              <table className="tabla">
                <thead><tr><th>Folio</th><th>Cliente</th><th>Fechas</th><th className="num">Total</th><th>Pago</th><th>Estado</th><th>Fotos</th><th /></tr></thead>
                <tbody>
                  {rentasEquipo.length === 0 && <tr><td colSpan={8} className="muted">Sin rentas vigentes.</td></tr>}
                  {rentasEquipo.map((r) => {
                    const ms = datos.movs.filter((m) => m.renta_id === r.id);
                    const propia = r.vendedor_id === perfil?.id;
                    return (
                      <tr key={r.id}>
                        <td style={{ whiteSpace: 'nowrap' }}><b>{r.folio}</b></td>
                        <td>{r.cliente}</td>
                        <td>{fecha(r.fecha_inicio)} – {fecha(r.fecha_fin)}</td>
                        <td className="num">{pesos(r.total)}<div className="muted">{r.con_iva ? `${pesos(r.importe)} + IVA` : 'Sin IVA'}</div>
                          {r.tarifa_base != null && r.importe !== r.tarifa_base && <div className="muted">Tarifa {pesos(r.tarifa_base)}</div>}</td>
                        <td>{r.con_credito ? <>Crédito{r.anticipo > 0 && <div className="muted">Anticipo {pesos(r.anticipo)}</div>}</> : 'Contado'}</td>
                        <td><span className={`etiqueta ${ESTADO_RENTA[r.estado].c}`}>{ESTADO_RENTA[r.estado].t}</span></td>
                        <td>
                          {ms.map((m) => (
                            <button key={m.id} className="btn texto chico" onClick={() => verFoto(m.foto_path)} title={fechaHora(m.registrado_en)}>
                              📷 {m.tipo === 'salida' ? 'Salida' : 'Regreso'}{m.tipo === 'regreso' && m.completo === false && ' (incompleto)'}
                            </button>
                          ))}
                        </td>
                        <td className="num">
                          <div className="fila" style={{ justifyContent: 'flex-end' }}>
                            {mueve && r.estado === 'reservada' && <button className="btn chico" onClick={() => setMov({ renta: r, tipo: 'salida' })}>Registrar salida</button>}
                            {mueve && r.estado === 'en_curso' && <button className="btn chico" onClick={() => setMov({ renta: r, tipo: 'regreso' })}>Registrar regreso</button>}
                            {r.estado === 'reservada' && (dir || propia) && <button className="btn sec chico" onClick={() => setCancelar(r)}>Cancelar</button>}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </>
      )}

      {nueva && equipo && <NuevaRenta equipo={equipo} ocupado={ocup.datos ?? []} onCerrar={() => setNueva(false)} onListo={(f) => { setNueva(false); listo(`Renta ${f} registrada.`); }} />}
      {mov && <Movimiento renta={mov.renta} tipo={mov.tipo} componentes={datos.componentes.filter((c) => c.equipo_id === mov.renta.equipo_id && c.activo)}
        onCerrar={() => setMov(null)} onListo={(t) => { setMov(null); listo(t); }} />}
      {cancelar && <ConMotivo titulo={`Cancelar ${cancelar.folio}`} boton="Cancelar renta" onCerrar={() => setCancelar(null)}
        accion={async (m) => { const { error: e } = await supabase.rpc('cancelar_renta', { p_renta: cancelar.id, p_motivo: m }); if (e) throw e; setCancelar(null); listo(`Renta ${cancelar.folio} cancelada.`); }} />}
      {liberar && <ConMotivo titulo={`Liberar ${liberar.nombre}`} boton="Liberar equipo" ayuda="Qué se revisó o repuso. El equipo vuelve a estar disponible y se cierran sus avisos."
        onCerrar={() => setLiberar(null)}
        accion={async (m) => { const { error: e } = await supabase.rpc('liberar_equipo', { p_equipo: liberar.id, p_motivo: m }); if (e) throw e; setLiberar(null); listo(`${liberar.nombre} está disponible de nuevo.`); }} />}
    </div>
  );
}

// ---------------- Calendario del equipo (sin datos del cliente) ----------------
const MESES = ['Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio', 'Julio', 'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre'];
const DIA_TXT: Record<string, string> = { libre: 'libre', reservada: 'reservado', en_curso: 'en curso', regresada: 'ya regresó' };
const iso = (y: number, m: number, d: number) => `${y}-${String(m + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`;

export function estadoDia(dia: string, ocupado: Ocupado[]) {
  return ocupado.find((o) => o.fecha_inicio <= dia && dia <= o.fecha_fin)?.estado ?? null;
}

function Calendario({ ocupado }: { ocupado: Ocupado[] }) {
  const hoy = hoyMx();
  const [ym, setYm] = useState({ y: Number(hoy.slice(0, 4)), m: Number(hoy.slice(5, 7)) - 1 });
  const celdas = useMemo(() => {
    const primero = new Date(Date.UTC(ym.y, ym.m, 1)).getUTCDay();
    const dias = new Date(Date.UTC(ym.y, ym.m + 1, 0)).getUTCDate();
    const huecos = (primero + 6) % 7; // semana inicia en lunes
    return [...Array(huecos).fill(null), ...Array.from({ length: dias }, (_, i) => iso(ym.y, ym.m, i + 1))] as (string | null)[];
  }, [ym]);
  const mover = (k: number) => setYm(({ y, m }) => ({ y: y + Math.floor((m + k) / 12), m: (m + k + 12) % 12 }));
  return (
    <div className="tarjeta">
      <div className="fila entre">
        <button className="btn sec chico" onClick={() => mover(-1)} aria-label="Mes anterior">‹</button>
        <b>{MESES[ym.m]} {ym.y}</b>
        <button className="btn sec chico" onClick={() => mover(1)} aria-label="Mes siguiente">›</button>
      </div>
      <div className="calendario" role="grid" aria-label={`Ocupación ${MESES[ym.m]} ${ym.y}`}>
        {['L', 'M', 'M', 'J', 'V', 'S', 'D'].map((d, i) => <div key={i} className="cal-cab">{d}</div>)}
        {celdas.map((d, i) => {
          if (!d) return <div key={i} />;
          const e = estadoDia(d, ocupado);
          return (
            <div key={i} role="gridcell" className={`cal-dia ${e ?? 'libre'} ${d === hoy ? 'hoy' : ''} ${d < hoy ? 'pasado' : ''}`}
              aria-label={`${Number(d.slice(8))} ${DIA_TXT[e ?? 'libre']}`}>
              {Number(d.slice(8))}
            </div>
          );
        })}
      </div>
      <div className="fila muted" style={{ marginTop: 8, fontSize: '.85rem' }}>
        <span><span className="cal-muestra libre" /> Libre</span>
        <span><span className="cal-muestra reservada" /> Reservado</span>
        <span><span className="cal-muestra en_curso" /> En curso</span>
        <span><span className="cal-muestra regresada" /> Ya regresó</span>
      </div>
    </div>
  );
}

// ---------------- Alta de renta ----------------
function NuevaRenta({ equipo, ocupado, onCerrar, onListo }: { equipo: Equipo; ocupado: Ocupado[]; onCerrar: () => void; onListo: (folio: string) => void }) {
  const clientes = useCarga(cargarClientes);
  const [lista, setLista] = useState<Cliente[] | null>(null);
  const [cliente, setCliente] = useState<number | null>(null);
  const [ini, setIni] = useState(''); const [fin, setFin] = useState('');
  const [importe, setImporte] = useState(equipo.tarifa ? String(equipo.tarifa) : ''); const [credito, setCredito] = useState(false); const [anticipo, setAnticipo] = useState('');
  const [conIva, setConIva] = useState(false);
  const [notas, setNotas] = useState('');
  const [error, setError] = useState(''); const [guardando, setGuardando] = useState(false);
  const todos = lista ?? clientes.datos ?? [];
  const choca = ini && fin && ocupado.some((o) => o.fecha_inicio <= fin && ini <= o.fecha_fin);
  const imp = Math.round(Number(importe || 0) * 100) / 100;
  const iva = conIva ? Math.round(imp * 16) / 100 : 0;
  const distinto = equipo.tarifa != null && imp > 0 && imp !== Number(equipo.tarifa);

  async function guardar() {
    setError('');
    if (!cliente) { setError('Elige el cliente.'); return; }
    if (!ini || !fin) { setError('Elige las fechas de inicio y fin.'); return; }
    if (fin < ini) { setError('La fecha final es antes de la inicial.'); return; }
    if (!(Number(importe) > 0)) { setError('Captura el importe de la renta.'); return; }
    if (distinto && !notas.trim()) { setError('El importe es distinto a la tarifa: anota el motivo (descuento u otra cotización).'); return; }
    setGuardando(true);
    const { data, error: e } = await supabase.rpc('crear_renta', {
      p_equipo: equipo.id, p_cliente: cliente, p_inicio: ini, p_fin: fin, p_importe: Number(importe),
      p_con_credito: credito, p_anticipo: credito ? Number(anticipo || 0) : 0, p_notas: notas.trim() || null, p_con_iva: conIva,
    });
    setGuardando(false);
    if (e) { setError(mensajeError(e)); return; }
    onListo((data as { folio: string }).folio);
  }
  return (
    <Modal titulo={`Nueva renta · ${equipo.nombre}`} onCerrar={onCerrar} ancho>
      <ClientePicker clientes={todos} valor={cliente} onCambio={(id) => setCliente(id || null)} onNuevo={(c) => { setLista([...todos.filter((x) => x.id !== c.id), c]); setCliente(c.id); }} />
      <div className="rejilla">
        <div className="campo"><label htmlFor="nr-ini">Inicio</label><input id="nr-ini" type="date" value={ini} min={hoyMx()} onChange={(e) => setIni(e.target.value)} /></div>
        <div className="campo"><label htmlFor="nr-fin">Fin</label><input id="nr-fin" type="date" value={fin} min={ini || hoyMx()} onChange={(e) => setFin(e.target.value)} /></div>
        <div className="campo"><label htmlFor="nr-imp">Importe de la renta</label><input id="nr-imp" type="number" min="0" step="0.01" value={importe} onChange={(e) => setImporte(e.target.value)} />
          <span className="ayuda">{equipo.tarifa ? `Tarifa fija: ${pesos(equipo.tarifa)}. Puedes cambiarlo por descuento u otra cotización.` : 'El director aún no pone la tarifa fija: captura el importe.'}</span></div>
      </div>
      <label className="fila" style={{ gap: 6, marginTop: 10 }}><input type="checkbox" checked={conIva} onChange={(e) => setConIva(e.target.checked)} /> El cliente pide IVA</label>
      {imp > 0 && <div className="muted" style={{ marginTop: 4 }}>Total: <b>{pesos(imp + iva)}</b>{conIva && ` (${pesos(imp)} + IVA ${pesos(iva)})`}</div>}
      {choca && <div className="alerta-caja roja" style={{ marginTop: 8 }}>El equipo ya está ocupado en parte de esas fechas: elige otras.</div>}
      <label className="fila" style={{ gap: 6, marginTop: 10 }}><input type="checkbox" checked={credito} onChange={(e) => setCredito(e.target.checked)} /> A crédito (requiere RFC y papelería completa)</label>
      {credito && (
        <div className="campo" style={{ maxWidth: 220, marginTop: 6 }}><label htmlFor="nr-ant">Anticipo</label>
          <input id="nr-ant" type="number" min="0" step="0.01" value={anticipo} onChange={(e) => setAnticipo(e.target.value)} /></div>
      )}
      <div className="campo" style={{ marginTop: 8 }}><label htmlFor="nr-notas">{distinto ? 'Motivo del importe distinto a la tarifa' : 'Notas'}</label><textarea id="nr-notas" rows={2} value={notas} onChange={(e) => setNotas(e.target.value)} /></div>
      {error && <div className="errores">{error}</div>}
      <div className="fila" style={{ justifyContent: 'flex-end', marginTop: 12 }}>
        <button className="btn sec" onClick={onCerrar}>Cerrar</button>
        <button className="btn" disabled={guardando || !!choca} onClick={guardar}>{guardando ? 'Guardando…' : 'Registrar renta'}</button>
      </div>
    </Modal>
  );
}

// ---------------- Salida / regreso con foto y revisión ----------------
function Movimiento({ renta, tipo, componentes, onCerrar, onListo }: {
  renta: RentaCal; tipo: 'salida' | 'regreso'; componentes: Componente[]; onCerrar: () => void; onListo: (t: string) => void;
}) {
  const [foto, setFoto] = useState<File | null>(null);
  const [cant, setCant] = useState<Record<number, string>>({});
  const [notasC, setNotasC] = useState<Record<number, string>>({});
  const [notas, setNotas] = useState('');
  const [error, setError] = useState(''); const [guardando, setGuardando] = useState(false);
  const revisados = componentes.every((c) => cant[c.id] !== undefined && cant[c.id] !== '');
  const faltantes = componentes.filter((c) => cant[c.id] !== undefined && cant[c.id] !== '' && Number(cant[c.id]) < c.cantidad);

  async function guardar() {
    setError('');
    if (!foto) { setError('La foto es obligatoria.'); return; }
    if (!revisados) { setError('Revisa todos los componentes.'); return; }
    if (tipo === 'salida' && faltantes.length) { setError('El equipo no sale incompleto: revisa los componentes.'); return; }
    setGuardando(true);
    try {
      const { blob, ext, tipo: mime } = await prepararArchivo(foto);
      if (ext === 'pdf') throw new Error('La evidencia debe ser una foto.');
      const ruta = `rentas/${renta.id}/${tipo}/${Date.now()}.${ext}`;
      const up = await supabase.storage.from('evidencias').upload(ruta, blob, { contentType: mime, upsert: false });
      if (up.error) throw up.error;
      const revision = componentes.map((c) => ({ componente_id: c.id, cantidad_presente: Number(cant[c.id]), notas: notasC[c.id]?.trim() || null }));
      const fn = tipo === 'salida' ? 'registrar_salida_renta' : 'registrar_regreso_renta';
      const { error: e } = await supabase.rpc(fn, { p_renta: renta.id, p_foto: ruta, p_revision: revision, p_notas: notas.trim() || null });
      if (e) throw e;
      onListo(tipo === 'salida' ? `Salida de ${renta.folio} registrada.`
        : faltantes.length ? `Regreso de ${renta.folio} registrado INCOMPLETO: el equipo quedó en revisión y se avisó a dirección.` : `Regreso de ${renta.folio} registrado completo.`);
    } catch (x) { setError(mensajeError(x)); }
    setGuardando(false);
  }
  return (
    <Modal titulo={`${tipo === 'salida' ? 'Salida' : 'Regreso'} · ${renta.folio}`} onCerrar={onCerrar} ancho>
      <div className="muted">{renta.equipo} · {renta.cliente} · {fecha(renta.fecha_inicio)} – {fecha(renta.fecha_fin)}</div>
      <div className="tarjeta celeste" style={{ marginTop: 10 }}>
        <label className="btn">
          📷 {foto ? 'Cambiar foto' : 'Tomar foto del equipo'}
          <input type="file" accept="image/*" capture="environment" hidden aria-label="Foto del equipo" onChange={(e) => setFoto(e.target.files?.[0] ?? null)} />
        </label>
        <span className="muted" style={{ marginLeft: 8 }}>{foto ? `✓ ${foto.name}` : 'Obligatoria'}</span>
      </div>
      <h3 style={{ marginBottom: 4 }}>Revisión de componentes</h3>
      {componentes.length === 0 && <div className="aviso">El equipo no tiene componentes capturados.</div>}
      <div className="tabla-caja">
        <table className="tabla">
          <thead><tr><th>Componente</th><th className="num">Esperado</th><th className="num">Presente</th><th>Notas</th></tr></thead>
          <tbody>
            {componentes.map((c) => {
              const falta = cant[c.id] !== undefined && cant[c.id] !== '' && Number(cant[c.id]) < c.cantidad;
              return (
                <tr key={c.id}>
                  <td>{c.nombre}{falta && <span className="etiqueta vencida" style={{ marginLeft: 6 }}>Falta</span>}</td>
                  <td className="num">{c.cantidad}</td>
                  <td className="num">
                    <div className="fila" style={{ justifyContent: 'flex-end', gap: 4 }}>
                      <button className="btn texto chico" onClick={() => setCant({ ...cant, [c.id]: String(c.cantidad) })}>Completo</button>
                      <input className="caja" style={{ width: 64 }} type="number" min="0" max={c.cantidad} aria-label={`Presentes de ${c.nombre}`}
                        value={cant[c.id] ?? ''} onChange={(e) => setCant({ ...cant, [c.id]: e.target.value })} />
                    </div>
                  </td>
                  <td><input className="caja" aria-label={`Notas de ${c.nombre}`} value={notasC[c.id] ?? ''} onChange={(e) => setNotasC({ ...notasC, [c.id]: e.target.value })} /></td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      {tipo === 'regreso' && faltantes.length > 0 && (
        <div className="alerta-caja roja" style={{ marginTop: 8 }}>Regreso incompleto: falta {faltantes.map((c) => c.nombre).join(', ')}. El equipo quedará en revisión y se avisará a gerente comercial y director.</div>
      )}
      <div className="campo" style={{ marginTop: 8 }}><label htmlFor="mv-notas">Notas</label><textarea id="mv-notas" rows={2} value={notas} onChange={(e) => setNotas(e.target.value)} /></div>
      {error && <div className="errores">{error}</div>}
      <div className="fila" style={{ justifyContent: 'flex-end', marginTop: 12 }}>
        <button className="btn sec" onClick={onCerrar}>Cerrar</button>
        <button className="btn" disabled={guardando} onClick={guardar}>{guardando ? 'Subiendo foto…' : tipo === 'salida' ? 'Registrar salida' : 'Registrar regreso'}</button>
      </div>
    </Modal>
  );
}

// ---------------- Acciones con motivo obligatorio ----------------
function ConMotivo({ titulo, boton, ayuda, onCerrar, accion }: { titulo: string; boton: string; ayuda?: string; onCerrar: () => void; accion: (m: string) => Promise<void> }) {
  const [motivo, setMotivo] = useState(''); const [error, setError] = useState('');
  return (
    <Modal titulo={titulo} onCerrar={onCerrar}>
      <div className="campo"><label htmlFor="cm-motivo">Motivo</label><textarea id="cm-motivo" rows={3} value={motivo} onChange={(e) => setMotivo(e.target.value)} />
        {ayuda && <span className="ayuda">{ayuda}</span>}</div>
      {error && <div className="errores">{error}</div>}
      <div className="fila" style={{ justifyContent: 'flex-end', marginTop: 12 }}>
        <button className="btn sec" onClick={onCerrar}>Cerrar</button>
        <button className="btn" onClick={async () => {
          if (!motivo.trim()) { setError('El motivo es obligatorio.'); return; }
          try { await accion(motivo.trim()); } catch (x) { setError(mensajeError(x)); }
        }}>{boton}</button>
      </div>
    </Modal>
  );
}

// ---------------- Equipos y componentes (dirección) ----------------
function Equipos({ equipos, componentes, onCambio, esDirector }: { equipos: Equipo[]; componentes: Componente[]; onCambio: () => void; esDirector: boolean }) {
  const [tarifas, setTarifas] = useState<Record<number, string>>({});
  const [nuevo, setNuevo] = useState({ nombre: '', numero_serie: '', descripcion: '' });
  const [comp, setComp] = useState<Record<number, { nombre: string; cantidad: string }>>({});
  const [error, setError] = useState('');
  async function run(p: PromiseLike<{ error: unknown }>) {
    setError('');
    const { error: e } = await p;
    if (e) { setError(mensajeError(e)); return false; }
    onCambio(); return true;
  }
  return (
    <div>
      {error && <div className="errores">{error}</div>}
      <div className="tarjeta">
        <b>Agregar equipo</b>
        <div className="rejilla" style={{ marginTop: 8 }}>
          <div className="campo"><label htmlFor="eq-nombre">Nombre</label><input id="eq-nombre" value={nuevo.nombre} onChange={(e) => setNuevo({ ...nuevo, nombre: e.target.value })} /></div>
          <div className="campo"><label htmlFor="eq-serie">Número de serie</label><input id="eq-serie" value={nuevo.numero_serie} onChange={(e) => setNuevo({ ...nuevo, numero_serie: e.target.value })} /></div>
          <div className="campo"><label htmlFor="eq-desc">Descripción</label><input id="eq-desc" value={nuevo.descripcion} onChange={(e) => setNuevo({ ...nuevo, descripcion: e.target.value })} /></div>
        </div>
        <div className="fila" style={{ justifyContent: 'flex-end', marginTop: 8 }}>
          <button className="btn" onClick={async () => {
            if (!nuevo.nombre.trim()) { setError('Escribe el nombre del equipo.'); return; }
            if (await run(supabase.from('equipos').insert({ nombre: nuevo.nombre.trim(), numero_serie: nuevo.numero_serie.trim() || null, descripcion: nuevo.descripcion.trim() || null })))
              setNuevo({ nombre: '', numero_serie: '', descripcion: '' });
          }}>Agregar equipo</button>
        </div>
      </div>
      {equipos.map((e) => {
        const cs = componentes.filter((c) => c.equipo_id === e.id);
        const f = comp[e.id] ?? { nombre: '', cantidad: '1' };
        return (
          <div key={e.id} className="tarjeta">
            <div className="fila entre">
              <div><b>{e.nombre}</b> {e.numero_serie && <span className="muted">· Serie {e.numero_serie}</span>}{e.descripcion && <div className="muted">{e.descripcion}</div>}</div>
              <span className={`etiqueta ${ESTADO_EQUIPO[e.estado].c}`}>{ESTADO_EQUIPO[e.estado].t}</span>
            </div>
            <div className="fila" style={{ alignItems: 'flex-end', marginTop: 8 }}>
              <div><span className="muted">Tarifa fija de renta:</span> {e.tarifa ? <b>{pesos(e.tarifa)}</b> : <span className="etiqueta pendiente">Pendiente</span>}</div>
              {esDirector && (
                <>
                  <div className="campo" style={{ width: 140 }}><label htmlFor={`tf-${e.id}`}>Nueva tarifa</label>
                    <input id={`tf-${e.id}`} type="number" min="0" step="0.01" value={tarifas[e.id] ?? ''} onChange={(x) => setTarifas({ ...tarifas, [e.id]: x.target.value })} /></div>
                  <button className="btn sec" onClick={async () => {
                    if (await run(supabase.rpc('fijar_tarifa_equipo', { p_equipo: e.id, p_tarifa: Number(tarifas[e.id] || 0) }))) setTarifas({ ...tarifas, [e.id]: '' });
                  }}>Guardar tarifa</button>
                </>
              )}
              {!esDirector && !e.tarifa && <span className="muted">La pone el director.</span>}
            </div>
            <div className="tabla-caja" style={{ marginTop: 8 }}>
              <table className="tabla">
                <thead><tr><th>Componente</th><th className="num">Cantidad</th><th>Estado</th><th /></tr></thead>
                <tbody>
                  {cs.length === 0 && <tr><td colSpan={4} className="muted">Sin componentes: captura cada pieza que se revisa a la salida y al regreso.</td></tr>}
                  {cs.map((c) => (
                    <tr key={c.id}>
                      <td>{c.nombre}</td><td className="num">{c.cantidad}</td>
                      <td><span className={`etiqueta ${c.activo ? 'ok' : 'inactivo'}`}>{c.activo ? 'Se revisa' : 'Inactivo'}</span></td>
                      <td className="num"><button className="btn sec chico" onClick={() => run(supabase.from('equipo_componentes').update({ activo: !c.activo }).eq('id', c.id))}>{c.activo ? 'Desactivar' : 'Activar'}</button></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="fila" style={{ alignItems: 'flex-end', marginTop: 8 }}>
              <div className="campo" style={{ flex: 1, minWidth: 180 }}><label htmlFor={`cp-n-${e.id}`}>Nuevo componente</label>
                <input id={`cp-n-${e.id}`} value={f.nombre} onChange={(x) => setComp({ ...comp, [e.id]: { ...f, nombre: x.target.value } })} /></div>
              <div className="campo" style={{ width: 90 }}><label htmlFor={`cp-c-${e.id}`}>Cantidad</label>
                <input id={`cp-c-${e.id}`} type="number" min="1" value={f.cantidad} onChange={(x) => setComp({ ...comp, [e.id]: { ...f, cantidad: x.target.value } })} /></div>
              <button className="btn sec" onClick={async () => {
                if (!f.nombre.trim() || !(Number(f.cantidad) > 0)) { setError('Escribe el componente y una cantidad mayor a 0.'); return; }
                if (await run(supabase.from('equipo_componentes').insert({ equipo_id: e.id, nombre: f.nombre.trim(), cantidad: Math.round(Number(f.cantidad)) })))
                  setComp({ ...comp, [e.id]: { nombre: '', cantidad: '1' } });
              }}>Agregar componente</button>
            </div>
          </div>
        );
      })}
    </div>
  );
}
