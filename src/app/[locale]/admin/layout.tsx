import type { Metadata } from 'next';
import type { ReactNode } from 'react';

// Admin pages (Milestone 4) read the session cookie before anything else, so
// they render per request and block until ready instead of streaming a shell
// (`instant = false`). Search engines are told to stay out (also robots.txt
// and the X-Robots-Tag header, next.config.ts).
export const instant = false;

export const metadata: Metadata = { robots: { index: false, follow: false } };

export default function AdminLayout({ children }: { children: ReactNode }) {
  return children;
}
