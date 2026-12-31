import type { Metadata, Viewport } from 'next';
import { Geist, Geist_Mono } from 'next/font/google';
import type { ReactNode } from 'react';
import { SiteFooter } from '@/components/site-footer';
import { Portuguese } from '@/lib/language/portuguese';
import { getLanguage } from '@/lib/language/server';
import './globals.css';

const geistSans = Geist({ subsets: ['latin'], variable: '--font-geist-sans' });
const geistMono = Geist_Mono({ subsets: ['latin'], variable: '--font-geist-mono' });

export const metadata: Metadata = {
  title: {
    default: 'NOVA',
    template: '%s | NOVA',
  },
  description: 'Workouts, set logging and weekly check-ins between clients and their coaches.',
  applicationName: 'NOVA',
  appleWebApp: {
    capable: true,
    title: 'NOVA',
    statusBarStyle: 'default',
  },
  icons: {
    apple: '/icons/icon-192.png',
  },
};

export const viewport: Viewport = {
  themeColor: '#0f424b',
  width: 'device-width',
  initialScale: 1,
};

export default async function RootLayout({ children }: { children: ReactNode }) {
  const portuguese = (await getLanguage()) === 'pt';
  const page = (
    <>
      {children}
      <SiteFooter />
    </>
  );
  return (
    <html lang={portuguese ? 'pt-BR' : 'en'} className={`${geistSans.variable} ${geistMono.variable}`}>
      <body>{portuguese ? <Portuguese>{page}</Portuguese> : page}</body>
    </html>
  );
}
