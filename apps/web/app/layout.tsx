import './globals.css';
import { cookies } from 'next/headers';
import type { Metadata } from 'next';
import { I18nProvider, type Lang } from '@/lib/i18n';
import { DemoProvider } from '@/lib/demo';
import { Shell } from '@/components/Shell';

export const metadata: Metadata = {
  title: 'MuseStudio — fictional model & pose studio (18+)',
  description: 'AI-generated fictional adult models. 18+ only.',
  robots: { index: false, follow: false }, // only the gate is crawlable; no OG images
  other: { rating: 'adult', 'RATING': 'RTA-5042-1996-1400-1577-RTA' },
};

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  const lang = ((await cookies()).get('lang')?.value ?? 'en') as Lang;
  return (
    <html lang={lang}>
      <body className="font-sans antialiased">
        <I18nProvider initial={['en', 'zh', 'zh_tw', 'ja'].includes(lang) ? lang : 'en'}>
          <DemoProvider demo={['1', 'true'].includes(process.env.DEMO_MODE ?? '')}><Shell>{children}</Shell></DemoProvider>
        </I18nProvider>
      </body>
    </html>
  );
}
