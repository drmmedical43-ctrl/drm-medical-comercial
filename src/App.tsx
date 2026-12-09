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

const PAGINAS: Record<string, JSX.Element> = {
  '/clientes': <Clientes />, '/catalogo': <Catalogo />, '/cotizaciones': <Cotizaciones />, '/usuarios': <Usuarios />,
  '/solicitudes': <Solicitudes />, '/procedimientos': <Procedimientos />, '/facturas': <Facturas />, '/almacen': <Almacen />, '/envios': <Envios />,
  '/cobranza': <Cobranza />, '/flujo': <FlujoTrabajo />, '/rendimiento': <Rendimiento />,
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
        <Route path="*" element={<Navigate to={INICIO[perfil.rol]} replace />} />
      </Route>
    </Routes>
  );
}
