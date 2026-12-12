import { readFileSync } from 'node:fs';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { VitePWA } from 'vite-plugin-pwa';

const packageJson = JSON.parse(
  readFileSync(new URL('./package.json', import.meta.url), 'utf8')
) as { version?: string };

export default defineConfig({
  base: process.env.VITE_BASE_PATH || '/',
  define: {
    __WEBSCAD_VERSION__: JSON.stringify(packageJson.version || '1.0.0')
  },
  plugins: [
    tailwindcss(),
    react(),
    VitePWA({
      registerType: 'autoUpdate',
      includeAssets: ['favicon.ico', 'apple-touch-icon.png', 'icons/*', 'openscad/*'],
      manifest: {
        name: 'WebSCAD - OpenSCAD Web & Mobile',
        short_name: 'WebSCAD',
        description: 'Touch-optimized Web & Mobile OpenSCAD CAD editor with fast 3D preview and customizer',
        theme_color: '#0f172a',
        background_color: '#0f172a',
        start_url: './',
        scope: './',
        display: 'standalone',
        orientation: 'any',
        icons: [
          {
            src: 'icon-192.png',
            sizes: '192x192',
            type: 'image/png'
          },
          {
            src: 'icon-512.png',
            sizes: '512x512',
            type: 'image/png'
          }
        ]
      },
      workbox: {
        maximumFileSizeToCacheInBytes: 25 * 1024 * 1024, // 25MB for openscad.wasm (11MB)
        globPatterns: ['**/*.{js,css,html,ico,png,svg,wasm,ttf}']
      }
    })
  ],
  server: {
    host: true, // Listen on 0.0.0.0 so phone in local network can connect
    port: 5173,
    allowedHosts: true
  },
  preview: {
    host: true,
    port: 4173,
    allowedHosts: true
  }
});
