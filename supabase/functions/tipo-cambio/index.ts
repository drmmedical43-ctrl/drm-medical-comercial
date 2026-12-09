// Supabase Edge Function «tipo-cambio»: trae el tipo de cambio FIX del día de Banxico y lo guarda
// en public.tipo_cambio. La clave service_role SOLO vive aquí (servidor de Supabase), nunca en la app.
// Secretos: BANXICO_TOKEN (gratuito, se pide en banxico.org.mx/SieAPIRest/service/v1/token).
// SUPABASE_URL y SUPABASE_SERVICE_ROLE_KEY los pone Supabase solo.
import { createClient } from 'npm:@supabase/supabase-js@2';
import { leerRespuestaBanxico, URL_OPORTUNO } from './banxico.ts';

const cors = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type' };

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  const responde = (cuerpo: unknown, status = 200) => new Response(JSON.stringify(cuerpo), { status, headers: { ...cors, 'Content-Type': 'application/json' } });
  try {
    const token = Deno.env.get('BANXICO_TOKEN');
    if (!token) return responde({ ok: false, error: 'Falta el secreto BANXICO_TOKEN: se usa el último dato oficial o el respaldo.' }, 200);
    const r = await fetch(URL_OPORTUNO, { headers: { 'Bmx-Token': token, Accept: 'application/json' } });
    if (!r.ok) throw new Error(`Banxico respondió ${r.status}`);
    const dato = leerRespuestaBanxico(await r.json());
    const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } });
    const { error } = await db.from('tipo_cambio').upsert(
      { fecha: dato.fecha, valor: dato.valor, fuente: 'Banxico FIX (serie SF43718)', es_respaldo: false, obtenido_en: new Date().toISOString() },
      { onConflict: 'fecha' });
    if (error) throw error;
    return responde({ ok: true, ...dato });
  } catch (e) {
    return responde({ ok: false, error: (e as Error).message }, 200);
  }
});
