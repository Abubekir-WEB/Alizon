import type { ReactNode } from 'react';
import { ShopFooter } from '@/components/shop/shop-footer';

/** Shop pages: each page renders its own header (it needs the page's address); the footer is shared. */
export default function ShopLayout({ children }: { children: ReactNode }) {
  return (
    <>
      {children}
      <ShopFooter />
    </>
  );
}
