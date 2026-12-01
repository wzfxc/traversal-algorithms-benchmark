import { uk } from '@pathfinding/shared';
import type { Metadata } from 'next';
import type { ReactNode } from 'react';

import { Nav } from '@/components/nav';
import { Providers } from '@/components/providers';
import { THEME_SCRIPT } from '@/lib/theme';

import './globals.css';

export const metadata: Metadata = {
  title: uk.app.title,
  description: uk.app.description,
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="uk" suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: THEME_SCRIPT }} />
      </head>
      <body className="min-h-screen antialiased">
        <Providers>
          <Nav />
          <main className="mx-auto max-w-[1700px] px-6 py-4">{children}</main>
        </Providers>
      </body>
    </html>
  );
}
