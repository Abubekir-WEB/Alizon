import { notFound } from 'next/navigation';
import { notFoundMetadata } from '@/lib/not-found-metadata';

// Any address under a language prefix that matches no page (e.g. /om/xyz)
// shows the translated not-found page from ../not-found.tsx, with status 404.
// The tab title comes from this page's metadata, so it is set here.
export const generateMetadata = notFoundMetadata;

export default function UnknownPage() {
  notFound();
}
