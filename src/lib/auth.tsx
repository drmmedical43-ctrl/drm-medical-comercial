import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import type { Session } from '@supabase/supabase-js';
import { supabase, mensajeError } from './supabase';
import type { Perfil } from './types';

interface Ctx {
  sesion: Session | null; perfil: Perfil | null; cargando: boolean; aviso: string;
  entrar: (correo: string, password: string) => Promise<void>; salir: () => Promise<void>;
  recuperar: (correo: string) => Promise<void>; recuperando: boolean; terminarRecuperacion: () => void;
}
const AuthCtx = createContext<Ctx>(null as unknown as Ctx);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [sesion, setSesion] = useState<Session | null>(null);
  const [perfil, setPerfil] = useState<Perfil | null>(null);
  const [cargando, setCargando] = useState(true);
  const [aviso, setAviso] = useState('');
  // Entró con el enlace de «Olvidé mi contraseña»: debe crear su contraseña nueva
  const [recuperando, setRecuperando] = useState(() => typeof window !== 'undefined' && /type=(recovery|invite)/.test(window.location.hash));

  async function cargarPerfil(s: Session | null) {
    setSesion(s);
    if (!s) { setPerfil(null); setCargando(false); return; }
    const { data } = await supabase.from('perfiles').select('*').eq('id', s.user.id).maybeSingle();
    if (!data || !data.activo || !data.rol) {
      setAviso('Tu usuario aún no está activo. Pide a dirección que te asigne tu puesto.');
      await supabase.auth.signOut(); setPerfil(null);
    } else { setAviso(''); setPerfil(data as Perfil); }
    setCargando(false);
  }

  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => cargarPerfil(data.session));
    const { data: sub } = supabase.auth.onAuthStateChange((e, s) => {
      if (e === 'PASSWORD_RECOVERY') setRecuperando(true);
      if (e === 'SIGNED_IN' || e === 'SIGNED_OUT' || e === 'PASSWORD_RECOVERY') cargarPerfil(s);
    });
    return () => sub.subscription.unsubscribe();
  }, []);

  const entrar = async (correo: string, password: string) => {
    const { error } = await supabase.auth.signInWithPassword({ email: correo.trim().toLowerCase(), password });
    if (error) throw new Error(mensajeError(error));
  };
  const salir = async () => { await supabase.auth.signOut(); };
  const recuperar = async (correo: string) => {
    const { error } = await supabase.auth.resetPasswordForEmail(correo.trim().toLowerCase(), { redirectTo: window.location.origin + '/' });
    if (error) throw new Error(mensajeError(error));
  };
  const terminarRecuperacion = () => setRecuperando(false);

  return <AuthCtx.Provider value={{ sesion, perfil, cargando, aviso, entrar, salir, recuperar, recuperando, terminarRecuperacion }}>{children}</AuthCtx.Provider>;
}

export const useAuth = () => useContext(AuthCtx);
