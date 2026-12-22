import { useState } from 'react';
import { supabase, mensajeError } from '../lib/supabase';
import { useAuth } from '../lib/auth';
import { tieneRol } from '../lib/permisos';
import { useCarga, q } from '../lib/datos';
import { DOC_TXT, fecha } from '../lib/format';
import { prepararArchivo } from '../lib/imagen';
import type { Cliente, DocumentoExpediente, EstadoPapeleria, TipoDocumento } from '../lib/types';

const REQUERIDOS: Record<'PF' | 'PM', TipoDocumento[]> = {
  PF: ['ine_frente', 'ine_reverso', 'constancia_fiscal', 'comprobante_domicilio'],
  PM: ['ine_frente', 'ine_reverso', 'constancia_fiscal', 'comprobante_domicilio', 'acta_constitutiva'],
};

/**
 * Expediente de papelería (bucket privado). El vendedor sube pero NO consulta ni descarga:
 * solo ve qué falta. Dirección y cobranza ven los archivos con URL firmada de 60 s.
 * La papelería vigente se reutiliza en cada crédito nuevo: no hay que volver a subirla.
 */
export default function Expediente({ cliente }: { cliente: Cliente }) {
  const { perfil } = useAuth();
  const veArchivos = tieneRol(perfil, 'director', 'gerente_comercial', 'cobranza');
  const [subiendo, setSubiendo] = useState<TipoDocumento | null>(null);
  const [msg, setMsg] = useState(''); const [error, setError] = useState('');

  const { datos, recargar } = useCarga(async () => {
    const estado = (await q<EstadoPapeleria[]>(supabase.rpc('papeleria_estado', { p_cliente: cliente.id })))[0];
    const docs = veArchivos
      ? await q<DocumentoExpediente[]>(supabase.from('cliente_documentos').select('*').eq('cliente_id', cliente.id).order('subido_en', { ascending: false }))
      : [];
    return { estado, docs };
  }, [cliente.id, veArchivos]);

  async function subir(tipo: TipoDocumento, f: File) {
    setError(''); setMsg(''); setSubiendo(tipo);
    try {
      const { blob, ext, tipo: mime } = await prepararArchivo(f);
      const ruta = `${cliente.id}/${tipo}-${Date.now()}.${ext}`;
      const up = await supabase.storage.from('expediente').upload(ruta, blob, { contentType: mime, upsert: false });
      if (up.error) throw up.error;
      const { error: e } = await supabase.rpc('registrar_documento', { p_cliente: cliente.id, p_tipo: tipo, p_path: ruta });
      if (e) throw e;
      setMsg(`${DOC_TXT[tipo]} guardado en el expediente.`);
      recargar();
    } catch (e) { setError(mensajeError(e)); }
    setSubiendo(null);
  }

  async function ver(d: DocumentoExpediente) {
    const { data, error: e } = await supabase.storage.from('expediente').createSignedUrl(d.storage_path, 60);
    if (e || !data) { setError(mensajeError(e)); return; }
    window.open(data.signedUrl, '_blank', 'noopener');
  }

  if (!datos) return <div className="muted">Cargando expediente…</div>;
  const tp = cliente.tipo_persona;
  if (!tp) return <div className="aviso">Para la papelería de crédito, primero define si el cliente es persona física (PF) o moral (PM) en «Editar datos».</div>;
  const vigentes = new Map(datos.docs.filter((d) => d.vigente).map((d) => [d.tipo, d]));

  return (
    <div>
      <div className="fila entre" style={{ marginBottom: 8 }}>
        <h3 style={{ margin: 0 }}>Papelería {tp === 'PF' ? 'persona física' : 'persona moral'}</h3>
        {datos.estado.completa ? <span className="etiqueta ok">Completa · se reutiliza en créditos nuevos</span> : <span className="etiqueta en_espera">Faltan {datos.estado.faltantes.length}</span>}
      </div>
      {msg && <div className="exito">{msg}</div>}
      {error && <div className="errores">{error}</div>}
      <div className="papeleria">
        {REQUERIDOS[tp].map((t) => {
          const falta = datos.estado.faltantes.includes(t);
          const d = vigentes.get(t);
          return (
            <div key={t} className={`doc ${falta ? 'falta' : 'listo'}`}>
              <b>{tp === 'PM' && t.startsWith('ine') ? `${DOC_TXT[t]} del representante` : DOC_TXT[t]}</b>
              <span className="muted">{falta ? 'Falta' : d ? `Subido ${fecha(d.subido_en)}` : 'En expediente'}</span>
              <div className="fila" style={{ gap: 6 }}>
                <label className={`btn chico ${falta ? '' : 'sec'}`}>
                  {subiendo === t ? 'Subiendo…' : falta ? '📷 Subir' : 'Reemplazar'}
                  <input type="file" accept="image/*,application/pdf" capture="environment" hidden disabled={!!subiendo}
                    onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) subir(t, f); }} />
                </label>
                {veArchivos && d && <button className="btn texto chico" onClick={() => ver(d)}>Ver</button>}
              </div>
            </div>
          );
        })}
      </div>
      {!veArchivos && <p className="muted">Por seguridad, tu puesto puede subir papelería pero no abrir ni descargar las fotos del expediente.</p>}
      {veArchivos && datos.docs.some((d) => !d.vigente) && (
        <details style={{ marginTop: 10 }}><summary className="muted">Historial de documentos reemplazados</summary>
          <ul>{datos.docs.filter((d) => !d.vigente).map((d) => <li key={d.id}>{DOC_TXT[d.tipo]} · {fecha(d.subido_en)} <button className="btn texto chico" onClick={() => ver(d)}>Ver</button></li>)}</ul>
        </details>
      )}
    </div>
  );
}
