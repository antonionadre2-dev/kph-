const ACKNOWLEDGEMENT_KEY = 'kraken_necessary_cookies_ack_v1';
type NoticeCopy = { label: string; message: string; learnMore: string; acknowledge: string };
const copy: Record<string, NoticeCopy> = {
  de: { label: 'Technisch notwendige Cookies', message: 'Diese Website verwendet nur technisch notwendige Cookies – keine Analyse, keine Werbung.', learnMore: 'Mehr erfahren', acknowledge: 'Verstanden' },
  en: { label: 'Essential cookies', message: 'This website uses only essential cookies – no analytics, no advertising.', learnMore: 'Learn more', acknowledge: 'Understood' },
  es: { label: 'Cookies necesarias', message: 'Esta web utiliza solo cookies técnicamente necesarias: sin análisis ni publicidad.', learnMore: 'Más información', acknowledge: 'Entendido' },
  pt: { label: 'Cookies necessários', message: 'Este site utiliza apenas cookies tecnicamente necessários: sem análise nem publicidade.', learnMore: 'Saber mais', acknowledge: 'Compreendido' },
  it: { label: 'Cookie necessari', message: 'Questo sito utilizza solo cookie tecnicamente necessari: nessuna analisi, nessuna pubblicità.', learnMore: 'Scopri di più', acknowledge: 'Ho capito' },
  fr: { label: 'Cookies nécessaires', message: 'Ce site utilise uniquement des cookies techniquement nécessaires : sans analyse ni publicité.', learnMore: 'En savoir plus', acknowledge: 'Compris' },
};
export const necessaryCookieCopy = (language: string): NoticeCopy => copy[language.toLowerCase().split('-')[0]] || copy.de;
type NoticeStorage = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;
export function readCookieAcknowledgement(storage: NoticeStorage): boolean {
  const acknowledged = storage.getItem(ACKNOWLEDGEMENT_KEY) === '1';
  // Retire the former preference object; it never enabled a tracking provider.
  storage.removeItem('kraken_cookie_consent');
  return acknowledged;
}
export function saveCookieAcknowledgement(storage: NoticeStorage): void {
  storage.setItem(ACKNOWLEDGEMENT_KEY, '1');
  storage.removeItem('kraken_cookie_consent');
}
