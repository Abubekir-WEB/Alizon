// What each admin role may do (Milestone 4). Every admin server function
// checks one of these through authorize() (./auth.ts); the pages only hide
// what a role can't use. Owner: everything. Staff: orders, stock and banner drafts.

export type AdminRole = 'owner' | 'staff';

export const PERMISSIONS = [
  /** See the dashboard, orders, packing slips and the day's deliveries. */
  'orders.view',
  /** Move an order on (packing, out for delivery, delivered). */
  'orders.update',
  /**
   * Mark a bank transfer as paid, with its reference; ask Chapa again about
   * an online payment; confirm a cash order by phone and mark its cash
   * collected (Milestone 5).
   */
  'orders.markPaid',
  'orders.cancel',
  /** See products and stock history; change stock with a reason. */
  'stock.adjust',
  /** Products and categories: create, edit, prices, images, hide, delete, CSV, bulk prices. */
  'catalog.manage',
  /** Delivery areas, times and the weekly template. */
  'delivery.manage',
  /** Add admins, change their role, reset passwords, deactivate. */
  'users.manage',
  'audit.view',
  /** Close a payment that needs review, with a note (Milestone 5). */
  'payments.review',
  /** The bank account, cash on delivery rules and payment windows (Milestone 5). */
  'payments.settings',
  /** Customer message templates and the shop's contact phone and Telegram (Milestone 6). */
  'messages.settings',
  /** Seasonal banners: create, edit, add a picture, archive (the owner approves). */
  'banners.edit',
  /** Approve a banner or send it back, and force one on or off. */
  'banners.approve',
  /** Change one's own password (allowed even while a new one is required). */
  'account.self',
] as const;
export type Permission = (typeof PERMISSIONS)[number];

const STAFF: ReadonlySet<Permission> = new Set<Permission>([
  'orders.view',
  'orders.update',
  'orders.markPaid',
  'orders.cancel',
  'stock.adjust',
  'banners.edit',
  'account.self',
]);

export function can(role: AdminRole, permission: Permission): boolean {
  if (role === 'owner') return true;
  return STAFF.has(permission);
}
