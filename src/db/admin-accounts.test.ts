import { describe, expect, it } from 'vitest';
import {
  adminAuditView,
  hashPassword,
  isEmail,
  normalizeEmail,
  PASSWORD_MAX_LENGTH,
  passwordProblem,
  verifyPassword,
} from './admin-accounts';

describe('admin passwords', () => {
  it('need at least 12 characters, at most 200, and not the email', () => {
    expect(passwordProblem('short-pass1', 'a@example.com')).toBe('too_short');
    expect(passwordProblem('x'.repeat(PASSWORD_MAX_LENGTH + 1), 'a@example.com')).toBe('too_long');
    expect(passwordProblem(' Owner@Example.com ', 'owner@example.com')).toBe('same_as_email');
    expect(passwordProblem('teff onions coffee', 'owner@example.com')).toBeNull();
  });

  it('are stored as argon2id hashes that match only the same password', async () => {
    const hash = await hashPassword('teff onions coffee');
    expect(hash).toMatch(/^\$argon2id\$v=19\$m=19456,t=2,p=1\$[A-Za-z0-9+/]+\$[A-Za-z0-9+/]+$/);
    expect(hash).not.toContain('teff');
    expect(await verifyPassword('teff onions coffee', hash)).toBe(true);
    expect(await verifyPassword('teff onions coffeE', hash)).toBe(false);
    // A random salt: the same password hashes differently every time.
    expect(await hashPassword('teff onions coffee')).not.toBe(hash);
  });

  it('never match a damaged hash or an overlong password', async () => {
    const hash = await hashPassword('teff onions coffee');
    expect(await verifyPassword('teff onions coffee', hash.slice(0, -4))).toBe(false);
    expect(await verifyPassword('teff onions coffee', 'plain text')).toBe(false);
    expect(await verifyPassword('x'.repeat(PASSWORD_MAX_LENGTH + 1), hash)).toBe(false);
  });
});

describe('admin emails', () => {
  it('are compared trimmed and in small letters', () => {
    expect(normalizeEmail('  Owner@Example.COM ')).toBe('owner@example.com');
  });

  it('must look like an address', () => {
    expect(isEmail('owner@example.com')).toBe(true);
    expect(isEmail('owner@localhost')).toBe(false);
    expect(isEmail('owner example.com')).toBe(false);
    expect(isEmail('@example.com')).toBe(false);
    expect(isEmail(`${'a'.repeat(250)}@example.com`)).toBe(false);
  });
});

describe('the audit log view of an admin', () => {
  it('never holds the password hash', () => {
    const user = {
      email: 'owner@example.com',
      name: 'Owner',
      role: 'owner',
      isActive: true,
      passwordHash: '$argon2id$v=19$secret',
      mustChangePassword: false,
    };
    const view = adminAuditView(user);
    expect(view).toEqual({ email: 'owner@example.com', name: 'Owner', role: 'owner', isActive: true });
    expect(JSON.stringify(view)).not.toContain('argon2id');
  });
});
