import React, { createContext, useState, useContext, type ReactNode, type FC, useEffect, useRef } from 'react';
import { LOCALE_LOCATION_EVENT } from '../src/locale';
import { createAuthSession } from '../src/auth/session';
import { isStaffIdentity, needsAuthSession } from '../src/auth/access';
import { useTranslation } from '../i18n';
import { publicHref } from '../src/routing/site-paths';
import { registerAccountWithVerification, type VerificationEmailStatus } from '../src/auth/sign-in-help';
import { clearRegistrationDraft } from '../src/account/registration-draft';
import { clearPublicSessionHint, shouldStartAuthSession, syncPublicSessionHint } from '../src/auth/public-session-hint';
import {clearDashboardPreview} from '../src/dashboard/preview-cache';
import {clearInvoiceCache} from '../src/invoicing/session-cache';

interface User { name: string; email: string; uid?: string; emailVerified: boolean; staff: boolean }
interface AuthContextType {
  user: User | null; loading: boolean; resolved?: boolean;
  login: (email: string, pass: string) => Promise<User>;
  loginWithGoogle: () => Promise<User>;
  loginWithEmailLink: (email: string, link: string) => Promise<User>;
  logout: () => Promise<void>;
  register: (name: string, email: string, pass: string, language?: string) => Promise<User & { verificationEmail: VerificationEmailStatus }>;
}
const AuthContext = createContext<AuthContextType | null>(null);
type Runtime = typeof import('firebase/auth') & { auth: import('firebase/auth').Auth };
type AuthController = ReturnType<typeof createAuthSession<Runtime, import('firebase/auth').User, User>>;
/** Email links must reopen the app session after logout, just like password and Google sign-in. */
export function createEmailLinkLogin(controller: Pick<AuthController, 'authenticate'>) {
  return (email: string, link: string) => controller.authenticate(async sdk => {
    await sdk.setPersistence(sdk.auth, sdk.browserSessionPersistence);
    const person = (await sdk.signInWithEmailLink(sdk.auth, email, link)).user;
    await person.getIdToken(true);
    return person;
  });
}
let runtime: Promise<Runtime> | null = null;
function authRuntime(): Promise<Runtime> {
  if (!runtime) {
    const pending = Promise.all([import('firebase/auth'), import('../src/auth/firebase-client')]).then(([sdk, instance]) => ({ ...sdk, auth: instance.auth }));
    runtime = pending;
    void pending.catch(() => { if (runtime === pending) runtime = null; });
  }
  return runtime;
}
async function authenticatedUser(person: import('firebase/auth').User): Promise<User> {
  const claims = await person.getIdTokenResult();
  return {
    name: person.displayName || person.email || 'Client', email: person.email || '', uid: person.uid,
    emailVerified: person.emailVerified && claims.claims.email_verified === true,
    staff: isStaffIdentity({ email: person.email, emailVerified: person.emailVerified && claims.claims.email_verified === true, admin: claims.claims.admin }),
  };
}

export const AuthProvider: FC<{ children: ReactNode }> = ({ children }) => {
  const { language } = useTranslation();
  const [user, setUser] = useState<User | null>(null);
  // Public pages stay neutral until the existing, lazily started controller has
  // delivered an identity. Reading this flag never starts Firebase.
  const [resolved, setResolved] = useState(false);
  // Public pages keep the same neutral SSR/client state. Only the mounted
  // effect reads the technical hint; private routes retain their loading gate.
  const [loading, setLoading] = useState(() => typeof window !== 'undefined' && needsAuthSession(window.location.pathname));
  const session = useRef<AuthController | null>(null);
  if (!session.current) session.current = createAuthSession({
    load: authRuntime,
    subscribe: (sdk, receive, failed) => sdk.onIdTokenChanged(sdk.auth, person => receive(person && !person.isAnonymous ? person : null), failed),
    current: sdk => sdk.auth.currentUser && !sdk.auth.currentUser.isAnonymous ? sdk.auth.currentUser : null,
    resolve: authenticatedUser,
    signOut: sdk => sdk.signOut(sdk.auth),
    changed: state => { if ('user' in state) { if(!state.user?.emailVerified){clearDashboardPreview();clearInvoiceCache();} syncPublicSessionHint(state); setUser(state.user!); setResolved(true); } if ('loading' in state) setLoading(state.loading!); },
  });
  const controller = session.current;
  useEffect(() => {
    controller.mount();
    const sync = () => { if (shouldStartAuthSession(window.location.pathname)) void controller.start(); };
    sync();
    window.addEventListener(LOCALE_LOCATION_EVENT, sync); window.addEventListener('popstate', sync);
    return () => { controller.unmount(); window.removeEventListener(LOCALE_LOCATION_EVENT, sync); window.removeEventListener('popstate', sync); };
  }, [controller]);
  const login = (email: string, pass: string) => controller.authenticate(async sdk => (await sdk.signInWithEmailAndPassword(sdk.auth, email, pass)).user);
  const register = async (name: string, email: string, pass: string, selectedLanguage = language) => {
    let verificationEmail: VerificationEmailStatus = 'pending';
    const user = await controller.authenticate(async sdk => {
      const result = await registerAccountWithVerification({ auth: sdk.auth, sdk, name, email, password: pass, language: selectedLanguage,
        continueUrl: new URL(publicHref('/dashboard', selectedLanguage), 'https://krakenpfm.ch').href });
      verificationEmail = result.verificationEmail;
      return result.person;
    });
    return { ...user, verificationEmail };
  };
  const loginWithGoogle = () => controller.authenticate(async sdk => (await sdk.signInWithPopup(sdk.auth, new sdk.GoogleAuthProvider())).user);
  const loginWithEmailLink = createEmailLinkLogin(controller);
  const logout = () => { clearRegistrationDraft(); clearPublicSessionHint(); clearDashboardPreview();clearInvoiceCache(); return controller.logout(); };
  return <AuthContext.Provider value={{ user, loading, resolved, login, loginWithGoogle, loginWithEmailLink, logout, register }}>{children}</AuthContext.Provider>;
};
export function useAuth(): AuthContextType {
  const context = useContext(AuthContext);
  if (!context) throw new Error('useAuth must be used within an AuthProvider');
  return context;
}
/** Public server-rendered navigation also works before the session provider is mounted. */
export function useOptionalAuth(): AuthContextType | null { return useContext(AuthContext); }
