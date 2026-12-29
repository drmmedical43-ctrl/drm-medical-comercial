import { useState } from 'react';
import { supabase, mensajeError } from '../lib/supabase';
import { celularValido } from '../lib/rfc';
import type { Cliente } from '../lib/types';

/** Advertencia de cliente o prospecto guardado sin celular (script 37), con el campo para agregarlo ahí mismo. */
export default function AgregarCelular({ cliente, onGuardado }: { cliente: Cliente; onGuardado?: (c: Cliente) => void }) {
  const [tel, setTel] = useState('');
  const [error, setError] = useState('');
  const [guardando, setGuardando] = useState(false);
  async function guardar() {
    if (!celularValido(tel)) { setError('El celular debe tener 10 dígitos.'); return; }
    setError(''); setGuardando(true);
    const { data, error: e } = await supabase.from('clientes').update({ telefono: tel.trim() }).eq('id', cliente.id).select().single();
    setGuardando(false);
    if (e) { setError(mensajeError(e)); return; }
    onGuardado?.(data as Cliente);
  }
  return (
    <div className="aviso" data-testid="falta-celular">
      <b>⚠ Falta el celular.</b> Debes registrarlo para hacer cotizaciones y solicitudes.
      {onGuardado && (
        <div className="fila" style={{ marginTop: 8 }}>
          <input className="caja" style={{ maxWidth: 200 }} inputMode="tel" placeholder="10 dígitos" aria-label={`Celular de ${cliente.nombre}`} value={tel} onChange={(e) => setTel(e.target.value)} />
          <button type="button" className="btn chico" disabled={guardando || !tel.trim()} onClick={guardar}>{guardando ? 'Guardando…' : 'Guardar celular'}</button>
        </div>
      )}
      {error && <div className="errores">{error}</div>}
    </div>
  );
}
