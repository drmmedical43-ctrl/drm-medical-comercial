import { useState } from 'react';
import { supabase, mensajeError } from '../lib/supabase';
import { useAuth } from '../lib/auth';
import { cargarPerfiles, useCarga } from '../lib/datos';
import { ROL_TXT } from '../lib/format';
import type { Perfil, Rol } from '../lib/types';
import Modal from '../components/Modal';

const ROLES: Rol[] = ['vendedor', 'almacen', 'entrega', 'cobranza', 'gerente_comercial', 'director'];

/**
 * Alta / baja de usuarios. La cuenta se crea en Supabase › Authentication › Add user (sin clave secreta en la app);
 * aquí se le asigna nombre y puesto y se activa. Todo queda en bitácora con motivo.
 */
export default function Usuarios() {
  const { perfil } = useAuth();
  const { datos, recargar } = useCarga(cargarPerfiles);
  const [editar, setEditar] = useState<Perfil | null>(null);
  const [msg, setMsg] = useState('');
  if (!datos) return <div className="cargando">Cargando usuarios…</div>;
  const pendientes = datos.filter((p) => !p.activo && !p.rol);

  return (
    <div>
      <h1>Usuarios</h1>
      <p className="muted">Para dar de alta: crea la cuenta en Supabase › Authentication › Add user (correo y contraseña). Aparece aquí como pendiente; asígnale puesto y actívala. Los usuarios no se borran: se dan de baja.</p>
      {msg && <div className="exito">{msg}</div>}
      {pendientes.length > 0 && <div className="aviso">{pendientes.length} usuario(s) pendientes de activar.</div>}
      <div className="tarjeta tabla-caja">
        <table className="tabla">
          <thead><tr><th>Nombre</th><th>Usuario</th><th>Puesto</th><th>Estado</th><th /></tr></thead>
          <tbody>
            {datos.map((p) => (
              <tr key={p.id}>
                <td><b>{p.nombre || '—'}</b></td><td>{p.usuario}</td><td>{p.rol ? ROL_TXT[p.rol] : <span className="muted">sin puesto</span>}</td>
                <td>{p.activo ? <span className="etiqueta ok">Activo</span> : <span className="etiqueta cancelada">{p.rol ? 'Baja' : 'Pendiente'}</span>}</td>
                <td>{p.id !== perfil?.id && <button className="btn texto chico" onClick={() => setEditar(p)}>Editar</button>}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {editar && <EditarUsuario p={editar} esDirector={perfil?.rol === 'director'} onCerrar={(m) => { setEditar(null); if (m) { setMsg(m); recargar(); } }} />}
    </div>
  );
}

function EditarUsuario({ p, esDirector, onCerrar }: { p: Perfil; esDirector: boolean; onCerrar: (m?: string) => void }) {
  const [nombre, setNombre] = useState(p.nombre);
  const [rol, setRol] = useState<Rol | ''>(p.rol ?? '');
  const [activo, setActivo] = useState(p.activo || !p.rol);
  const [motivo, setMotivo] = useState('');
  const [error, setError] = useState('');
  const roles = esDirector ? ROLES : ROLES.filter((r) => r !== 'director' && r !== 'gerente_comercial');
  async function guardar() {
    if (!rol) { setError('Elige el puesto.'); return; }
    const { error: e } = await supabase.rpc('admin_guardar_usuario', { p_id: p.id, p_nombre: nombre, p_rol: rol, p_activo: activo, p_motivo: motivo });
    if (e) setError(mensajeError(e)); else onCerrar('Usuario guardado.');
  }
  return (
    <Modal titulo={`Usuario ${p.usuario}`} onCerrar={() => onCerrar()}>
      <div className="rejilla-2">
        <div className="campo"><label>Nombre</label><input value={nombre} onChange={(e) => setNombre(e.target.value)} /></div>
        <div className="campo"><label>Puesto</label>
          <select value={rol} onChange={(e) => setRol(e.target.value as Rol)}><option value="">—</option>{roles.map((r) => <option key={r} value={r}>{ROL_TXT[r]}</option>)}</select>
        </div>
        <label className="fila" style={{ gap: 6 }}><input type="checkbox" checked={activo} onChange={(e) => setActivo(e.target.checked)} /> Activo</label>
        <div className="campo" style={{ gridColumn: '1 / -1' }}><label>Motivo (bitácora) *</label><input value={motivo} onChange={(e) => setMotivo(e.target.value)} /></div>
      </div>
      {error && <div className="errores">{error}</div>}
      <div className="fila" style={{ justifyContent: 'flex-end', marginTop: 12 }}><button className="btn sec" onClick={() => onCerrar()}>Cancelar</button><button className="btn" onClick={guardar} disabled={!motivo.trim()}>Guardar</button></div>
    </Modal>
  );
}
