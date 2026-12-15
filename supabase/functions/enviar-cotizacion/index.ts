// Supabase Edge Function «enviar-cotizacion»: envía una cotización al correo del cliente desde una cuenta de Gmail.
// La contraseña vive SOLO como secreto de Supabase; nunca en el código ni en la app.
// Secretos:
//   GMAIL_USUARIO        la cuenta de Gmail que envía.
//   GMAIL_APP_PASSWORD   «contraseña de aplicación» de esa cuenta (16 letras; requiere verificación en 2 pasos).
//   CORREO_NOMBRE        opcional, el nombre que ve el cliente (por omisión «DRM Medical»).
// Recibe: cotizacion_id, correo, folio, cliente, productos [{descripcion, cantidad, precio}], total y pdf_base64 (el PDF que dibuja la app; va adjunto).
// Revisa la sesión, que quien envía pueda ver la cotización y que los datos coincidan con la base;
// después envía y deja en bitácora quién, a qué correo, fecha y hora, y si Gmail respondió éxito o error.
import { createClient } from 'npm:@supabase/supabase-js@2';
import nodemailer from 'npm:nodemailer@6.9.16';
import {
  asunto, correoValido, htmlCotizacion, normaliza, revisarCoincidencia, textoCotizacion,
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
      admin.rpc('registrar_envio_cotizacion', { p_usuario: usuario, p_id: id, p_correo: correo, p_exito: exito, p_detalle: detalle, p_datos: { proveedor: 'gmail', ...datos } });

    // PDF del documento formal que dibuja la app (opcional; máximo ~6 MB).
    const pdf = typeof cuerpo?.pdf_base64 === 'string' && cuerpo.pdf_base64.startsWith('JVBER') && cuerpo.pdf_base64.length < 8_000_000 ? cuerpo.pdf_base64 : null;
    const falla = revisarCoincidencia({ ...cuerpo, correo }, cot);
    if (falla) { await registra(false, falla); return responde({ error: falla }, 400); }

    const gmailUsuario = (Deno.env.get('GMAIL_USUARIO') ?? '').trim();
    const gmailClave = (Deno.env.get('GMAIL_APP_PASSWORD') ?? '').replace(/\s+/g, '');
    if (!gmailUsuario || !gmailClave) {
      const m = 'Faltan los secretos GMAIL_USUARIO y GMAIL_APP_PASSWORD en Supabase.';
      await registra(false, m); return responde({ error: m }, 500);
    }
    try {
      // Puerto 465 (SSL): Supabase bloquea 25 y 587 en las Edge Functions.
      const t = nodemailer.createTransport({ host: 'smtp.gmail.com', port: 465, secure: true, auth: { user: gmailUsuario, pass: gmailClave } });
      const info = await t.sendMail({
        from: `"${(Deno.env.get('CORREO_NOMBRE') ?? 'DRM Medical').replace(/"/g, '')}" <${gmailUsuario}>`,
        to: correo, subject: asunto(cot), html: htmlCotizacion(cot), text: textoCotizacion(cot),
        attachments: pdf ? [{ filename: `${cot.folio}.pdf`, content: pdf, encoding: 'base64', contentType: 'application/pdf' }] : [],
      });
      await registra(true, `Gmail ${info.messageId ?? ''}${pdf ? ' · con PDF' : ' · sin PDF'}`.trim());
      return responde({ ok: true, id: info.messageId ?? null, correo });
    } catch (e) {
      const m = (e as Error).message;
      const detalle = /Invalid login|BadCredentials|535/i.test(m)
        ? 'Gmail rechazó el acceso: revisa GMAIL_USUARIO y la contraseña de aplicación.' : `Gmail: ${m}`;
      await registra(false, detalle);
      return responde({ error: `No se envió. ${detalle}` }, 502);
    }
  } catch (e) {
    return responde({ error: (e as Error).message }, 500);
  }
});
