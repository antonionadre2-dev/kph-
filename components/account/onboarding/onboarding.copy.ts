import type { Locale } from '../../../src/dashboard/types';

export interface OnboardingCopy {
  replay: string;
  welcomeTitle: string;
  welcomeNamedTitle: string;
  welcomeBody: string;
  start: string;
  later: string;
  close: string;
  skip: string;
  previous: string;
  next: string;
  finish: string;
  stepOf: string;
  progressLabel: string;
  goToStep: string;
  preparing: string;
  steps: readonly { id: string; title: string; description: string }[];
}

import {accountLocaleRecord} from '../account-locale';
export const onboardingCopy:Record<Locale,OnboardingCopy>=accountLocaleRecord('onboarding');
