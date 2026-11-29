/** Only a server-issued boolean custom claim can grant staff rights. */
export function isStaffIdentity(identity: { email?: string | null; emailVerified?: boolean; admin?: unknown } | null): boolean {
  if (!identity || identity.emailVerified !== true) return false;
  if (identity.admin === true) return true;
  return false;
}

/** Public service pages do not need to load Firebase or resolve a customer session. */
export function needsAuthSession(pathname: string): boolean {
  const path = pathname.replace(/^\/(en|es|fr|it|pt)(?=\/|$)/, '');
  return /^\/(login|register|dashboard|admin|customer-access|offerte|quote)(?:\/|$)/.test(path);
}
