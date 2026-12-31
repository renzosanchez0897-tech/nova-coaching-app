import type { MetadataRoute } from 'next';

// Web app manifest for the home-screen install. The start URL opens the client Home.
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: 'NOVA',
    short_name: 'NOVA',
    description: 'Workouts, set logging and weekly check-ins with your coach.',
    start_url: '/app/home',
    scope: '/',
    display: 'standalone',
    background_color: '#f5f7f7',
    theme_color: '#0f424b',
    icons: [
      { src: '/icons/icon-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
      { src: '/icons/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
      { src: '/icons/icon-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
    ],
  };
}
