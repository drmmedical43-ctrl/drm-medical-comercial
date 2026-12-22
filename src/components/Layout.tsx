import { useState } from 'react';
import { NavLink, Outlet, useLocation } from 'react-router-dom';
import { useAuth } from '../lib/auth';
import { menuPara, puestosDe } from '../lib/permisos';
import { ROL_TXT, fechaHora } from '../lib/format';
import { supabase, mensajeError } from '../lib/supabase';
import { q, useCarga } from '../lib/datos';
import CambiarContrasena from './CambiarContrasena';

export default function Layout() {
  const { perfil, salir, recuperando, terminarRecuperacion } = useAuth();
  const [abierto, setAbierto] = useState(false);
  const [cambiarPass, setCambiarPass] = useState(false);
  const [passMsg, setPassMsg] = useState('');
  const loc = useLocation();
  if (!perfil?.rol) return null;
  const menu = menuPara(perfil);
  const actual = menu.find((m) => loc.pathname.startsWith(m.ruta));

  return (
    <div className="app">
      <aside className={`menu-lateral ${abierto ? 'abierto' : ''}`}>
        <div className="logo-caja"><img src="/logo-drm.png" alt="DRM Medical" /></div>
        <nav>
          {menu.map((m) => (
            <NavLink key={m.ruta} to={m.ruta} className={({ isActive }) => (isActive ? 'activo' : '')} onClick={() => setAbierto(false)}>
              <span aria-hidden>{m.icono}</span>{m.texto}{m.fase && <span className="fase">F{m.fase}</span>}
            </NavLink>
          ))}
        </nav>
        <div className="pie">
          <div><b>{perfil.nombre || perfil.usuario}</b></div>
          <div style={{ opacity: .8 }}>{puestosDe(perfil).map((r) => ROL_TXT[r]).join(' · ')}</div>
          <button className="btn sec chico" onClick={() => setCambiarPass(true)}>Cambiar contraseña</button>
          <button className="btn sec chico" onClick={salir}>Cerrar sesión</button>
        </div>
      </aside>
      <div className={`velo ${abierto ? 'visible' : ''}`} onClick={() => setAbierto(false)} />
      <main className="contenido">
        <div className="barra-sup">
          <div className="barra-movil">
            <button className="btn marino chico" onClick={() => setAbierto(true)}>☰ Menú</button>
            <img src="/logo-drm.png" alt="DRM Medical" />
          </div>
          <span className="titulo solo-escritorio" style={{ margin: 0 }}>{actual?.texto}</span>
          <div className="espacio" />
        </div>
        <div className="pagina">{passMsg && <div className="exito">{passMsg}</div>}<Avisos /><Outlet /></div>
        {(cambiarPass || recuperando) && <CambiarContrasena obligatorio={recuperando} titulo={recuperando ? 'Crea tu contraseña nueva' : 'Cambiar contraseña'}
          onCerrar={(ok) => {
            setCambiarPass(false);
            if (ok) { terminarRecuperacion(); setPassMsg('Contraseña guardada. La próxima vez entra con tu correo y esta contraseña.'); if (window.location.hash) history.replaceState(null, '', window.location.pathname); }
          }} />}
      </main>
    </div>
  );
}

interface Aviso { id: number; tipo: string; titulo: string; mensaje: string; creado_en: string }

/** Banner de avisos para mi puesto (p. ej. una renta que regresó incompleta). «Atendido» lo quita para todo el puesto. */
function Avisos() {
  const { perfil } = useAuth();
  const loc = useLocation();
  const [error, setError] = useState('');
  const { datos, recargar } = useCarga(() => q<Aviso[]>(supabase.from('avisos').select('id, tipo, titulo, mensaje, creado_en').is('atendido_en', null).order('creado_en', { ascending: false })), [loc.pathname]);
  if (!datos?.length) return null;
  async function atender(a: Aviso) {
    setError('');
    const { error: e } = await supabase.from('avisos').update({ atendido_por: perfil?.id, atendido_en: new Date().toISOString() }).eq('id', a.id);
    if (e) setError(mensajeError(e)); else recargar();
  }
  return (
    <div className="avisos-banner" role="region" aria-label="Avisos">
      {error && <div className="errores">{error}</div>}
      {datos.map((a) => (
        <div key={a.id} className="alerta-caja roja">
          <div><b>⚠ {a.titulo}</b><div>{a.mensaje}</div><div className="muted">{fechaHora(a.creado_en)}</div></div>
          <button className="btn sec chico" onClick={() => atender(a)}>Atendido</button>
        </div>
      ))}
    </div>
  );
}
