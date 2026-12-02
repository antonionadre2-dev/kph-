// Node-only SSR setup. Browsers load exactly one locale through AccountLocaleBoundary.
import {ACCOUNT_LOCALES,loadAccountLocale} from '../../components/account/account-locale.ts';
await Promise.all(ACCOUNT_LOCALES.map(loadAccountLocale));
