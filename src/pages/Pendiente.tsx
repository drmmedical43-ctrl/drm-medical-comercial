import type { ItemMenu } from '../lib/permisos';

/** Pantalla que aún no se construye: se indica en qué fase llega (no se inventa contenido). */
export default function Pendiente({ item }: { item: ItemMenu }) {
  return (
    <div className="tarjeta">
      <h1>{item.icono} {item.texto}</h1>
      <p className="muted">Esta pantalla se construye en la <b>Fase {item.fase}</b> del plan v12.</p>
    </div>
  );
}
