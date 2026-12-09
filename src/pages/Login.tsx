import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../lib/auth';

export default function Login() {
  const { entrar, recuperar, aviso } = useAuth();
  const [olvide, setOlvide] = useState(false);
  const [enviado, setEnviado] = useState('');
  const nav = useNavigate();
  const [correo, setCorreo] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [enviando, setEnviando] = useState(false);

  async function enviar(e: React.FormEvent) {
    e.preventDefault(); setError(''); setEnviando(true);
    try { await entrar(correo, password); nav('/', { replace: true }); }
    catch (x) { setError((x as Error).message); }
    setEnviando(false);
  }

  async function enviarRecuperacion(e: React.FormEvent) {
    e.preventDefault(); setError(''); setEnviando(true);
    try { await recuperar(correo); setEnviado(correo.trim().toLowerCase()); }
    catch (x) { setError((x as Error).message); }
    setEnviando(false);
  }

  if (olvide) return (
    <div className="login">
      <form className="caja" onSubmit={enviarRecuperacion}>
        <img src="/logo-drm.png" alt="DRM Medical" />
        <h2 style={{ textAlign: 'center' }}>Recuperar contraseña</h2>
        {enviado ? <div className="exito">Te mandamos un correo a <b>{enviado}</b>. Abre el enlace y crea tu contraseña nueva. Si no llega en unos minutos, revisa en spam.</div> : <>
          <p className="muted" style={{ marginTop: 0 }}>Escribe tu correo y te mandamos un enlace para crear una contraseña nueva.</p>
          <div className="campo" style={{ marginBottom: 14 }}>
            <label htmlFor="rc-correo">Correo</label>
            <input id="rc-correo" type="email" value={correo} onChange={(e) => setCorreo(e.target.value)} autoCapitalize="none" autoComplete="username" required />
          </div>
          {error && <div className="errores">{error}</div>}
          <button className="btn" style={{ width: '100%' }} disabled={enviando}>{enviando ? 'Enviando…' : 'Enviar enlace'}</button>
        </>}
        <button type="button" className="btn texto" style={{ width: '100%', marginTop: 8 }} onClick={() => { setOlvide(false); setEnviado(''); setError(''); }}>← Volver a entrar</button>
      </form>
    </div>
  );

  return (
    <div className="login">
      <form className="caja" onSubmit={enviar}>
        <img src="/logo-drm.png" alt="DRM Medical" />
        <h2 style={{ textAlign: 'center' }}>App Comercial</h2>
        <p className="muted" style={{ textAlign: 'center', marginTop: 0 }}>Insumos médicos quirúrgicos</p>
        <div className="campo" style={{ marginBottom: 10 }}>
          <label htmlFor="lg-correo">Correo</label>
          <input id="lg-correo" type="email" value={correo} onChange={(e) => setCorreo(e.target.value)} autoCapitalize="none" autoComplete="username" required />
        </div>
        <div className="campo" style={{ marginBottom: 14 }}>
          <label htmlFor="lg-pass">Contraseña</label>
          <input id="lg-pass" type="password" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="current-password" required />
        </div>
        {(error || aviso) && <div className="errores">{error || aviso}</div>}
        <button className="btn" style={{ width: '100%' }} disabled={enviando}>{enviando ? 'Entrando…' : 'Entrar'}</button>
        <button type="button" className="btn texto" style={{ width: '100%', marginTop: 8 }} onClick={() => { setOlvide(true); setError(''); }}>¿Olvidaste tu contraseña?</button>
      </form>
    </div>
  );
}
