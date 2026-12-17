import { describe, expect, it } from 'vitest';
import { type Admin, AdminAuthError, checkAccess } from './auth';
import { can, PERMISSIONS, type Permission } from './permissions';

const STAFF_MAY: Permission[] = [
  'orders.view',
  'orders.update',
  'orders.markPaid',
  'orders.cancel',
  'stock.adjust',
  'banners.edit',
  'account.self',
];

const admin = (extra: Partial<Admin> = {}): Admin => ({
  id: 1,
  name: 'Test',
  email: 'test@example.com',
  role: 'staff',
  mustChangePassword: false,
  ...extra,
});

function outcome(run: () => unknown): string {
  try {
    run();
  } catch (error) {
    if (error instanceof AdminAuthError) return error.problem;
    throw error;
  }
  return 'allowed';
}

describe('admin roles', () => {
  it('let the owner do everything', () => {
    for (const permission of PERMISSIONS) expect(can('owner', permission), permission).toBe(true);
  });

  it('keep closing a payment review, the payment settings and the message settings to the owner', () => {
    for (const permission of ['payments.review', 'payments.settings', 'messages.settings'] as const) {
      expect(PERMISSIONS).toContain(permission);
      expect(can('owner', permission), permission).toBe(true);
      expect(can('staff', permission), permission).toBe(false);
    }
  });

  it('let staff draft banners and only the owner approve them', () => {
    expect(can('staff', 'banners.edit')).toBe(true);
    expect(can('staff', 'banners.approve')).toBe(false);
    expect(can('owner', 'banners.approve')).toBe(true);
  });

  it('let staff handle orders, stock and banner drafts only', () => {
    for (const permission of PERMISSIONS) {
      expect(can('staff', permission), permission).toBe(STAFF_MAY.includes(permission));
    }
  });
});

describe('checking access', () => {
  it('refuses anyone not signed in', () => {
    expect(outcome(() => checkAccess(null, 'orders.view'))).toBe('unauthenticated');
  });

  it('refuses staff what only owners may do', () => {
    for (const permission of ['users.manage', 'catalog.manage', 'delivery.manage', 'audit.view'] as const) {
      expect(outcome(() => checkAccess(admin(), permission)), permission).toBe('forbidden');
    }
    expect(outcome(() => checkAccess(admin(), 'orders.markPaid'))).toBe('allowed');
  });

  it('lets an admin with a temporary password only choose a new one', () => {
    const temporary = admin({ role: 'owner', mustChangePassword: true });
    expect(outcome(() => checkAccess(temporary, 'orders.view'))).toBe('must_change_password');
    expect(outcome(() => checkAccess(temporary, 'users.manage'))).toBe('must_change_password');
    expect(checkAccess(temporary, 'account.self')).toBe(temporary);
  });
});
