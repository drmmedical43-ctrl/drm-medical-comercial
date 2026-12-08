# DRM Medical · App comercial v12

App web independiente: React + Vite + TypeScript, Supabase (Auth, Storage, RLS), Vercel. Se construye por fases.

## Base de datos
Supabase › SQL Editor, en orden: `supabase/v12/01…09`, y `10_primer_director.sql` una vez.
Reportes: `docs/fase1/FASE1_ENTREGA.md`, `docs/fase2/FASE2_ENTREGA.md`.
`supabase/pruebas/`: simulador local de Supabase y casos de prueba (no se pegan en Supabase).

## App
```bash
npm install
cp .env.example .env.local   # solo URL y clave publicable (anon); nunca service_role
npm run dev
npm test                      # lógica (con DRM_EXCEL=<ruta del Excel> prueba la importación real)
```
