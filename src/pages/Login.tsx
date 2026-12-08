import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../lib/auth';

export default function Login() {
  const { entrar, aviso } = useAuth();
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

  return (
    <div className="login">
      <form className="caja" onSubmit={enviar}>
        <img src="/logo-drm.png" alt="DRM Medical" />
        <h2 style={{ textAlign: 'center' }}>App Comercial</h2>
        <p className="muted" style={{ textAlign: 'center', marginTop: 0 }}>Insumos médicos quirúrgicos</p>
        <div className="campo" style={{ marginBottom: 10 }}>
          <label>Correo</label>
          <input type="email" value={correo} onChange={(e) => setCorreo(e.target.value)} autoCapitalize="none" autoComplete="username" required />
        </div>
        <div className="campo" style={{ marginBottom: 14 }}>
          <label>Contraseña</label>
          <input type="password" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="current-password" required />
        </div>
        {(error || aviso) && <div className="errores">{error || aviso}</div>}
        <button className="btn" style={{ width: '100%' }} disabled={enviando}>{enviando ? 'Entrando…' : 'Entrar'}</button>
      </form>
    </div>
  );
}
