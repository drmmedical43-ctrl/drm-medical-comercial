import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { VitePWA } from 'vite-plugin-pwa';

export default defineConfig({
  plugins: [
    react(),
    VitePWA({
      registerType: 'autoUpdate',
      includeAssets: ['logo-drm.png', 'logo-cotizacion.jpg', 'fuentes/*.woff2', 'icon-192.png', 'icon-512.png'],
      manifest: {
        name: 'DRM Medical — App Comercial',
        short_name: 'DRM Medical',
        description: 'Cotizaciones, solicitudes, envíos y cobranza de DRM Medical',
        theme_color: '#003060',
        background_color: '#d0e0f0',
        display: 'standalone',
        start_url: '/',
        lang: 'es-MX',
        icons: [
          { src: 'icon-192.png', sizes: '192x192', type: 'image/png' },
          { src: 'icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any maskable' },
        ],
      },
      workbox: { navigateFallbackDenylist: [/^\/api/] },
    }),
  ],
});
