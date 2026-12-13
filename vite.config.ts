import path from 'path';
import { execFileSync, execSync } from 'node:child_process';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { defineConfig } from 'vite';
import react, { reactCompilerPreset } from '@vitejs/plugin-react';
import babel from '@rolldown/plugin-babel';
import { VitePWA } from 'vite-plugin-pwa';
import packageJson from './package.json' with { type: 'json' };

const getBuildCommit = () => {
  const envCommit = process.env.COOLIFY_GIT_COMMIT_SHA || process.env.GITHUB_SHA;
  if (envCommit) return envCommit.slice(0, 7);

  try {
    return execSync('git rev-parse --short HEAD 2>/dev/null', { encoding: 'utf8' }).trim();
  } catch {
    return new Date()
      .toISOString()
      .replace(/[-:T.Z]/g, '')
      .slice(0, 12);
  }
};

const buildCommit = getBuildCommit();
const buildDate = new Date().toISOString();

export default defineConfig({
  define: {
    __APP_VERSION__: JSON.stringify(packageJson.version),
    __APP_BUILD_COMMIT__: JSON.stringify(buildCommit),
    __APP_BUILD_DATE__: JSON.stringify(buildDate),
  },
  server: {
    port: 3001,
    host: '0.0.0.0',
  },
  plugins: [
    {
      name: 'ffbb-matches-dev-api',
      configureServer(server) {
        const handleFfbbRequest = async (req: IncomingMessage, res: ServerResponse) => {
          try {
            const url = new URL(req.url || '', `http://${req.headers.host || 'localhost'}`);
            const team = url.searchParams.get('team') || '';
            if (team && !/^[\p{L}\p{N}\s_-]{1,80}$/u.test(team)) {
              res.statusCode = 400;
              res.setHeader('Content-Type', 'application/json');
              res.end(JSON.stringify({ error: 'Filtre équipe invalide' }));
              return;
            }
            const args = ['scripts/export_ffbb_json.py'];
            if (team) args.push('--team', team);
            const output = execFileSync('./.venv/bin/python', args, { encoding: 'utf8' });
            res.setHeader('Content-Type', 'application/json');
            res.end(output);
          } catch (err: unknown) {
            const message = err instanceof Error ? err.message : 'Erreur FFBB Data Client';
            res.statusCode = 500;
            res.setHeader('Content-Type', 'application/json');
            res.end(JSON.stringify({ error: message }));
          }
        };

        server.middlewares.use('/api/ffbb-matches', handleFfbbRequest);
        server.middlewares.use('/api/v1/club/9326/matches', handleFfbbRequest);
      },
    },
    react(),
    babel({ presets: [reactCompilerPreset()] }),
    VitePWA({
      registerType: 'prompt',
      includeAssets: [
        'logo-scba.webp',
        'favicon.ico',
        'favicon-16x16.png',
        'favicon-32x32.png',
        'favicon-48x48.png',
        'favicon-96x96.png',
        'apple-touch-icon.png',
        'pwa-192x192.png',
        'pwa-512x512.png',
        'pwa-192x192.webp',
      ],
      devOptions: {
        enabled: false,
      },
      manifest: {
        id: '/',
        name: 'SCBA Bénévoles',
        short_name: 'SCBA',
        description: 'Gestion du bénévolat - Stade Clermontois Basket Auvergne',
        lang: 'fr',
        dir: 'ltr',
        theme_color: '#272890',
        background_color: '#efe9f0',
        display: 'standalone',
        orientation: 'portrait-primary',
        start_url: '/?source=pwa',
        scope: '/',
        categories: ['sports', 'utilities'],
        shortcuts: [
          {
            name: 'Matchs à venir',
            short_name: 'Matchs',
            description: 'Voir la liste des prochains matchs et besoins bénévoles',
            url: '/?source=shortcut',
            icons: [{ src: '/pwa-192x192.png', sizes: '192x192', type: 'image/png' }],
          },
          {
            name: 'Planning & Calendrier',
            short_name: 'Planning',
            description: 'Consulter la grille de planning des matchs',
            url: '/?tab=planning&source=shortcut',
            icons: [{ src: '/pwa-192x192.png', sizes: '192x192', type: 'image/png' }],
          },
        ],
        screenshots: [
          {
            src: '/screenshot-hero.webp',
            sizes: '2560x1358',
            type: 'image/webp',
            form_factor: 'wide',
            label: 'Tableau de bord des bénévoles SCBA',
          },
          // TODO: no real portrait/mobile screenshot exists yet — the previous
          // 'narrow' entry reused this same landscape file mislabeled as
          // 720x1280, which is spec-invalid and gets silently dropped/ignored
          // by browsers. Add a genuine ~750x1334 portrait capture here once
          // available so the Android/desktop install card shows a mobile preview.
        ],
        icons: [
          {
            src: '/pwa-192x192.png',
            sizes: '192x192',
            type: 'image/png',
            purpose: 'any',
          },
          {
            src: '/pwa-512x512.png',
            sizes: '512x512',
            type: 'image/png',
            purpose: 'any',
          },
          // 'maskable' purpose intentionally omitted: this artwork (golden ring)
          // runs to within ~1-2% of the canvas edge with no safe-zone padding,
          // so Android's circular/squircle icon mask would crop it badly.
          // Falsely advertising it as maskable is worse than not declaring it —
          // Android falls back to its own safe treatment of an 'any' icon.
          // To get a proper adaptive icon: generate a 512x512 variant with the
          // mark confined to the center 80% (410px circle) and a solid
          // background fill (e.g. #272890) in the outer margin, then re-add
          // purpose: 'maskable' entries pointing at that dedicated file.
        ],
      },
      workbox: {
        cleanupOutdatedCaches: true,
        clientsClaim: true,
        skipWaiting: true,
        navigateFallback: 'index.html',
        // Le handler Firebase Auth (/__/auth/*) doit atteindre le réseau (rewrite Vercel).
        navigateFallbackDenylist: [/^\/__\//],
        maximumFileSizeToCacheInBytes: 5 * 1024 * 1024, // 5 MB: ensure large bundles & fontsource fonts are precached
        // Precache essential files for offline support including self-hosted fonts
        globPatterns: ['**/*.{html,js,css,woff2,ico,png,svg,webp,webmanifest}'],
        // Runtime caching: FFBB data API resilient offline strategy + static assets (Firebase excluded)
        runtimeCaching: [
          {
            // OpenStreetMap tiles (gymnasiums & venues) - CacheFirst for resilient offline display in concrete halls
            urlPattern: /^https:\/\/[a-c]\.tile\.openstreetmap\.org\/.*/i,
            handler: 'CacheFirst',
            options: {
              cacheName: 'osm-tiles-cache',
              expiration: {
                maxEntries: 200,
                maxAgeSeconds: 30 * 24 * 60 * 60, // 30 days
              },
              cacheableResponse: {
                statuses: [0, 200],
              },
            },
          },
          {
            // FFBB API - NetworkFirst with 8s timeout, 7 days TTL (network handles freshness, cache provides offline safety)
            urlPattern:
              /^https:\/\/ffbb-api\.desimone\.fr\/.*|^\/api\/(v1\/club\/|ffbb-matches).*/i,
            handler: 'NetworkFirst',
            options: {
              cacheName: 'ffbb-api-cache',
              networkTimeoutSeconds: 8,
              expiration: {
                maxEntries: 100,
                maxAgeSeconds: 604800, // 7 days (604800s)
              },
              cacheableResponse: {
                statuses: [0, 200],
              },
            },
          },
          {
            // FFBB Club Logos Proxy (/api/v1/assets/<uuid>) - CacheFirst for instant rendering & offline support
            urlPattern: /\/api\/v1\/assets\/[0-9a-fA-F-]{36}/i,
            handler: 'CacheFirst',
            options: {
              cacheName: 'ffbb-assets-cache',
              expiration: {
                maxEntries: 200,
                maxAgeSeconds: 30 * 24 * 60 * 60, // 30 days
              },
              cacheableResponse: {
                statuses: [0, 200],
              },
            },
          },
          {
            // Images & self-hosted fonts - CacheFirst for instant offline rendering
            urlPattern: /\.(?:png|jpg|jpeg|svg|gif|ico|webp|woff2?|woff|ttf|eot)$/i,
            handler: 'CacheFirst',
            options: {
              cacheName: 'static-assets-cache',
              expiration: {
                maxEntries: 100,
                maxAgeSeconds: 30 * 24 * 60 * 60, // 30 days
              },
              cacheableResponse: {
                statuses: [0, 200],
              },
            },
          },
          {
            // Versioned JS/CSS bundles - StaleWhileRevalidate
            urlPattern: /\.(?:js|css)$/i,
            handler: 'StaleWhileRevalidate',
            options: {
              cacheName: 'assets-cache',
              expiration: {
                maxEntries: 50,
                maxAgeSeconds: 30 * 24 * 60 * 60, // 30 days
              },
              cacheableResponse: {
                statuses: [0, 200],
              },
            },
          },
        ],
      },
    }),
  ],
  resolve: {
    alias: {
      '@': path.resolve(import.meta.dirname, './src'),
    },
  },
  build: {
    cssCodeSplit: true,
    rollupOptions: {
      output: {
        manualChunks(id: string) {
          if (
            id.includes('node_modules/react') ||
            id.includes('node_modules/react-dom') ||
            id.includes('node_modules/scheduler')
          ) {
            return 'vendor-react';
          }
          // Split Firebase into sub-chunks: auth (rarely changes) vs firestore/storage
          // so a Firestore SDK update doesn't bust the auth chunk cache.
          if (
            id.includes('node_modules/firebase/auth') ||
            id.includes('node_modules/@firebase/auth')
          ) {
            return 'vendor-firebase-auth';
          }
          if (
            id.includes('node_modules/firebase/storage') ||
            id.includes('node_modules/@firebase/storage')
          ) {
            return 'vendor-firebase-storage';
          }
          if (
            id.includes('node_modules/firebase/firestore') ||
            id.includes('node_modules/@firebase/firestore')
          ) {
            return 'vendor-firebase-firestore';
          }
          if (id.includes('node_modules/firebase') || id.includes('node_modules/@firebase')) {
            return 'vendor-firebase-core';
          }
          if (
            id.includes('node_modules/framer-motion') ||
            id.includes('node_modules/lucide-react')
          ) {
            return 'vendor-ui';
          }
        },
      },
    },
  },
});
