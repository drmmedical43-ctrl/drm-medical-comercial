import { useState } from 'react';
import { supabase, mensajeError } from '../lib/supabase';
import { validaCliente, validaRFC } from '../lib/rfc';
import type { CambioTipoCliente, Cliente, TipoCliente, TipoPersona } from '../lib/types';
import CambiarTipoCliente from './CambiarTipoCliente';

export const TIPO_CLIENTE: Record<TipoCliente, string> = { clinica: 'Clínica u hospital', persona: 'Persona física' };
const PUESTOS = ['RH', 'Doctor(a)', 'Dueño(a)', 'Ventas'];

/**
 * Alta / edición de cliente. Regla RFC 2026-12-08: RFC y dirección fiscal solo son
 * obligatorios para factura o financiamiento; un cliente de contado se registra sin ellos.
 */
export default function ClienteForm({ inicial, cambios, onCambioTipo, onGuardado, onCancelar }: {
  inicial?: Cliente; onGuardado: (c: Cliente) => void; onCancelar: () => void;
  /** Peticiones de este cliente para pasar entre clientes y prospectos, y qué hacer cuando se pide o se aplica una. */
  cambios?: CambioTipoCliente[]; onCambioTipo?: (k: CambioTipoCliente) => void;
}) {
  const [f, setF] = useState({
    nombre: inicial?.nombre ?? '', tipo_persona: (inicial?.tipo_persona ?? '') as TipoPersona | '', telefono: inicial?.telefono ?? '',
    correo: inicial?.correo ?? '', direccion: inicial?.direccion ?? '', rfc: inicial?.rfc ?? '', direccion_fiscal: inicial?.direccion_fiscal ?? '',
  });
  const [tipoCli, setTipoCli] = useState<TipoCliente | ''>(inicial?.tipo_cliente ?? '');
  const puestoIni = inicial?.contacto_puesto ?? '';
  const [contacto, setContacto] = useState({
    nombre: inicial?.contacto_nombre ?? '', puesto: puestoIni && !PUESTOS.includes(puestoIni) ? 'Otro' : puestoIni,
    otro: PUESTOS.includes(puestoIni) ? '' : puestoIni,
  });
  const [sinCel, setSinCel] = useState(!!inicial && !inicial.telefono);
  const [errores, setErrores] = useState<string[]>([]);
  const [yaEra, setYaEra] = useState<'' | 'nuevo' | 'cartera'>('');
  const [fiscal, setFiscal] = useState(!!(inicial?.rfc || inicial?.direccion_fiscal));
  const [guardando, setGuardando] = useState(false);
  const [hist, setHist] = useState({ compras: inicial?.compras_previas?.toString() ?? '', monto: inicial?.monto_facturado_previo?.toString() ?? '' });
  const pideHist = inicial ? inicial.prospecto === false : yaEra === 'cartera';
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => setF({ ...f, [k]: e.target.value });

  function elegirTipo(t: TipoCliente) {
    setTipoCli(t);
    // Persona física ya define su tipo fiscal (PF); una clínica puede facturar como PF o PM, así que se elige abajo.
    if (t === 'persona') setF({ ...f, tipo_persona: 'PF' });
    else if (tipoCli === 'persona') setF({ ...f, tipo_persona: inicial?.tipo_persona ?? '' });
  }

  async function guardar(e: React.FormEvent) {
    e.preventDefault();
    const errs = validaCliente({ ...f, sin_celular: sinCel });
    const puesto = (contacto.puesto === 'Otro' ? contacto.otro : contacto.puesto).trim();
    if (tipoCli === 'clinica' && !contacto.nombre.trim()) errs.push('Falta el nombre de tu contacto en la clínica u hospital.');
    if (tipoCli === 'clinica' && !puesto) errs.push('Falta el puesto de tu contacto.');
    if (!inicial && !tipoCli) errs.unshift('Indica si es clínica u hospital, o persona física.');
    const compras = hist.compras.trim() === '' ? null : Number(hist.compras);
    const monto = hist.monto.trim() === '' ? null : Number(hist.monto.replace(/[$,\s]/g, ''));
    if (pideHist && compras !== null && (!Number.isInteger(compras) || compras < 0)) errs.push('Veces que ha comprado: un número entero de 0 o más.');
    if (pideHist && monto !== null && (!Number.isFinite(monto) || monto < 0)) errs.push('Monto facturado: un número de 0 o más.');
    if (!inicial && !yaEra) errs.unshift('Indica si es un cliente nuevo (prospecto) o uno que ya tenías.');
    setErrores(errs);
    if (errs.length) return;
    setGuardando(true);
    const rfc = f.rfc.trim().toUpperCase() || null;
    if (rfc && rfc !== inicial?.rfc) {
      const { data: ya } = await supabase.rpc('buscar_cliente_rfc', { p_rfc: rfc });
      const c = (ya as { id: number; nombre: string; es_mio: boolean; vendedor: string | null }[] | null)?.[0];
      if (c) {
        setGuardando(false);
        if (c.es_mio && !inicial) {
          const { data } = await supabase.from('clientes').select('*').eq('id', c.id).single();
          setErrores([`Ya existe «${c.nombre}» con ese RFC. Se seleccionó.`]);
          if (data) onGuardado(data as Cliente);
        } else {
          setErrores([`Ese RFC ya está registrado como «${c.nombre}»${c.vendedor ? ` (cliente de ${c.vendedor})` : ''}. Pide a dirección que te lo asigne en lugar de darlo de alta otra vez.`]);
        }
        return;
      }
    }
    const fila = {
      nombre: f.nombre.trim(), tipo_persona: f.tipo_persona || null, telefono: sinCel ? null : f.telefono.trim(), correo: f.correo.trim() || null,
      tipo_cliente: tipoCli || null, contacto_nombre: tipoCli === 'clinica' ? contacto.nombre.trim() : null, contacto_puesto: tipoCli === 'clinica' ? puesto : null,
      direccion: f.direccion.trim(), rfc, direccion_fiscal: f.direccion_fiscal.trim() || null,
    };
    const r = inicial
      ? await supabase.from('clientes').update(fila).eq('id', inicial.id).select().single()
      : await supabase.from('clientes').insert(fila).select().single();
    if (r.error) { setGuardando(false); setErrores([mensajeError(r.error)]); return; }
    let c = r.data as Cliente;
    if (!inicial && yaEra === 'cartera') {
      const m = await supabase.rpc('marcar_cliente_existente', { p_id: c.id });
      if (m.error) { setGuardando(false); setErrores([`El cliente se guardó como prospecto: ${mensajeError(m.error)}`]); return; }
      c = m.data as Cliente;
    }
    if (pideHist && (compras !== (inicial?.compras_previas ?? null) || monto !== (inicial?.monto_facturado_previo != null ? Number(inicial.monto_facturado_previo) : null))) {
      const h = await supabase.rpc('guardar_historial_previo', { p_id: c.id, p_compras: compras, p_monto: monto });
      if (h.error) { setGuardando(false); setErrores([`El cliente se guardó, pero no su historial: ${mensajeError(h.error)}`]); return; }
      c = h.data as Cliente;
    }
    setGuardando(false);
    onGuardado(c);
  }

  const rfcMal = f.rfc.length >= 12 && !validaRFC(f.rfc);
  return (
    <form onSubmit={guardar}>
      {inicial && onCambioTipo && <CambiarTipoCliente c={inicial} cambios={cambios ?? []} onCambio={onCambioTipo} />}
      {!inicial && (
        <div className="campo" style={{ marginBottom: 12 }}>
          <label>¿Es cliente nuevo o ya era cliente? *</label>
          <div className="segmentos">
            <button type="button" className={yaEra === 'nuevo' ? 'activo' : ''} onClick={() => setYaEra('nuevo')}>Nuevo (prospecto)</button>
            <button type="button" className={yaEra === 'cartera' ? 'activo' : ''} onClick={() => setYaEra('cartera')}>Ya era cliente (base de datos)</button>
          </div>
          <span className="ayuda">{yaEra === 'cartera' ? 'Entra directo como cliente: es de tu cartera que ya tenías.' : 'Un cliente nuevo queda como prospecto hasta que se confirme su primer pedido.'}</span>
        </div>
      )}
      <div className="campo" style={{ marginBottom: 12 }}>
        <label>¿Qué tipo de cliente es?{inicial ? '' : ' *'}</label>
        <div className="segmentos">
          {(['clinica', 'persona'] as TipoCliente[]).map((t) => (
            <button key={t} type="button" className={tipoCli === t ? 'activo' : ''} onClick={() => elegirTipo(t)}>{TIPO_CLIENTE[t]}</button>
          ))}
        </div>
      </div>
      <div className="rejilla-2">
        <div className="campo"><label>{tipoCli === 'clinica' ? 'Nombre de la clínica u hospital *' : 'Nombre o razón social *'}</label><input value={f.nombre} onChange={set('nombre')} required /></div>
        {tipoCli === 'clinica' && <>
          <div className="campo"><label htmlFor="cf-contacto">¿Con quién tienes contacto? *</label>
            <input id="cf-contacto" value={contacto.nombre} onChange={(e) => setContacto({ ...contacto, nombre: e.target.value })} placeholder="Ej. Raúl Camacho" /></div>
          <div className="campo"><label htmlFor="cf-puesto">Puesto del contacto *</label>
            <select id="cf-puesto" value={contacto.puesto} onChange={(e) => setContacto({ ...contacto, puesto: e.target.value })}>
              <option value="">Elige…</option>{PUESTOS.map((p) => <option key={p}>{p}</option>)}<option>Otro</option>
            </select>
            {contacto.puesto === 'Otro' && <input aria-label="¿Cuál puesto?" value={contacto.otro} onChange={(e) => setContacto({ ...contacto, otro: e.target.value })} placeholder="Escribe el puesto" />}
          </div>
        </>}
        <div className="campo"><label>Celular (WhatsApp){sinCel ? '' : ' *'}</label>
          <input value={f.telefono} onChange={(e) => { setF({ ...f, telefono: e.target.value }); setSinCel(false); }} inputMode="tel" placeholder="10 dígitos" required={!sinCel} />
          <label className="fila casilla"><input type="checkbox" style={{ width: 'auto' }} checked={sinCel}
              onChange={(e) => { setSinCel(e.target.checked); setF({ ...f, telefono: e.target.checked ? '' : inicial?.telefono ?? '' }); }} /> Guardar sin celular por ahora</label>
          {sinCel && <div className="aviso" style={{ margin: 0 }}>⚠ {inicial?.telefono ? `Se quita el celular ${inicial.telefono}. ` : ''}Debes registrar el celular para hacer cotizaciones y solicitudes.</div>}
        </div>
        <div className="campo" style={{ gridColumn: '1 / -1' }}><label>Dirección de entrega *</label><input value={f.direccion} onChange={set('direccion')} required /></div>
        <div className="campo"><label>Correo</label><input type="email" value={f.correo} onChange={set('correo')} /></div>
        {tipoCli !== 'persona' && <div className="campo"><label>Tipo de persona</label>
          <select value={f.tipo_persona} onChange={set('tipo_persona')}>
            <option value="">Sin definir (contado)</option><option value="PF">Persona física (PF)</option><option value="PM">Persona moral (PM)</option>
          </select>
          <span className="ayuda">Necesario para crédito (define la papelería).</span>
        </div>}
      </div>
      {pideHist && (
        <div className="tarjeta celeste" style={{ marginTop: 12, marginBottom: 0 }} data-testid="historial-form">
          <div className="muted" style={{ marginBottom: 8 }}>Historial antes de la app (<b>opcional</b>): solo informativo, no toca existencias ni ventas.</div>
          <div className="rejilla-2">
            <div className="campo"><label htmlFor="cf-compras">Veces que ha comprado</label><input id="cf-compras" inputMode="numeric" value={hist.compras} onChange={(e) => setHist({ ...hist, compras: e.target.value })} /></div>
            <div className="campo"><label htmlFor="cf-monto">Monto facturado en total ($)</label><input id="cf-monto" inputMode="decimal" value={hist.monto} onChange={(e) => setHist({ ...hist, monto: e.target.value })} /></div>
          </div>
        </div>
      )}
      {!fiscal && (
        <button type="button" className="btn texto" style={{ marginTop: 8, whiteSpace: 'normal', textAlign: 'left' }} onClick={() => setFiscal(true)}>+ Agregar datos fiscales (opcional: se piden al facturar)</button>
      )}
      {fiscal && <div className="tarjeta celeste" style={{ marginTop: 12, marginBottom: 0 }}>
        <div className="muted" style={{ marginBottom: 8 }}>Datos fiscales: <b>opcionales al dar de alta</b>. Se piden al hacer una factura o un financiamiento; la remisión de contado no los necesita.</div>
        <div className="rejilla-2">
          <div className={`campo ${rfcMal ? 'invalido' : ''}`}><label>RFC</label><input value={f.rfc} onChange={(e) => setF({ ...f, rfc: e.target.value.toUpperCase() })} maxLength={13} />
            <span className="ayuda">{rfcMal ? 'Formato o fecha inválidos' : '12 (moral) o 13 (física) caracteres'}</span></div>
          <div className="campo"><label>Dirección fiscal</label><input value={f.direccion_fiscal} onChange={set('direccion_fiscal')} />
            {f.rfc.trim() && !f.direccion_fiscal.trim() && <div className="aviso" style={{ margin: 0 }}>⚠ Falta la dirección fiscal. Puedes guardar así, pero se pide para facturar o dar crédito.</div>}</div>
        </div>
      </div>}
      {errores.length > 0 && <div className="errores"><ul>{errores.map((x) => <li key={x}>{x}</li>)}</ul></div>}
      <div className="fila" style={{ marginTop: 12, justifyContent: 'flex-end' }}>
        <button type="button" className="btn sec" onClick={onCancelar}>Cancelar</button>
        <button className="btn" disabled={guardando}>{guardando ? 'Guardando…' : 'Guardar cliente'}</button>
      </div>
    </form>
  );
}
