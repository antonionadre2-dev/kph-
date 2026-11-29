import type { Request } from 'express';
import type { Actor } from '../shared/invoice.js';
import { InvoiceError } from './model.js';

export interface FirebaseAuthAdminPort {
  verifyIdToken(token: string, checkRevoked: true): Promise<{ uid: string }>;
}
/** Reuses an initialized firebase-admin Auth instance. The owner role is resolved on the
 * server, never from a URL, request body, localStorage or a caller-supplied role header. */
export function firebaseActorVerifier(options: {
  auth: FirebaseAuthAdminPort;
  isOwnerUid: (uid: string) => Promise<boolean>;
  /** Adapter to the ALREADY EXISTING guest/session link verification. It must verify
   * signature, expiry/revocation and granted invoices. It must not trust raw query IDs. */
  verifyExistingGuestAccess?: (request: Request) => Promise<Actor | undefined>;
}) {
  return async (request: Request): Promise<Actor> => {
    const authorization = request.header('authorization');
    if (authorization?.startsWith('Bearer ')) {
      try {
        const identity = await options.auth.verifyIdToken(authorization.slice(7), true);
        if (!identity.uid) throw new Error('Missing UID');
        return { uid: identity.uid, role: await options.isOwnerUid(identity.uid) ? 'owner' : 'customer' };
      } catch { throw new InvoiceError('UNAUTHENTICATED', 401); }
    }
    const guest = await options.verifyExistingGuestAccess?.(request);
    if (guest?.uid && guest.role === 'guest' && Array.isArray(guest.invoiceIds)) return guest;
    throw new InvoiceError('UNAUTHENTICATED', 401);
  };
}
