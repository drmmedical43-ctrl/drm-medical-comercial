import { useState } from 'react';
import { supabase, mensajeError } from '../lib/supabase';
import Modal from './Modal';

/** Cambiar la contraseña con la sesión abierta (también al entrar desde el correo de «Olvidé mi contraseña»). */
export default function CambiarContrasena({ titulo = 'Cambiar contraseña', obligatorio = false, onCerrar }: { titulo?: string; obligatorio?: boolean; onCerrar: (cambiada: boolean) => void }) {
  const [p1, setP1] = useState(''); const [p2, setP2] = useState('');
  const [error, setError] = useState(''); const [guardando, setGuardando] = useState(false);
  async function guardar() {
    setError('');
    if (p1.length < 8) { setError('Usa al menos 8 caracteres.'); return; }
    if (p1 !== p2) { setError('Las dos contraseñas no coinciden.'); return; }
    setGuardando(true);
    const { error: e } = await supabase.auth.updateUser({ password: p1 });
    setGuardando(false);
    if (e) { setError(/different|same/i.test(e.message) ? 'La nueva contraseña debe ser distinta de la anterior.' : mensajeError(e)); return; }
    onCerrar(true);
  }
  return (
    <Modal titulo={titulo} onCerrar={() => { if (!obligatorio) onCerrar(false); }}>
      {obligatorio && <p className="muted" style={{ marginTop: 0 }}>Entraste con el enlace del correo. Crea tu contraseña para entrar después con tu correo y contraseña.</p>}
      <div className="campo" style={{ marginBottom: 10 }}><label htmlFor="cc-1">Nueva contraseña</label>
        <input id="cc-1" type="password" autoComplete="new-password" value={p1} onChange={(e) => setP1(e.target.value)} /></div>
      <div className="campo"><label htmlFor="cc-2">Repite la contraseña</label>
        <input id="cc-2" type="password" autoComplete="new-password" value={p2} onChange={(e) => setP2(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && guardar()} /></div>
      {error && <div className="errores">{error}</div>}
      <div className="fila" style={{ justifyContent: 'flex-end', marginTop: 12 }}>
        {!obligatorio && <button className="btn sec" onClick={() => onCerrar(false)}>Cancelar</button>}
        <button className="btn" disabled={guardando} onClick={guardar}>{guardando ? 'Guardando…' : 'Guardar contraseña'}</button>
      </div>
    </Modal>
  );
}
