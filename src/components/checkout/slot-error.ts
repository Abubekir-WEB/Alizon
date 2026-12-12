'use client';

import { createContext } from 'react';

/**
 * The delivery-time picker's error, kept by the checkout form (its own check
 * or the server's answer). The picker shows it and clears it once a time is
 * chosen. CheckoutForm provides it; outside a form there is none.
 */
export type SlotError = { message: string | undefined; clear: () => void };

export const SlotErrorContext = createContext<SlotError>({ message: undefined, clear: () => {} });
