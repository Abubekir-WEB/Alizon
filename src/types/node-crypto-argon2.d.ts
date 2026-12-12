// Node 24.7 added crypto.argon2 (used by src/db/admin-accounts.ts), but the
// project's @types/node is 22. This declares only what the app uses, as
// Node's documentation describes it; delete it when @types/node is 24.7 or later.
declare module 'node:crypto' {
  type Argon2Algorithm = 'argon2d' | 'argon2i' | 'argon2id';
  interface Argon2Parameters {
    message: string | NodeJS.ArrayBufferView;
    nonce: string | NodeJS.ArrayBufferView;
    parallelism: number;
    tagLength: number;
    /** KiB. */
    memory: number;
    passes: number;
    secret?: NodeJS.ArrayBufferView;
    associatedData?: NodeJS.ArrayBufferView;
  }
  function argon2(
    algorithm: Argon2Algorithm,
    parameters: Argon2Parameters,
    callback: (error: Error | null, derivedKey: Buffer) => void,
  ): void;
}
