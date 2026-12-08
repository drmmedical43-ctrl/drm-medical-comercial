/** Vista previa en pantalla de R4. La ÚNICA fuente es nivel_credito() en la base: esto solo se muestra antes de guardar. */
export function nivelCredito(financiado: number): 'contado' | 'C' | 'B' | 'A' {
  if (financiado <= 10000) return 'contado';
  if (financiado <= 25000) return 'C';
  if (financiado <= 50000) return 'B';
  return 'A';
}
export const PLAZO: Record<string, number | null> = { contado: null, C: 30, B: 60, A: 90 };
