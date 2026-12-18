'use client';

import { type ChangeEvent, useState } from 'react';

/** Photos larger than this (bytes or pixels on the long side) are shrunk in the browser first. */
const SHRINK_ABOVE_BYTES = 1_500_000;
const MAX_SIDE = 2000;

/**
 * The photo field of the product page's upload form. The form posts without
 * JavaScript too; with it, a big photo is shrunk to 2000 px and re-saved as
 * JPEG before it is sent, so a slow connection sends far less. The server
 * checks and resizes every photo either way.
 */
export function PhotoInput({ id, label, hint, shrinking }: { id: string; label: string; hint: string; shrinking: string }) {
  const [busy, setBusy] = useState(false);

  async function shrink(event: ChangeEvent<HTMLInputElement>) {
    const input = event.currentTarget;
    const file = input.files?.[0];
    if (!file || typeof createImageBitmap !== 'function' || typeof DataTransfer !== 'function') return;
    setBusy(true);
    try {
      const bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' });
      const scale = Math.min(1, MAX_SIDE / Math.max(bitmap.width, bitmap.height));
      if (scale === 1 && file.size <= SHRINK_ABOVE_BYTES) return;
      const canvas = document.createElement('canvas');
      canvas.width = Math.round(bitmap.width * scale);
      canvas.height = Math.round(bitmap.height * scale);
      canvas.getContext('2d')?.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
      bitmap.close();
      const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.88));
      if (!blob || blob.size >= file.size) return;
      const smaller = new File([blob], file.name.replace(/\.\w+$/, '') + '.jpg', { type: 'image/jpeg' });
      const list = new DataTransfer();
      list.items.add(smaller);
      input.files = list.files;
    } catch {
      // Not a picture the browser can read: send it as it is; the server answers.
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex flex-col gap-1">
      <label htmlFor={id} className="font-semibold">
        {label}
      </label>
      <p id={`${id}-hint`} className="text-sm text-on-surface-variant">
        {hint}
      </p>
      <input
        id={id}
        name="photo"
        type="file"
        accept="image/jpeg,image/png,image/webp"
        required
        aria-describedby={`${id}-hint`}
        onChange={shrink}
        className="min-h-12 w-full rounded-md border border-outline bg-surface px-3 py-2 file:me-3 file:min-h-10 file:rounded-md file:border-0 file:bg-surface-container-low file:px-3 file:font-semibold file:text-primary"
      />
      {busy && (
        <p role="status" className="text-sm">
          {shrinking}
        </p>
      )}
    </div>
  );
}
