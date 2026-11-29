export type Locale = 'de' | 'en' | 'es' | 'fr' | 'it' | 'pt';

export type AuthView = 'login' | 'register' | 'forgot' | 'reset-sent'
  | 'verify-email' | 'reset-success' | 'expired-link' | 'customer-access';

export interface AuthAssets {
  login: string;
  register: string;
  recovery: string;
  welcome: string;
  logo?: string;
}

/** Connect these operations to the existing auth implementation. */
export interface AuthAdapter {
  signIn(email: string, password: string): Promise<void>;
  register(input: { name: string; email: string; password: string; locale: Locale }): Promise<void>;
  /**
   * Must use an enumeration-protected reset flow. Resolve for accepted requests
   * without exposing whether an address exists; reject network/rate-limit failures.
   * Set the email language through the existing auth provider before requesting.
   */
  resetPassword(email: string, locale: Locale): Promise<void>;
  signInWithGoogle?(): Promise<void>;
  customerAccess?(email: string, locale: Locale): Promise<void>;
  resendVerification?(): Promise<void>;
}

export interface AuthExperienceProps {
  locale: Locale;
  view: AuthView;
  onViewChange(view: AuthView): void;
  assets: AuthAssets;
  adapter?: AuthAdapter;
  /**
   * Called after a sign-in, registration or Google operation resolves. The host
   * must inspect its provider's current session and verification state before
   * routing. Registration does not itself prove that email verification is
   * required, complete, or that a session was issued. The host can set the
   * controlled view to 'verify-email' only when its actual policy requires it.
   */
  onAuthenticated?(): void;
  homeHref: string;
  quoteHref: string;
  privacyHref: string;
  demo?: boolean;
  onDemoEnter?(): void;
}

export interface AccountButtonProps {
  locale: Locale;
  /** Unresolved public navigation stays neutral without starting the SDK. */
  status: 'unresolved' | 'loading' | 'guest' | 'authenticated';
  name?: string;
  loginHref: string;
  registerHref: string;
  dashboardHref: string;
  accountHref?: string;
  onSignOut?(): Promise<void>;
}
