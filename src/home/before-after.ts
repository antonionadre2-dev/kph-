import type { EvidenceLanguage } from './trust-evidence';

export interface BeforeAfterCase {
  id: string;
  before: { src: string; alt: Record<EvidenceLanguage, string> };
  after: { src: string; alt: Record<EvidenceLanguage, string> };
  width: number;
  height: number;
}

/** Add only verified, permission-cleared photographs of Kraken's actual work. */
export const beforeAfterCases: readonly BeforeAfterCase[] = [{
  id: 'room',
  width: 900,
  height: 1200,
  before: {
    src: '/home-approved/real-work/room-before.webp',
    alt: {
      de: 'Zimmer vor dem Auftrag, mit Möbeln und Gegenständen auf dem Holzboden',
      en: 'Room before the job, with furniture and belongings on the wooden floor',
      es: 'Sala antes del trabajo, con muebles y objetos sobre el suelo de madera',
      pt: 'Divisão antes do trabalho, com móveis e objetos sobre o chão de madeira',
      it: 'Stanza prima del lavoro, con mobili e oggetti sul pavimento in legno',
      fr: 'Pièce avant l’intervention, avec des meubles et des objets sur le parquet',
    },
  },
  after: {
    src: '/home-approved/real-work/room-after.webp',
    alt: {
      de: 'Dasselbe geräumte Zimmer mit freiem Holzboden',
      en: 'The same cleared room with the wooden floor visible',
      es: 'La misma sala despejada, con el suelo de madera a la vista',
      pt: 'A mesma divisão desimpedida, com o chão de madeira à vista',
      it: 'La stessa stanza sgombra, con il pavimento in legno a vista',
      fr: 'La même pièce dégagée, avec le parquet apparent',
    },
  },
}];
