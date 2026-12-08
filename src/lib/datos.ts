import { useCallback, useEffect, useState } from 'react';
import { supabase } from './supabase';
import type { Cliente, Perfil, Producto } from './types';

/** Hook genérico para cargar datos con recarga manual. */
export function useCarga<T>(fn: () => Promise<T>, deps: unknown[] = []) {
  const [datos, setDatos] = useState<T | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [cargando, setCargando] = useState(true);
  const recargar = useCallback(async () => {
    setCargando(true); setError(null);
    try { setDatos(await fn()); } catch (e) { setError((e as Error).message); }
    setCargando(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);
  useEffect(() => { recargar(); }, [recargar]);
  return { datos, error, cargando, recargar, setDatos };
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export async function q<T>(p: PromiseLike<{ data: any; error: { message: string } | null }>): Promise<T> {
  const { data, error } = await p;
  if (error) throw new Error(error.message);
  return data as T;
}

export const cargarProductos = (incluirInactivos = false) => {
  let x = supabase.from('productos').select('*').order('codigo');
  if (!incluirInactivos) x = x.eq('activo', true);
  return q<Producto[]>(x);
};
export const cargarClientes = () => q<Cliente[]>(supabase.from('clientes').select('*').order('nombre'));
export const cargarPerfiles = () => q<Perfil[]>(supabase.from('perfiles').select('*').order('nombre'));
