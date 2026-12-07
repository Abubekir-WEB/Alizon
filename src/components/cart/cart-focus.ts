// Where keyboard focus goes after Remove or Undo on the cart page. The tapped
// button disappears with the server's answer (the line becomes an "Undo" row,
// or the row becomes a line again), and focus would fall back to the top of
// the page. So the button asks, just before the change is sent, that the row
// replacing it takes focus when it appears. Only that one row, only once.

type Target = 'undo' | 'line';

let request: { productId: number; target: Target } | null = null;

/** Asks the row that will replace this one to take focus when it appears. */
export function requestFocus(productId: number, target: Target): void {
  request = { productId, target };
}

/** Forgets the request (the change failed, so nothing will replace the row). */
export function cancelFocusRequest(): void {
  request = null;
}

/** True once for the row that was asked for: it should take focus now. */
export function takeFocusRequest(productId: number, target: Target): boolean {
  if (request?.productId !== productId || request.target !== target) return false;
  request = null;
  return true;
}
