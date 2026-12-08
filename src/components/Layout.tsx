import { useState } from 'react';
import { NavLink, Outlet, useLocation } from 'react-router-dom';
import { useAuth } from '../lib/auth';
import { menuPara } from '../lib/permisos';
import { ROL_TXT } from '../lib/format';

export default function Layout() {
  const { perfil, salir } = useAuth();
  const [abierto, setAbierto] = useState(false);
  const loc = useLocation();
  if (!perfil?.rol) return null;
  const menu = menuPara(perfil.rol);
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
          <div style={{ opacity: .8 }}>{ROL_TXT[perfil.rol]}</div>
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
        <div className="pagina"><Outlet /></div>
      </main>
    </div>
  );
}
