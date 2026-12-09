// Supabase Edge Function «crear-usuario»: director o gerente_comercial crean la CUENTA de un usuario nuevo
// (correo + contraseña temporal). La clave service_role solo vive aquí, en el servidor de Supabase.
// Después, la app le asigna nombre y puesto con admin_guardar_usuario (reglas y bitácora en la base).
// La función verifica ella misma la sesión (getUser) y el puesto, así que funciona con «Verify JWT» encendido o apagado.
import { createClient } from 'npm:@supabase/supabase-js@2';

const cors = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type' };
const correoValido = (c: string) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(c);

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  const responde = (cuerpo: unknown, status = 200) => new Response(JSON.stringify(cuerpo), { status, headers: { ...cors, 'Content-Type': 'application/json' } });
  try {
    const url = Deno.env.get('SUPABASE_URL')!;
    const jwt = (req.headers.get('Authorization') ?? '').replace(/^Bearer\s+/i, '');
    if (!jwt) return responde({ error: 'Inicia sesión.' }, 401);
    const admin = createClient(url, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } });

    // ¿Quién llama? Debe ser director o gerente_comercial activo.
    const { data: quien, error: eq } = await admin.auth.getUser(jwt);
    if (eq || !quien?.user) return responde({ error: 'Sesión inválida.' }, 401);
    const { data: perfil } = await admin.from('perfiles').select('rol, activo').eq('id', quien.user.id).maybeSingle();
    if (!perfil?.activo || !['director', 'gerente_comercial'].includes(perfil.rol)) {
      return responde({ error: 'Solo director o gerente_comercial dan de alta usuarios.' }, 403);
    }

    const { correo, password, nombre } = await req.json();
    const email = String(correo ?? '').trim().toLowerCase();
    if (!correoValido(email)) return responde({ error: 'Correo inválido.' }, 400);
    if (String(password ?? '').length < 8) return responde({ error: 'La contraseña temporal debe tener al menos 8 caracteres.' }, 400);

    const { data, error } = await admin.auth.admin.createUser({
      email, password: String(password), email_confirm: true, user_metadata: { nombre: String(nombre ?? '').trim() },
    });
    if (error) {
      const m = /already|registered|exists/i.test(error.message) ? 'Ya existe un usuario con ese correo.' : error.message;
      return responde({ error: m }, 400);
    }
    // El perfil nace inactivo y sin puesto (trigger de la base); la app lo activa con admin_guardar_usuario.
    return responde({ id: data.user.id, correo: email });
  } catch (e) {
    return responde({ error: (e as Error).message }, 500);
  }
});
