# DRM Medical · App comercial v12

App web independiente: React + Vite + TypeScript, Supabase (Auth, Storage, RLS), Vercel. Se construye por fases.

## Base de datos
Supabase › SQL Editor, en orden: `supabase/v12/01…18` (`10_primer_director.sql` una vez). Todos se pueden volver a correr.
Edge Function del tipo de cambio: `supabase functions deploy tipo-cambio --no-verify-jwt` y el secreto `BANXICO_TOKEN`.
Reportes por fase: `docs/faseN/FASEN_ENTREGA.md`. Publicación en Vercel y revisión completa de casos: `docs/fase7/FASE7_ENTREGA.md`.
`supabase/pruebas/`: simulador local de Supabase y casos de prueba (no se pegan en Supabase).

## App
```bash
npm install
cp .env.example .env.local   # solo URL y clave publicable (anon); nunca service_role
npm run dev
npm test                      # lógica (con DRM_EXCEL=<ruta del Excel> prueba la importación real)
```
