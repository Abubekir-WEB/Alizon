import { notFound } from 'next/navigation';

// Any address under a language prefix that matches no page (e.g. /om/xyz)
// shows the translated not-found page from ../not-found.tsx, with status 404.
export default function UnknownPage() {
  notFound();
}
