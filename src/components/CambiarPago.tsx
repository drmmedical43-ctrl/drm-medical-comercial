import { useState } from 'react';
import { supabase, mensajeError } from '../lib/supabase';
import { pesos } from '../lib/format';
import { nivelCredito, PLAZO } from '../lib/credito';
import { validaFormas, type Formas } from '../lib/pago';
import type { Credito, Solicitud } from '../lib/types';
import FormasPago from './FormasPago';

type Modo = 'contado' | '15_dias' | 'credito';

/** Cambia cómo se paga una solicitud pendiente. La base valida y lo deja en bitácora. */
export default function CambiarPago({ s, credito, onListo, onCancelar }: { s: Solicitud; credito: Credito | null; onListo: (msg: string) => void; onCancelar: () => void }) {
  const [modo, setModo] = useState<Modo>(s.con_credito ? 'credito' : s.pago_15_dias ? '15_dias' : 'contado');
  const [metodo, setMetodo] = useState(s.metodo_pago ?? '');
  const [formas, setFormas] = useState<Formas>({ forma: s.forma_pago ?? '', forma2: s.forma_pago_2 ?? '', monto2: s.monto_forma_2 ? String(s.monto_forma_2) : '', dos: !!s.forma_pago_2 });
  const [anticipo, setAnticipo] = useState(s.anticipo > 0 ? String(s.anticipo) : '');
  const [error, setError] = useState(''); const [guardando, setGuardando] = useState(false);
  const factura = s.tipo === 'factura';
  const decidido = !!credito && credito.estado !== 'en_revision';
  const financiado = Math.round((Number(s.total) - (Number(anticipo) || 0)) * 100) / 100;
  const nivel = nivelCredito(financiado);
  const total = modo !== 'credito' && s.flujo === 'venta_directa' ? Number(s.total) : null;
  const opciones: [Modo, string][] = [['contado', 'Contado'], ['15_dias', 'Contado a 15 días'], ...(factura ? [['credito', 'Crédito'] as [Modo, string]] : [])];

  async function guardar() {
    const err = validaFormas(formas, total);
    if (err) { setError(err); return; }
    setError(''); setGuardando(true);
    const { error: e } = await supabase.rpc('cambiar_pago_solicitud', {
      p_id: s.id, p_modo: modo, p_metodo_pago: metodo || null, p_forma_pago: formas.forma || null,
      p_forma_pago_2: formas.dos ? formas.forma2 : null, p_monto_forma_2: formas.dos && total !== null && formas.monto2 !== '' ? Number(formas.monto2) : null,
      p_anticipo: modo === 'credito' ? Number(anticipo) || 0 : 0,
    });
    setGuardando(false);
    if (e) { setError(mensajeError(e)); return; }
    onListo('Forma de pago cambiada.');
  }
  return (
    <div className="tarjeta celeste" style={{ marginTop: 12 }} data-testid="cambiar-pago">
      <b>Cambiar forma de pago</b>
      <div className="segmentos" style={{ margin: '8px 0' }}>
        {opciones.map(([k, t]) => <button key={k} className={modo === k ? 'activo' : ''} onClick={() => setModo(k)}>{t}</button>)}
      </div>
      {!factura && <p className="muted">La remisión no lleva crédito. Para crédito se necesita factura.</p>}
      {modo === '15_dias' && <p className="muted">Cobranza lo autoriza y le da seguimiento; los 15 días corren desde la entrega.</p>}
      {credito && modo !== 'credito' && <div className="aviso">Se retira la solicitud de crédito{s.anticipo > 0 ? ` y el anticipo de ${pesos(s.anticipo)}` : ''}. Desde hoy corre 1 semana para que Cobranza acepte el pedido.</div>}
      <div className="rejilla-2">
        {factura && <div className="campo"><label htmlFor="cp-metodo">Método de pago</label><input id="cp-metodo" list="cp-metodos" value={metodo} onChange={(e) => setMetodo(e.target.value)} />
          <datalist id="cp-metodos"><option value="PUE Pago en una sola exhibición" /><option value="PPD Pago en parcialidades o diferido" /></datalist></div>}
        <FormasPago valor={formas} onCambio={setFormas} total={total} />
        {modo === 'credito' && <div className="campo"><label htmlFor="cp-ant">Anticipo (opcional)</label>
          <input id="cp-ant" type="number" min={0} step="0.01" disabled={decidido} value={anticipo} onChange={(e) => setAnticipo(e.target.value)} />
          <span className="muted">{decidido ? 'El crédito ya se decidió: el anticipo no se cambia aquí.' : nivel === 'contado' ? `Financiado ${pesos(financiado)}: hasta $10,000.00 es contado, no nace crédito.` : `Financiado ${pesos(financiado)} · nivel ${nivel}, ${PLAZO[nivel]} días. Cobranza lo revisa.`}</span></div>}
      </div>
      {error && <div className="errores">{error}</div>}
      <div className="fila" style={{ justifyContent: 'flex-end' }}>
        <button className="btn texto" onClick={onCancelar}>Volver sin cambiar</button>
        <button className="btn" disabled={guardando} onClick={guardar}>{guardando ? 'Guardando…' : 'Guardar cambio de pago'}</button>
      </div>
    </div>
  );
}
