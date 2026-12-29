import { useState } from 'react';
import { supabase, mensajeError } from '../lib/supabase';
import { useAuth } from '../lib/auth';
import { tieneRol } from '../lib/permisos';
import { cargarClientes, q, useCarga } from '../lib/datos';
import { fechaHora, pesos } from '../lib/format';
import { prepararArchivo } from '../lib/imagen';
import type { Envio, Solicitud } from '../lib/types';

interface EnvioItem { id: number; envio_id: number; producto_codigo: number; descripcion: string; cantidad: number; importe: number }
interface Enviado { envio_id: number; entregado_en: string; folio: string; cliente: string; producto_codigo: number; descripcion: string; cantidad: number; importe: number; entregado_por: string | null; foto_path: string }

/** Envíos: solo el puesto Entrega marca «Entregado», con foto obligatoria desde la cámara. */
export default function Envios() {
  const { perfil } = useAuth();
  const esEntrega = tieneRol(perfil, 'entrega');
  const [tab, setTab] = useState<'transito' | 'enviados'>('transito');
  const [msg, setMsg] = useState(''); const [error, setError] = useState('');
  const [subiendo, setSubiendo] = useState<number | null>(null);
  const { datos, recargar } = useCarga(async () => {
    const envios = await q<Envio[]>(supabase.from('envios').select('*').eq('estado', 'en_transito').order('id'));
    const ids = envios.map((e) => e.solicitud_id);
    const [sols, items, clientes, enviados] = await Promise.all([
      ids.length ? q<Solicitud[]>(supabase.from('solicitudes').select('*').in('id', ids)) : Promise.resolve([] as Solicitud[]),
      envios.length ? q<EnvioItem[]>(supabase.from('envio_items').select('*').in('envio_id', envios.map((e) => e.id))) : Promise.resolve([] as EnvioItem[]),
      cargarClientes(),
      q<Enviado[]>(supabase.from('v_productos_enviados').select('*').order('entregado_en', { ascending: false }).limit(1000)),
    ]);
    return { envios, sols, items, clientes, enviados };
  });

  async function entregar(e: Envio, f: File) {
    setError(''); setMsg(''); setSubiendo(e.id);
    try {
      const { blob, ext, tipo } = await prepararArchivo(f);
      if (ext === 'pdf') throw new Error('La evidencia debe ser una foto.');
      const ruta = `envios/${e.id}/${Date.now()}.${ext}`;
      const up = await supabase.storage.from('evidencias').upload(ruta, blob, { contentType: tipo, upsert: false });
      if (up.error) throw up.error;
      const { error: er } = await supabase.rpc('marcar_entregado', { p_envio_id: e.id, p_foto_path: ruta });
      if (er) throw er;
      setMsg('Entrega registrada con foto.'); recargar();
    } catch (x) { setError(mensajeError(x)); }
    setSubiendo(null);
  }
  async function verFoto(path: string) {
    const { data, error: e } = await supabase.storage.from('evidencias').createSignedUrl(path, 60);
    if (e || !data) { setError(mensajeError(e)); return; }
    window.open(data.signedUrl, '_blank', 'noopener');
  }

  if (!datos) return <div className="cargando">Cargando…</div>;
  return (
    <div>
      <h1>Envíos</h1>
      <div className="pestanas">
        <button className={tab === 'transito' ? 'activo' : ''} onClick={() => setTab('transito')}>En tránsito ({datos.envios.length})</button>
        <button className={tab === 'enviados' ? 'activo' : ''} onClick={() => setTab('enviados')}>Productos enviados</button>
      </div>
      {msg && <div className="exito">{msg}</div>}
      {error && <div className="errores">{error}</div>}
      {tab === 'transito' ? (
        <>
          {datos.envios.length === 0 && <div className="tarjeta muted">Sin envíos en tránsito.</div>}
          {datos.envios.map((e) => {
            const s = datos.sols.find((x) => x.id === e.solicitud_id);
            const c = datos.clientes.find((x) => x.id === s?.cliente_id);
            return (
              <div key={e.id} className="tarjeta">
                <div className="fila entre">
                  <div><b>{s?.folio}</b> · {c?.nombre}<div className="muted">{c?.direccion} · Tel. {c?.telefono ?? '—'}</div><div className="muted">Salió de almacén {fechaHora(e.enviado_en)}</div></div>
                  {esEntrega && (
                    <label className="btn verde">
                      {subiendo === e.id ? 'Subiendo foto…' : '📷 Marcar entregado'}
                      <input type="file" accept="image/*" capture="environment" hidden disabled={subiendo !== null}
                        onChange={(ev) => { const f = ev.target.files?.[0]; ev.target.value = ''; if (f) entregar(e, f); }} />
                    </label>
                  )}
                </div>
                <ul style={{ margin: '8px 0 0', paddingLeft: 18 }}>
                  {datos.items.filter((i) => i.envio_id === e.id).map((i) => <li key={i.id}>{i.cantidad} × {i.producto_codigo} {i.descripcion}</li>)}
                </ul>
              </div>
            );
          })}
          {!esEntrega && <p className="muted">Solo el puesto Entrega puede marcar «Entregado», con foto obligatoria.</p>}
        </>
      ) : (
        <div className="tarjeta tabla-caja">
          <table className="tabla">
            <thead><tr><th>Entregado</th><th>Folio</th><th>Cliente</th><th>Código</th><th>Producto</th><th className="num">Cant.</th><th className="num">Importe</th><th>Entregó</th><th>Evidencia</th></tr></thead>
            <tbody>
              {datos.enviados.length === 0 && <tr><td colSpan={9} className="muted">Sin entregas.</td></tr>}
              {datos.enviados.map((r, i) => (
                <tr key={i}><td>{fechaHora(r.entregado_en)}</td><td><b>{r.folio}</b></td><td>{r.cliente}</td><td>{r.producto_codigo}</td><td>{r.descripcion}</td>
                  <td className="num">{r.cantidad}</td><td className="num">{pesos(r.importe)}</td><td>{r.entregado_por ?? '—'}</td>
                  <td><button className="btn texto chico" onClick={() => verFoto(r.foto_path)}>Ver foto</button></td></tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
