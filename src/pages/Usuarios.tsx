import { useState } from 'react';
import { supabase, mensajeError, errorFuncion } from '../lib/supabase';
import { useAuth } from '../lib/auth';
import { cargarPerfiles, useCarga } from '../lib/datos';
import { ROL_TXT } from '../lib/format';
import { puestosDe, tieneRol } from '../lib/permisos';
import type { Perfil, Rol } from '../lib/types';
import Modal from '../components/Modal';

const ROLES: Rol[] = ['vendedor', 'almacen', 'entrega', 'cobranza', 'gerente_comercial', 'director'];

/**
 * Alta / baja de usuarios. «Nuevo usuario» crea la cuenta con la Edge Function crear-usuario (la clave secreta
 * vive solo en Supabase) y luego asigna nombre y puesto con admin_guardar_usuario. Todo queda en bitácora con motivo.
 */
export default function Usuarios() {
  const { perfil } = useAuth();
  const { datos, recargar } = useCarga(cargarPerfiles);
  const [editar, setEditar] = useState<Perfil | null>(null);
  const [nuevo, setNuevo] = useState(false);
  const [msg, setMsg] = useState('');
  if (!datos) return <div className="cargando">Cargando usuarios…</div>;
  const pendientes = datos.filter((p) => !p.activo && !p.rol);

  return (
    <div>
      <div className="fila" style={{ justifyContent: 'space-between' }}>
        <h1>Usuarios</h1>
        <button className="btn" onClick={() => setNuevo(true)}>+ Nuevo usuario</button>
      </div>
      <p className="muted">Da de alta con «Nuevo usuario»: correo, puesto y una contraseña temporal que le compartes; la persona la cambia al entrar (menú › Cambiar contraseña). Los usuarios no se borran: se dan de baja.</p>
      {msg && <div className="exito">{msg}</div>}
      {pendientes.length > 0 && <div className="aviso">{pendientes.length} usuario(s) pendientes de activar.</div>}
      <div className="tarjeta tabla-caja">
        <table className="tabla">
          <thead><tr><th>Nombre</th><th>Usuario</th><th>Puestos</th><th>Estado</th><th /></tr></thead>
          <tbody>
            {datos.map((p) => (
              <tr key={p.id}>
                <td><b>{p.nombre || '—'}</b></td><td>{p.usuario}</td><td>{p.rol ? puestosDe(p).map((r) => ROL_TXT[r]).join(' · ') : <span className="muted">sin puesto</span>}</td>
                <td>{p.activo ? <span className="etiqueta ok">Activo</span> : <span className="etiqueta cancelada">{p.rol ? 'Baja' : 'Pendiente'}</span>}</td>
                <td>{p.id !== perfil?.id && <button className="btn texto chico" onClick={() => setEditar(p)}>Editar</button>}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {nuevo && <NuevoUsuario esDirector={tieneRol(perfil, 'director')} onCerrar={(m) => { setNuevo(false); if (m) { setMsg(m); recargar(); } }} />}
      {editar && <EditarUsuario p={editar} esDirector={tieneRol(perfil, 'director')} onCerrar={(m) => { setEditar(null); if (m) { setMsg(m); recargar(); } }} />}
    </div>
  );
}

/** Puestos adicionales al principal: la persona ve las secciones y tiene los permisos de todos. */
function TambienCubre({ roles, principal, extra, onCambio }: { roles: Rol[]; principal: Rol | ''; extra: Rol[]; onCambio: (r: Rol[]) => void }) {
  return (
    <div className="campo" style={{ gridColumn: '1 / -1' }} role="group" aria-label="También cubre">
      <label>También cubre (opcional)</label>
      <div className="fila" style={{ gap: 14, flexWrap: 'wrap' }}>
        {roles.filter((r) => r !== principal).map((r) => (
          <label key={r} style={{ display: 'inline-flex', flexDirection: 'row', alignItems: 'center', gap: 6, whiteSpace: 'nowrap' }}>
            <input type="checkbox" style={{ width: 'auto' }} checked={extra.includes(r)} onChange={(e) => onCambio(e.target.checked ? [...extra, r] : extra.filter((x) => x !== r))} /> {ROL_TXT[r]}
          </label>
        ))}
      </div>
      <span className="muted">Verá las secciones de todos sus puestos. La app abre en la del principal; si uno es de dirección, ese queda como principal.</span>
    </div>
  );
}

/** Solo se manda p_roles_extra si hay algo que guardar: así el alta de un solo puesto no depende del script 34. */
const conExtra = (extra: Rol[], principal: Rol, antes: Rol[] = []) => {
  const e = extra.filter((r) => r !== principal);
  return e.length || antes.length ? { p_roles_extra: e } : {};
};

function EditarUsuario({ p, esDirector, onCerrar }: { p: Perfil; esDirector: boolean; onCerrar: (m?: string) => void }) {
  const [nombre, setNombre] = useState(p.nombre);
  const [rol, setRol] = useState<Rol | ''>(p.rol ?? '');
  const [extra, setExtra] = useState<Rol[]>(p.roles_extra ?? []);
  const [activo, setActivo] = useState(p.activo || !p.rol);
  const [motivo, setMotivo] = useState('');
  const [error, setError] = useState('');
  const roles = esDirector ? ROLES : ROLES.filter((r) => r !== 'director' && r !== 'gerente_comercial');
  async function guardar() {
    if (!rol) { setError('Elige el puesto.'); return; }
    const { error: e } = await supabase.rpc('admin_guardar_usuario', { p_id: p.id, p_nombre: nombre, p_rol: rol, p_activo: activo, p_motivo: motivo, ...conExtra(extra, rol, p.roles_extra) });
    if (e) setError(mensajeError(e)); else onCerrar('Usuario guardado.');
  }
  return (
    <Modal titulo={`Usuario ${p.usuario}`} onCerrar={() => onCerrar()}>
      <div className="rejilla-2">
        <div className="campo"><label>Nombre</label><input value={nombre} onChange={(e) => setNombre(e.target.value)} /></div>
        <div className="campo"><label htmlFor="eu-rol">Puesto principal</label>
          <select id="eu-rol" value={rol} onChange={(e) => setRol(e.target.value as Rol)}><option value="">—</option>{roles.map((r) => <option key={r} value={r}>{ROL_TXT[r]}</option>)}</select>
        </div>
        <TambienCubre roles={roles} principal={rol} extra={extra} onCambio={setExtra} />
        <label className="fila" style={{ gap: 6 }}><input type="checkbox" checked={activo} onChange={(e) => setActivo(e.target.checked)} /> Activo</label>
        <div className="campo" style={{ gridColumn: '1 / -1' }}><label>Motivo (bitácora) *</label><input value={motivo} onChange={(e) => setMotivo(e.target.value)} /></div>
      </div>
      {error && <div className="errores">{error}</div>}
      <div className="fila" style={{ justifyContent: 'flex-end', marginTop: 12 }}><button className="btn sec" onClick={() => onCerrar()}>Cancelar</button><button className="btn" onClick={guardar} disabled={!motivo.trim()}>Guardar</button></div>
    </Modal>
  );
}

function generarPassword() {
  const letras = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789';
  const r = new Uint32Array(10);
  crypto.getRandomValues(r);
  return Array.from(r, (n) => letras[n % letras.length]).join('');
}


function NuevoUsuario({ esDirector, onCerrar }: { esDirector: boolean; onCerrar: (m?: string) => void }) {
  const [nombre, setNombre] = useState('');
  const [correo, setCorreo] = useState('');
  const [rol, setRol] = useState<Rol | ''>('');
  const [extra, setExtra] = useState<Rol[]>([]);
  const [password, setPassword] = useState(generarPassword);
  const [motivo, setMotivo] = useState('');
  const [error, setError] = useState('');
  const [guardando, setGuardando] = useState(false);
  const [listo, setListo] = useState<{ correo: string; password: string } | null>(null);
  // El director ya está registrado: en altas nuevas no se ofrece. El director sí da de alta gerentes comerciales (hay varios).
  const roles = ROLES.filter((r) => r !== 'director' && (esDirector || r !== 'gerente_comercial'));

  async function guardar() {
    setError('');
    if (!nombre.trim()) { setError('Escribe el nombre.'); return; }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(correo.trim())) { setError('Correo inválido.'); return; }
    if (!rol) { setError('Elige el puesto.'); return; }
    if (password.length < 8) { setError('La contraseña temporal debe tener al menos 8 caracteres.'); return; }
    setGuardando(true);
    const { data, error: ef } = await supabase.functions.invoke('crear-usuario', { body: { correo: correo.trim(), password, nombre: nombre.trim() } });
    if (ef || !data?.id) { setError(ef ? await errorFuncion(ef, 'crear-usuario') : (data?.error ?? 'No se pudo crear la cuenta.')); setGuardando(false); return; }
    const { error: e } = await supabase.rpc('admin_guardar_usuario', { p_id: data.id, p_nombre: nombre.trim(), p_rol: rol, p_activo: true, p_motivo: motivo, ...conExtra(extra, rol) });
    setGuardando(false);
    if (e) { setError(`La cuenta se creó, pero falta asignar el puesto: ${mensajeError(e)}. Búscala en la lista como pendiente y edítala.`); return; }
    setListo({ correo: data.correo ?? correo.trim(), password });
  }

  if (listo) {
    return (
      <Modal titulo="Usuario creado" onCerrar={() => onCerrar(`Usuario ${listo.correo} creado.`)}>
        <p>Comparte estos datos con la persona. Al entrar, que cambie su contraseña en el menú › «Cambiar contraseña».</p>
        <div className="tarjeta"><div>Correo: <b>{listo.correo}</b></div><div>Contraseña temporal: <b style={{ fontFamily: "monospace" }}>{listo.password}</b></div></div>
        <div className="fila" style={{ justifyContent: 'flex-end', marginTop: 12 }}>
          <button className="btn sec" onClick={() => navigator.clipboard?.writeText(`Correo: ${listo.correo}\nContraseña temporal: ${listo.password}\nEntra en ${window.location.origin}`)}>Copiar</button>
          <button className="btn" onClick={() => onCerrar(`Usuario ${listo.correo} creado.`)}>Listo</button>
        </div>
      </Modal>
    );
  }

  return (
    <Modal titulo="Nuevo usuario" onCerrar={() => onCerrar()}>
      <div className="rejilla-2">
        <div className="campo"><label htmlFor="nu-nombre">Nombre *</label><input id="nu-nombre" value={nombre} onChange={(e) => setNombre(e.target.value)} /></div>
        <div className="campo"><label htmlFor="nu-correo">Correo *</label><input id="nu-correo" type="email" value={correo} onChange={(e) => setCorreo(e.target.value)} /></div>
        <div className="campo"><label htmlFor="nu-rol">Puesto principal *</label>
          <select id="nu-rol" value={rol} onChange={(e) => setRol(e.target.value as Rol)}><option value="">—</option>{roles.map((r) => <option key={r} value={r}>{ROL_TXT[r]}</option>)}</select>
        </div>
        <div className="campo"><label htmlFor="nu-pass">Contraseña temporal *</label>
          <div className="fila" style={{ gap: 6 }}><input id="nu-pass" value={password} onChange={(e) => setPassword(e.target.value)} /><button type="button" className="btn texto chico" onClick={() => setPassword(generarPassword())}>Generar</button></div>
        </div>
        <TambienCubre roles={roles} principal={rol} extra={extra} onCambio={setExtra} />
        <div className="campo" style={{ gridColumn: '1 / -1' }}><label htmlFor="nu-motivo">Motivo (bitácora) *</label><input id="nu-motivo" value={motivo} onChange={(e) => setMotivo(e.target.value)} placeholder="Ej. ingreso de nuevo vendedor" /></div>
      </div>
      {error && <div className="errores">{error}</div>}
      <div className="fila" style={{ justifyContent: 'flex-end', marginTop: 12 }}><button className="btn sec" onClick={() => onCerrar()}>Cancelar</button><button className="btn" onClick={guardar} disabled={!motivo.trim() || guardando}>{guardando ? 'Creando…' : 'Crear usuario'}</button></div>
    </Modal>
  );
}
