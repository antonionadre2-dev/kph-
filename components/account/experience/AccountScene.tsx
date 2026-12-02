import { Brand, Icon } from '../ui';
import { publicHref } from '../../../src/routing/site-paths';
import { authCopy } from './auth.copy';
import type { Locale } from './auth.types';

export type AccountSceneKind = 'login' | 'register' | 'recovery' | 'welcome';

/** Original scenes keep their complete 3:2 frame; this component has no auth effects. */
export function AccountScene({ kind, locale }: { kind: AccountSceneKind; locale: Locale }) {
  const copy = authCopy[locale];
  const title = kind === 'register' ? copy.storyRegister : kind === 'recovery' ? copy.storyRecovery : kind === 'welcome' ? copy.storyWelcome : copy.storyTitle;
  return <aside className="ka-story">
    <Brand light compact href={publicHref('/', locale)}/>
    <div className="ka-story-copy"><p className="ka-eyebrow">{copy.eyebrow}</p><p className="ka-story-title">{title}</p><p className="ka-story-description">{copy.storyDescription}</p></div>
    <figure className="ka-scene" aria-hidden="true"><img src={`/account-experience/kai-${kind}-compact.webp`} width="1536" height="1024" alt="" decoding="async"/></figure>
    <ul className="ka-benefits" role="list"><li><Icon name="home"/>{copy.benefitHomes}</li><li><Icon name="orders"/>{copy.benefitOrders}</li><li><Icon name="clock"/>{copy.benefitRequest}</li></ul>
  </aside>;
}
