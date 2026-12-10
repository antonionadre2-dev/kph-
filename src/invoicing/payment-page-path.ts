export const PAYMENT_PAGE_LANGUAGES = ['de', 'en', 'es', 'pt', 'it', 'fr'] as const;
export type PaymentPageLanguage = typeof PAYMENT_PAGE_LANGUAGES[number];
export function isInvoicePaymentLocator(value: unknown): value is string {
  return typeof value === 'string' && value.length >= 80 && value.length <= 4096 && /^(?:[a-f0-9]{2})+$/.test(value);
}
/** Parse the original pathname before any legacy route can lowercase or redirect it. */
export function parseInvoicePaymentPath(pathOrUrl: string): { language: PaymentPageLanguage; locator: string } | null {
  try {
    const url = new URL(pathOrUrl, 'https://krakenpfm.ch');
    const match = /^\/(de|en|es|pt|it|fr)\/zahlung\/([^/]+)$/.exec(url.pathname);
    return match && isInvoicePaymentLocator(match[2]) ? { language: match[1] as PaymentPageLanguage, locator: match[2] } : null;
  } catch { return null; }
}
export function invoicePaymentPath(language: unknown, locator: string): string {
  if (!isInvoicePaymentLocator(locator)) throw new Error('INVALID_INVOICE_PAYMENT_PATH');
  const locale = language === 'de-CH' ? 'de' : PAYMENT_PAGE_LANGUAGES.includes(language as PaymentPageLanguage) ? language : 'de';
  return `/${locale}/zahlung/${locator}`;
}
/** Login may return to one private payment path, never an arbitrary destination. */
export function invoicePaymentLoginReturn(value: unknown): string | null {
  if (typeof value !== 'string' || !value.startsWith('/') || value.startsWith('//') || /[\u0000-\u0020\u007f]/.test(value)) return null;
  try {
    const url = new URL(value, 'https://krakenpfm.ch');
    if (url.origin !== 'https://krakenpfm.ch' || url.search || url.hash || !parseInvoicePaymentPath(url.pathname)) return null;
    return url.pathname;
  } catch { return null; }
}
export function safeInvoicePaymentSignIn(value:unknown):string|null{
  if(typeof value!=='string'||!value.startsWith('/')||value.startsWith('//')||/[\\\u0000-\u0020\u007f]/.test(value))return null;
  try{
    const url=new URL(value,'https://krakenpfm.ch');
    if(url.origin!=='https://krakenpfm.ch'||!/^\/(?:de\/|en\/|es\/|pt\/|it\/|fr\/)?login$/.test(url.pathname)||url.hash
      ||[...url.searchParams.keys()].some(key=>key!=='returnTo')||url.searchParams.getAll('returnTo').length!==1
      ||!invoicePaymentLoginReturn(url.searchParams.get('returnTo')))return null;
    return url.pathname+url.search;
  }catch{return null;}
}
