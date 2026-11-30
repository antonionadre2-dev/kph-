export const MY_KRAKEN_NAMES = {
  de: 'Mein Kraken', en: 'My Kraken', es: 'Mi Kraken',
  pt: 'O meu Kraken', it: 'Il mio Kraken', fr: 'Mon Kraken',
} as const;
export function myKrakenName(language: unknown): string {
  const key=typeof language==='string'?language.toLowerCase().split('-')[0]:'';
  return MY_KRAKEN_NAMES[key as keyof typeof MY_KRAKEN_NAMES] || MY_KRAKEN_NAMES.de;
}
