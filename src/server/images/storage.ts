import 'server-only';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { sha256Hex, signRequest } from './sigv4';

// Where product photos are kept (Milestone 4). Two drivers behind one
// interface:
// - 'r2': Cloudflare R2 (S3-compatible), signed with SigV4 by ./sigv4.ts. The
//   shop shows photos from R2_PUBLIC_URL (the bucket's public address).
// - 'local': files in IMAGE_LOCAL_DIR (default .data/images), served by
//   /media/[...key]. For development and tests only: a server on Vercel has no
//   lasting disk.
// IMAGE_STORAGE picks one; without it, development and tests use 'local' and
// production refuses uploads (src/lib/image-url.ts reads the same variables).

export type ImageStorage = {
  put(key: string, body: Uint8Array, contentType: string): Promise<void>;
};

/** Keys look like products/<32 hex>-<width>.webp (or banners/…): nothing else is written or served. */
export const IMAGE_FILE_KEY = /^(products|banners)\/[0-9a-f]{32}-(320|960)\.webp$/;

export function storageDriver(): 'r2' | 'local' | null {
  const driver = process.env.IMAGE_STORAGE;
  if (driver === 'r2' || driver === 'local') return driver;
  return process.env.NODE_ENV === 'production' ? null : 'local';
}

// The local driver's files are photos written at run time, never part of the
// build: the turbopackIgnore comments keep `next build` from tracing (and
// shipping) the whole project because of these run-time paths.
export function localImageDir(): string {
  return resolve(/*turbopackIgnore: true*/ process.env.IMAGE_LOCAL_DIR || join(/*turbopackIgnore: true*/ process.cwd(), '.data', 'images'));
}

/** Reads a stored file for /media (local driver only); null if there is none. */
export async function readLocalImage(key: string): Promise<Uint8Array | null> {
  if (storageDriver() !== 'local' || !IMAGE_FILE_KEY.test(key)) return null;
  try {
    return await readFile(/*turbopackIgnore: true*/ join(localImageDir(), key));
  } catch {
    return null;
  }
}

const localStorage: ImageStorage = {
  async put(key, body) {
    if (!IMAGE_FILE_KEY.test(key)) throw new Error('Bad image key');
    const path = join(/*turbopackIgnore: true*/ localImageDir(), key);
    await mkdir(/*turbopackIgnore: true*/ dirname(path), { recursive: true });
    await writeFile(/*turbopackIgnore: true*/ path, body);
  },
};

function r2Storage(): ImageStorage {
  const accountId = process.env.R2_ACCOUNT_ID;
  const accessKeyId = process.env.R2_ACCESS_KEY_ID;
  const secretAccessKey = process.env.R2_SECRET_ACCESS_KEY;
  const bucket = process.env.R2_BUCKET;
  if (!accountId || !accessKeyId || !secretAccessKey || !bucket) {
    throw new Error('R2_ACCOUNT_ID, R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY and R2_BUCKET must be set');
  }
  return {
    async put(key, body, contentType) {
      if (!IMAGE_FILE_KEY.test(key)) throw new Error('Bad image key');
      const url = new URL(`https://${accountId}.r2.cloudflarestorage.com/${bucket}/${key}`);
      const headers = signRequest({
        method: 'PUT',
        url,
        headers: {
          'content-type': contentType,
          // Keys are never reused (a new photo gets a new key).
          'cache-control': 'public, max-age=31536000, immutable',
        },
        payloadHash: sha256Hex(body),
        accessKeyId,
        secretAccessKey,
        region: 'auto',
        service: 's3',
        now: new Date(),
      });
      delete headers.host;
      const response = await fetch(url, {
        method: 'PUT',
        headers,
        body: new Blob([new Uint8Array(body)]),
        signal: AbortSignal.timeout(30_000),
      });
      // The answer may name the bucket or account: only its status is logged.
      if (!response.ok) throw new Error(`R2 upload failed with status ${response.status}`);
    },
  };
}

/** The configured storage, or null when uploads are not set up (production without IMAGE_STORAGE). */
export function imageStorage(): ImageStorage | null {
  const driver = storageDriver();
  if (driver === 'r2') return r2Storage();
  if (driver === 'local') return localStorage;
  return null;
}
