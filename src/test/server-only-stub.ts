// Vitest stand-in for the `server-only` import. In the app, Next.js resolves
// `server-only` itself and fails the build if a Client Component imports a
// server module. Tests run on the server, so the import does nothing here.
export {};
