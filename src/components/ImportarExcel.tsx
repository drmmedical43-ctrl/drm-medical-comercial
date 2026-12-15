import { useState } from 'react';
import { supabase, mensajeError } from '../lib/supabase';
import { leerHojas } from '../lib/leerExcel';
import { leerTabla, type Columna } from '../lib/importarTablas';
import Modal from './Modal';

interface Resultado { importados: number; nuevos?: number; omitidos: { fila: number; motivo: string; texto: string }[]; errores: { fila: number; error: string; texto: string }[] }

/** Botón + vista previa + importación de un Excel por una función de la base (importar_cartera, importar_clientes). */
export default function ImportarExcel({ boton, titulo, queEs, columnas, rpc, plantilla, explicacion, vista, onListo }: {
  boton: string; titulo: string; queEs: string; columnas: Columna[]; rpc: string; plantilla: string; explicacion: React.ReactNode;
  vista: { titulo: string; valor: (f: Record<string, unknown>) => string }[]; onListo: () => void;
}) {
  const [abierto, setAbierto] = useState(false);
  const [lectura, setLectura] = useState<ReturnType<typeof leerTabla> & { archivo: string } | null>(null);
  const [error, setError] = useState(''); const [trabajando, setTrabajando] = useState(false);
  const [res, setRes] = useState<Resultado | null>(null);
  const [cambio, setCambio] = useState(false);

  async function leer(file: File) {
    setError(''); setRes(null);
    try { setLectura({ ...leerTabla(await leerHojas(await file.arrayBuffer()), columnas, queEs), archivo: file.name }); }
    catch (e) { setError('No pude leer el archivo: ' + (e as Error).message); }
  }
  async function importar() {
    if (!lectura) return;
    setError(''); setTrabajando(true);
    const { data, error: e } = await supabase.rpc(rpc, { p_filas: lectura.filas });
    setTrabajando(false);
    if (e) { setError(mensajeError(e)); return; }
    const d = data as Record<string, unknown>;
    const lista = (x: unknown) => (Array.isArray(x) ? x : []) as Record<string, unknown>[];
    const texto = (o: Record<string, unknown>) => String(o.folio ?? o.nombre ?? '');
    setRes({
      importados: Number(d.importadas ?? d.importados ?? 0), nuevos: d.clientes_nuevos === undefined ? undefined : Number(d.clientes_nuevos),
      omitidos: lista(d.omitidas ?? d.omitidos).map((o) => ({ fila: Number(o.fila), motivo: String(o.motivo), texto: texto(o) })),
      errores: lista(d.errores).map((o) => ({ fila: Number(o.fila), error: String(o.error), texto: texto(o) })),
    });
    setLectura(null); setCambio(true);
  }
  // La lista se recarga al cerrar (recargar antes desmontaría este modal con el resultado).
  const cerrar = () => { setAbierto(false); setLectura(null); setRes(null); setError(''); if (cambio) { setCambio(false); onListo(); } };

  return (
    <>
      <button className="btn sec" onClick={() => setAbierto(true)}>{boton}</button>
      {abierto && (
        <Modal titulo={titulo} onCerrar={cerrar} ancho>
          <div className="muted" style={{ marginBottom: 8 }}>{explicacion}</div>
          <div className="fila">
            <a className="btn texto" href={plantilla} download>⬇ Descargar plantilla</a>
            <label className="btn">Elegir Excel<input aria-label={`Archivo de ${queEs}`} type="file" accept=".xlsx" hidden onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) leer(f); }} /></label>
          </div>
          {lectura && (
            <div data-testid="vista-importar" style={{ marginTop: 12 }}>
              <p><b>{lectura.archivo}</b>{lectura.hoja && <> · hoja «{lectura.hoja}»</>}: {lectura.filas.length} renglón(es). Columnas encontradas: {lectura.columnas.join(', ') || '—'}.</p>
              {lectura.errores.length > 0 && <div className="errores"><ul>{lectura.errores.slice(0, 12).map((x) => <li key={x}>{x}</li>)}</ul></div>}
              {lectura.filas.length > 0 && (
                <div className="tabla-caja" style={{ maxHeight: 300, overflow: 'auto' }}>
                  <table className="tabla"><thead><tr><th>Renglón</th>{vista.map((v) => <th key={v.titulo}>{v.titulo}</th>)}</tr></thead>
                    <tbody>{lectura.filas.slice(0, 200).map((f) => <tr key={String(f.fila)}><td>{String(f.fila)}</td>{vista.map((v) => <td key={v.titulo}>{v.valor(f)}</td>)}</tr>)}</tbody></table>
                </div>
              )}
              <div className="fila" style={{ justifyContent: 'flex-end', marginTop: 12 }}>
                <button className="btn" disabled={trabajando || lectura.filas.length === 0} onClick={importar}>{trabajando ? 'Importando…' : `Importar ${lectura.filas.length}`}</button>
              </div>
            </div>
          )}
          {res && (
            <div data-testid="resultado-importar" style={{ marginTop: 12 }}>
              <div className="exito">Listo: {res.importados} importado(s){res.nuevos !== undefined && `, ${res.nuevos} cliente(s) nuevo(s)`}{res.omitidos.length > 0 && `, ${res.omitidos.length} ya estaban`}{res.errores.length > 0 && `, ${res.errores.length} con error`}.</div>
              {res.errores.length > 0 && <div className="errores"><b>Renglones que no entraron (corrígelos y vuelve a subir el archivo; lo que ya entró no se duplica):</b><ul>{res.errores.map((x) => <li key={x.fila + x.error}>Renglón {x.fila} {x.texto && `(${x.texto})`}: {x.error}</li>)}</ul></div>}
              {res.omitidos.length > 0 && <div className="aviso"><ul>{res.omitidos.map((x) => <li key={x.fila + x.motivo}>Renglón {x.fila} {x.texto && `(${x.texto})`}: {x.motivo}</li>)}</ul></div>}
            </div>
          )}
          {error && <div className="errores">{error}</div>}
        </Modal>
      )}
    </>
  );
}
