// Supabase Edge Function «enviar-cotizacion»: envía una cotización por correo con Resend.
// La llave de Resend vive SOLO como secreto de Supabase (RESEND_API_KEY); nunca en el código ni en la app.
// Secretos:
//   RESEND_API_KEY         la llave de Resend (obligatoria).
//   RESEND_MODO            «prueba» (o vacío) o «produccion».
//   RESEND_CORREO_PRUEBA   en modo prueba, el ÚNICO correo al que se envía (el registrado en Resend).
//   RESEND_REMITENTE       en producción, p. ej. «DRM Medical <cotizaciones@tudominio.com>» (dominio verificado en Resend).
// Recibe: cotizacion_id, correo, folio, cliente, productos [{descripcion, cantidad, precio}], total.
// Revisa la sesión, que quien envía pueda ver la cotización y que los datos coincidan con la base;
// después envía y deja en bitácora quién, a qué correo, fecha y hora, y si Resend respondió éxito o error.
import { createClient } from 'npm:@supabase/supabase-js@2';
import {
  REMITENTE_PRUEBA, asunto, correoValido, htmlCotizacion, normaliza, revisarCoincidencia, revisarModoPrueba, textoCotizacion,
  type CotizacionCorreo,
} from './correo.ts';

const cors = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type' };

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  const responde = (cuerpo: unknown, status = 200) => new Response(JSON.stringify(cuerpo), { status, headers: { ...cors, 'Content-Type': 'application/json' } });
  try {
    const jwt = (req.headers.get('Authorization') ?? '').replace(/^Bearer\s+/i, '');
    if (!jwt) return responde({ error: 'Inicia sesión.' }, 401);
    const admin = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } });
    const { data: quien, error: eq } = await admin.auth.getUser(jwt);
    if (eq || !quien?.user) return responde({ error: 'Sesión inválida.' }, 401);
    const usuario = quien.user.id;

    const cuerpo = await req.json().catch(() => ({}));
    const id = Number(cuerpo?.cotizacion_id);
    if (!id) return responde({ error: 'Falta la cotización.' }, 400);
    const correo = normaliza(cuerpo?.correo);
    if (!correoValido(correo)) return responde({ error: 'Correo del cliente inválido.' }, 400);

    // La cotización guardada (la base revisa que esta persona pueda enviarla).
    const { data: base, error: eb } = await admin.rpc('datos_envio_cotizacion', { p_usuario: usuario, p_id: id });
    if (eb) return responde({ error: eb.message }, 403);
    const cot = base as CotizacionCorreo;

    const registra = (exito: boolean, detalle: string, datos: Record<string, unknown> = {}) =>
      admin.rpc('registrar_envio_cotizacion', { p_usuario: usuario, p_id: id, p_correo: correo, p_exito: exito, p_detalle: detalle, p_datos: datos });

    const modo = (Deno.env.get('RESEND_MODO') ?? 'prueba').trim().toLowerCase() === 'produccion' ? 'produccion' : 'prueba';
    const falla = revisarCoincidencia({ ...cuerpo, correo }, cot)
      ?? revisarModoPrueba(modo, correo, normaliza(Deno.env.get('RESEND_CORREO_PRUEBA')));
    if (falla) { await registra(false, falla, { modo }); return responde({ error: falla }, 400); }

    const llave = Deno.env.get('RESEND_API_KEY');
    if (!llave) { await registra(false, 'Falta el secreto RESEND_API_KEY.', { modo }); return responde({ error: 'Falta el secreto RESEND_API_KEY.' }, 500); }
    const remitente = modo === 'produccion' ? (Deno.env.get('RESEND_REMITENTE') ?? '').trim() : REMITENTE_PRUEBA;
    if (!remitente) { await registra(false, 'Falta el secreto RESEND_REMITENTE.', { modo }); return responde({ error: 'Falta el secreto RESEND_REMITENTE.' }, 500); }

    const r = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: { Authorization: `Bearer ${llave}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ from: remitente, to: [correo], subject: asunto(cot), html: htmlCotizacion(cot), text: textoCotizacion(cot) }),
    });
    const res = await r.json().catch(() => ({}));
    if (!r.ok || !res?.id) {
      const detalle = `Resend ${r.status}: ${res?.message ?? res?.name ?? 'sin detalle'}`;
      await registra(false, detalle, { modo, http: r.status });
      return responde({ error: `No se envió. ${detalle}` }, 502);
    }
    await registra(true, `Resend id ${res.id}`, { modo, resend_id: res.id });
    return responde({ ok: true, id: res.id, correo, modo });
  } catch (e) {
    return responde({ error: (e as Error).message }, 500);
  }
});
