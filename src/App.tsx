import { Navigate, Route, Routes } from 'react-router-dom';
import { useAuth } from './lib/auth';
import { INICIO, MENU, menuPara } from './lib/permisos';
import Layout from './components/Layout';
import Login from './pages/Login';
import Clientes from './pages/Clientes';
import Catalogo from './pages/Catalogo';
import Cotizaciones from './pages/Cotizaciones';
import Usuarios from './pages/Usuarios';
import Pendiente from './pages/Pendiente';
import Solicitudes, { Procedimientos } from './pages/Solicitudes';
import Facturas from './pages/Facturas';
import Almacen from './pages/Almacen';
import Envios from './pages/Envios';
import Cobranza from './pages/Cobranza';
import FlujoTrabajo from './pages/FlujoTrabajo';
import Rendimiento from './pages/Rendimiento';
import Renta from './pages/Renta';
import Checklist, { cargarMiChecklist } from './pages/Checklist';
import { useEffect, useState } from 'react';
import type { Rol } from './lib/types';

const PAGINAS: Record<string, JSX.Element> = {
  '/clientes': <Clientes />, '/catalogo': <Catalogo />, '/cotizaciones': <Cotizaciones />, '/usuarios': <Usuarios />,
  '/solicitudes': <Solicitudes />, '/procedimientos': <Procedimientos />, '/facturas': <Facturas />, '/almacen': <Almacen />, '/envios': <Envios />,
  '/cobranza': <Cobranza />, '/flujo': <FlujoTrabajo />, '/rendimiento': <Rendimiento />,
  '/renta': <Renta />, '/checklist': <Checklist />,
};

export default function App() {
  const { perfil, cargando } = useAuth();
  if (cargando) return <div className="cargando">Cargando…</div>;
  if (!perfil?.rol) return <Login />;
  const menu = menuPara(perfil.rol);
  return (
    <Routes>
      <Route element={<Layout />}>
        {menu.map((m) => (
          <Route key={m.ruta} path={m.ruta + '/*'}
            element={m.fase ? <Pendiente item={MENU.find((x) => x.ruta === m.ruta)!} /> : PAGINAS[m.ruta]} />
        ))}
        {/* Cada puesto abre en su pantalla de trabajo */}
        <Route path="/" element={<Inicio rol={perfil.rol} />} />
        <Route path="*" element={<Navigate to={INICIO[perfil.rol]} replace />} />
      </Route>
    </Routes>
  );
}

/** Al abrir la app: si la checklist del día tiene puntos sin marcar, va primero a la checklist. */
function Inicio({ rol }: { rol: Rol }) {
  const [destino, setDestino] = useState<string | null>(null);
  useEffect(() => {
    cargarMiChecklist()
      .then((m) => setDestino(m.some((x) => x.hecho === null) ? '/checklist' : INICIO[rol]))
      .catch(() => setDestino(INICIO[rol]));
  }, [rol]);
  return destino ? <Navigate to={destino} replace /> : <div className="cargando">Cargando…</div>;
}
