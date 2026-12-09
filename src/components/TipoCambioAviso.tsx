import { fecha } from '../lib/format';
import type { TipoCambio } from '../lib/tipoCambio';

/** Tipo de cambio con fuente y fecha siempre visibles; avisa si es respaldo o si el dato oficial no es de hoy. */
export default function TipoCambioAviso({ tc }: { tc: TipoCambio | null }) {
  if (!tc) return <div className="muted">Tipo de cambio: cargando…</div>;
  return (
    <div className={tc.es_respaldo ? 'aviso' : 'muted'} data-testid="tipo-cambio">
      Dólar: <b>${tc.valor.toFixed(4)}</b> · {tc.es_respaldo ? tc.fuente : <>{tc.fuente} · {fecha(tc.fecha)}{tc.dias_atraso ? ` (último publicado, hace ${tc.dias_atraso} día${tc.dias_atraso === 1 ? '' : 's'})` : ''}</>}
    </div>
  );
}
