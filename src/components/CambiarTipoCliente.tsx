import { useState } from 'react';
import { supabase, mensajeError } from '../lib/supabase';
import { useAuth } from '../lib/auth';
import { esDireccion } from '../lib/permisos';
import { fechaHora } from '../lib/format';
import type { CambioTipoCliente, Cliente } from '../lib/types';

/**
 * «Pasar a prospectos» / «Pasar a clientes» dentro de «Editar datos», para corregir una captura en la lista equivocada.
 * La vendedora lo pide y lo confirma gerente_comercial (o el director); si lo hace dirección, se aplica al momento.
 */
export default function CambiarTipoCliente({ c, cambios, onCambio }: { c: Cliente; cambios: CambioTipoCliente[]; onCambio: (k: CambioTipoCliente) => void }) {
  const { perfil } = useAuth();
  const dir = esDireccion(perfil);
  const [abierto, setAbierto] = useState(false);
  const [motivo, setMotivo] = useState('');
  const [error, setError] = useState('');
  const [listo, setListo] = useState('');
  const [trabajando, setTrabajando] = useState(false);
  const destino = c.prospecto ? 'clientes' : 'prospectos';
  const pendiente = cambios.find((k) => k.estado === 'pendiente');
  const ultimo = cambios[0];   // vienen del más nuevo al más viejo
  const rechazo = ultimo?.estado === 'rechazado' && ultimo.a_prospecto === !c.prospecto ? ultimo : undefined;

  async function pedir() {
    setError(''); setTrabajando(true);
    const { data, error: e } = await supabase.rpc('solicitar_cambio_tipo_cliente', { p_cliente: c.id, p_a_prospecto: !c.prospecto, p_motivo: motivo });
    setTrabajando(false);
    if (e) { setError(mensajeError(e)); return; }
    const k = data as CambioTipoCliente;
    setAbierto(false); setMotivo('');
    setListo(k.estado === 'aprobado' ? `Listo: ya está en ${destino}.` : '');
    onCambio(k);
  }
  async function retirar(k: CambioTipoCliente) {
    setError(''); setTrabajando(true);
    const { error: e } = await supabase.rpc('retirar_cambio_tipo_cliente', { p_cambio: k.id });
    setTrabajando(false);
    if (e) { setError(mensajeError(e)); return; }
    onCambio({ ...k, estado: 'retirado' });
  }

  return (
    <div className="tarjeta celeste" style={{ marginBottom: 12 }} data-testid="cambiar-tipo">
      <div className="fila entre">
        <span>Está en <b>{c.prospecto ? 'Prospectos' : 'Clientes'}</b></span>
        {!pendiente && !abierto && <button type="button" className="btn sec chico" onClick={() => { setListo(''); setAbierto(true); }}>⇄ Pasar a {destino}</button>}
      </div>
      {listo && <div className="exito">{listo}</div>}
      {pendiente && (
        <div className="aviso" style={{ marginBottom: 0 }}>
          ⏳ Se pidió pasarlo a <b>{pendiente.a_prospecto ? 'prospectos' : 'clientes'}</b> ({fechaHora(pendiente.solicitado_en)}): «{pendiente.motivo}». Falta que lo confirme el gerente{dir ? ' o el director, en Flujo de trabajo' : ''}.
          {pendiente.solicitado_por === perfil?.id && <button type="button" className="btn texto chico" disabled={trabajando} onClick={() => retirar(pendiente)}>Retirar petición</button>}
        </div>
      )}
      {!pendiente && rechazo && !abierto && <div className="aviso" style={{ marginBottom: 0 }}>No se aceptó pasarlo a {destino}: «{rechazo.nota}»</div>}
      {abierto && !pendiente && (
        <div style={{ marginTop: 8 }}>
          <p style={{ margin: '0 0 8px' }}>¿Pasar a <b>{c.nombre}</b> a <b>{destino}</b>? {dir ? 'Se aplica en este momento.' : 'El gerente lo confirma antes de que se mueva.'}</p>
          <div className="campo"><label htmlFor="ct-motivo">Motivo *</label>
            <input id="ct-motivo" value={motivo} onChange={(e) => setMotivo(e.target.value)} placeholder={c.prospecto ? 'Ej. ya nos compraba antes' : 'Ej. lo capturé en la lista equivocada'}
              onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); if (motivo.trim() && !trabajando) pedir(); } }} /></div>
          <div className="fila" style={{ justifyContent: 'flex-end', marginTop: 8 }}>
            <button type="button" className="btn texto chico" onClick={() => { setAbierto(false); setError(''); }}>No cambiar</button>
            <button type="button" className="btn chico" disabled={!motivo.trim() || trabajando} onClick={pedir}>{dir ? `Sí, pasar a ${destino}` : 'Pedir confirmación al gerente'}</button>
          </div>
        </div>
      )}
      {error && <div className="errores">{error}</div>}
    </div>
  );
}
