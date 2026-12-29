import type { Metadata } from 'next';
import './globals.css';
import './theme.css';

export const metadata: Metadata = {
  title: 'Megan — AI Workspace',
  description: 'Think, create and build with a flexible AI workspace for OpenRouter and Google AI Studio.',
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className="dark">
      <head><link rel="preload" href="/megan-template/i7dPIFZifjKcF5UAWdDRYEF8RQ.woff2" as="font" type="font/woff2" crossOrigin="anonymous"/></head>
      <body className="antialiased min-h-screen">
        {children}
      </body>
    </html>
  );
}
