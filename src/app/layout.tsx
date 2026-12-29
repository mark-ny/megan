import type { Metadata } from 'next';
import './globals.css';

export const metadata: Metadata = {
  title: 'FreeStack AI — OpenRouter & Google AI Studio Workspace',
  description: 'Full-stack AI workspace powered by Vercel and Neon Postgres for the best free OpenRouter and Google AI Studio models.',
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className="dark">
      <body className="bg-slate-50 text-slate-900 dark:bg-surface-dark dark:text-slate-100 antialiased min-h-screen">
        {children}
      </body>
    </html>
  );
}
