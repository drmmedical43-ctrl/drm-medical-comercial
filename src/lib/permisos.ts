import type { Perfil, Rol } from './types';

type ConPuestos = Pick<Perfil, 'rol' | 'puestos'> | null | undefined;

/** Todos los puestos de la persona, el principal primero. */
export const puestosDe = (p: ConPuestos): Rol[] => (p?.puestos?.length ? p.puestos : p?.rol ? [p.rol] : []);

/** ¿Tiene alguno de estos puestos? Igual que tiene_rol() en la base: cuentan el principal y los adicionales. */
export const tieneRol = (p: ConPuestos, ...roles: Rol[]) => puestosDe(p).some((r) => roles.includes(r));

export interface ItemMenu { ruta: string; texto: string; icono: string; roles: Rol[]; fase?: number }

const DIR: Rol[] = ['director', 'gerente_comercial'];

/** fase = número de fase en que se construye la pantalla (si aún no está lista se muestra como pendiente). */
export const MENU: ItemMenu[] = [
  { ruta: '/checklist', texto: 'Checklist del día', icono: '✅', roles: ['vendedor', ...DIR, 'almacen', 'entrega', 'cobranza'] },
  { ruta: '/rendimiento', texto: 'Rendimiento', icono: '📈', roles: ['vendedor', ...DIR] },
  { ruta: '/clientes', texto: 'Clientes', icono: '🏥', roles: ['vendedor', ...DIR, 'cobranza'] },
  { ruta: '/catalogo', texto: 'Catálogo', icono: '📦', roles: ['vendedor', ...DIR, 'almacen'] },
  { ruta: '/cotizaciones', texto: 'Cotizaciones', icono: '📝', roles: ['vendedor', ...DIR] },
  { ruta: '/solicitudes', texto: 'Solicitudes', icono: '📄', roles: ['vendedor', ...DIR] },
  { ruta: '/procedimientos', texto: 'Procedimientos', icono: '🩺', roles: ['vendedor', ...DIR, 'almacen', 'cobranza'] },
  { ruta: '/facturas', texto: 'Facturas y remisiones', icono: '🧾', roles: ['vendedor', ...DIR, 'cobranza'] },
  { ruta: '/almacen', texto: 'Almacén', icono: '🏬', roles: ['almacen', ...DIR] },
  { ruta: '/envios', texto: 'Envíos', icono: '🚚', roles: ['vendedor', ...DIR, 'almacen', 'entrega'] },
  { ruta: '/flujo', texto: 'Flujo de trabajo', icono: '🔔', roles: ['vendedor', ...DIR, 'cobranza'] },
  { ruta: '/cobranza', texto: 'Cobranza', icono: '💰', roles: [...DIR, 'cobranza'] },
  { ruta: '/renta', texto: 'Renta de equipo', icono: '🗼', roles: ['vendedor', ...DIR, 'almacen', 'entrega'] },
  { ruta: '/usuarios', texto: 'Usuarios', icono: '👥', roles: DIR },
];

/** Suma las secciones de todos los puestos de la persona. */
export const menuPara = (p: ConPuestos): ItemMenu[] => MENU.filter((m) => tieneRol(p, ...m.roles));

/** Cada puesto principal abre en su pantalla de trabajo; si su checklist del día tiene puntos sin marcar, abre primero en la checklist. */
export const INICIO: Record<Rol, string> = {
  vendedor: '/rendimiento', director: '/rendimiento', gerente_comercial: '/rendimiento',
  almacen: '/almacen', entrega: '/envios', cobranza: '/cobranza',
};

/** Deciden créditos, dan la autorización especial (R3), restructuran y usan «Re-utilizar». gerente_comercial no. */
export const decideCredito = (p: ConPuestos) => tieneRol(p, 'director', 'cobranza');

export const esDireccion = (p: ConPuestos) => tieneRol(p, 'director', 'gerente_comercial');
