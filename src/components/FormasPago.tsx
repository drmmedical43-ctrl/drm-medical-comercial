import type { Formas } from '../lib/pago';
import { pesos } from '../lib/format';

/** Una o dos formas de pago. total = null: no se reparte por importe (crédito o cirugía, donde el total es estimado). */
export default function FormasPago({ valor, onCambio, total }: { valor: Formas; onCambio: (f: Formas) => void; total: number | null }) {
  const resto = total !== null && Number(valor.monto2) > 0 ? Math.round((total - Number(valor.monto2)) * 100) / 100 : null;
  return (
    <div className="campo">
      <label htmlFor="fp-1">Forma de pago</label>
      <input id="fp-1" list="formas" value={valor.forma} onChange={(e) => onCambio({ ...valor, forma: e.target.value })} />
      <datalist id="formas"><option value="01 Efectivo" /><option value="03 Transferencia" /><option value="04 Tarjeta de crédito" /><option value="28 Tarjeta de débito" /><option value="99 Por definir" /></datalist>
      {!valor.dos ? <button type="button" className="btn texto chico" onClick={() => onCambio({ ...valor, dos: true })}>+ Agregar segunda forma de pago</button> : (
        <>
          <label htmlFor="fp-2" style={{ marginTop: 8 }}>Segunda forma de pago</label>
          <input id="fp-2" list="formas" value={valor.forma2} onChange={(e) => onCambio({ ...valor, forma2: e.target.value })} />
          {total !== null && (
            <>
              <label htmlFor="fp-m2" style={{ marginTop: 8 }}>¿Cuánto paga con la segunda? (opcional)</label>
              <input id="fp-m2" type="number" min={0} step="0.01" value={valor.monto2} onChange={(e) => onCambio({ ...valor, monto2: e.target.value })} />
              {resto !== null && resto > 0 && <span className="muted">Con la primera paga {pesos(resto)}.</span>}
            </>
          )}
          <button type="button" className="btn texto chico" onClick={() => onCambio({ ...valor, dos: false, forma2: '', monto2: '' })}>Quitar la segunda</button>
        </>
      )}
    </div>
  );
}
