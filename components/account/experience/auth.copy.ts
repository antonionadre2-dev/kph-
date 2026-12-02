import type { AuthView, Locale } from './auth.types';

type ScreenCopy = { title: string; description: string };
export interface AuthCopy {
  account: string; greeting: string; loadingSession: string; guestTitle: string;
  guestText: string; signIn: string; register: string; dashboard: string;
  profile: string; signOut: string; signOutError: string; working: string;
  close: string; home: string; eyebrow: string; storyTitle: string;
  storyDescription: string; storyRegister: string; storyRecovery: string;
  storyWelcome: string; benefitHomes: string; benefitOrders: string;
  benefitRequest: string; email: string; password: string; name: string;
  communicationLanguage: string; showPassword: string; hidePassword: string;
  google: string; separator: string; forgot: string; noAccount: string;
  hasAccount: string; backToLogin: string; requestReset: string; requestAccess: string;
  useAnotherEmail: string; resendVerification: string; verificationRequested: string;
  accessRequested: string; guest: string; guestAction: string;
  privacyPrefix: string; privacyLink: string; demoNotice: string; demoAction: string;
  unavailable: string; genericError: string; networkError: string; rateError: string;
  passwordError: string; googleCancelled: string; recoveryHint: string;
  googlePreviewProofTitle: string; googlePreviewProofDescription: string; googlePreviewProofHashLabel: string;
  googlePreviewProofVerifiedLabel: string; googlePreviewProofYes: string; googlePreviewProofNo: string;
  screens: Record<AuthView, ScreenCopy>;
}

import {accountLocaleRecord} from '../account-locale';
export const authCopy:Record<Locale,AuthCopy>=accountLocaleRecord('auth');

export const languageNames: ReadonlyArray<readonly [Locale, string]> = [
  ['de', 'Deutsch'], ['en', 'English'], ['es', 'Español'],
  ['fr', 'Français'], ['it', 'Italiano'], ['pt', 'Português'],
];
