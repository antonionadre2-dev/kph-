export const SERVICE_ORDER = ['end', 'regular', 'windows', 'deep', 'moving'] as const;

export type ServiceKey = (typeof SERVICE_ORDER)[number];
export type PricingLocale = 'de' | 'es' | 'en' | 'fr' | 'it' | 'pt';

export interface PricingCopy {
  eyebrow: string;
  title: string;
  intro: string;
  from: string;
  calculate: string;
  calculateAria: string;
  vatNote: string;
  travelNote: string;
  extrasNote: string;
  cards: Record<ServiceKey, {
    title: string;
    basis: string;
    highlightTitle: string;
    highlightDetail: string;
    description: string;
    important?: string;
  }>;
}

// Prices belong to the pricing configuration, not to the translations.
// {minimum} and {travel} already include the formatted CHF amount.
// {rooms}, {area}, {bathrooms} and {hours} are localized numbers.
export const HOME_PRICING_COPY: Record<PricingLocale, PricingCopy> = {
  de: {
    eyebrow: 'Preise im Überblick',
    title: 'Preise für Reinigung und kleine Umzüge',
    intro: 'Die Preise gelten unter den angegebenen Bedingungen. Berechnen Sie Ihr persönliches Angebot mit den gewünschten Extras.',
    from: 'Ab',
    calculate: 'Preis berechnen',
    calculateAria: 'Preis für {service} berechnen',
    vatNote: 'Es wird keine Mehrwertsteuer erhoben.',
    travelNote: 'Bei Reinigungen ist die Anfahrt im berechneten Preis enthalten. Bei Umzügen gilt der angegebene Anfahrtsbetrag.',
    extrasNote: 'Die gewählten Extras werden im Preisrechner einzeln ausgewiesen.',
    cards: {
      end: {
        title: 'Umzugsreinigung',
        basis: 'Pauschalpreis',
        highlightTitle: 'Bis {rooms} Zimmer',
        highlightDetail: '{area} m² · {bathrooms} Bad',
        description: 'Zusätzliche Badezimmer und gewählte Extras werden im Preisrechner ergänzt.',
      },
      regular: {
        title: 'Regelmässige Reinigung',
        basis: 'Wöchentlicher Service',
        highlightTitle: 'Mindestbetrag pro Besuch: {minimum}',
        highlightDetail: '{hours} Stunden pro Besuch',
        description: 'Kraken-Material und Extras optional gegen Aufpreis.',
      },
      windows: {
        title: 'Fensterreinigung',
        basis: 'Mindestbetrag pro Besuch',
        highlightTitle: 'Je nach Fenstern und Zugang',
        highlightDetail: 'Storen gemäss Ihrer Auswahl',
        description: 'Art und Anzahl der Fenster bestimmen den Preis.',
      },
      deep: {
        title: 'Grundreinigung',
        basis: 'Einmaliger Service',
        highlightTitle: 'Mindestbetrag pro Besuch: {minimum}',
        highlightDetail: '{hours} Stunden pro Besuch',
        description: 'Kraken-Material und Extras optional gegen Aufpreis.',
      },
      moving: {
        title: 'Kleine Umzüge',
        basis: '1 Person + Lieferwagen',
        highlightTitle: 'Mindestbetrag pro Auftrag: {minimum}',
        highlightDetail: '{hours} Stunden + {travel} Anfahrt',
        description: 'Der Preisrechner zeigt einen Richtpreis anhand der geschätzten Dauer.',
        important: 'Sie helfen beim Tragen.',
      },
    },
  },
  es: {
    eyebrow: 'Precios de referencia',
    title: 'Precios de limpieza y pequeñas mudanzas',
    intro: 'Las tarifas corresponden a las condiciones indicadas. Personalice su presupuesto con los extras que necesite en el calculador.',
    from: 'Desde',
    calculate: 'Calcular presupuesto',
    calculateAria: 'Calcular el presupuesto de {service}',
    vatNote: 'No se cobra IVA.',
    travelNote: 'El desplazamiento está incluido en el precio calculado de limpieza. En mudanzas se aplica el importe de desplazamiento indicado.',
    extrasNote: 'Los extras elegidos aparecen desglosados en el calculador.',
    cards: {
      end: {
        title: 'Limpieza de fin de alquiler',
        basis: 'Precio fijo',
        highlightTitle: 'Hasta {rooms} habitaciones',
        highlightDetail: '{area} m² · {bathrooms} baño',
        description: 'Los baños adicionales y los extras elegidos se añaden en el calculador.',
      },
      regular: {
        title: 'Limpieza periódica',
        basis: 'Servicio semanal',
        highlightTitle: 'Mínimo por visita: {minimum}',
        highlightDetail: '{hours} horas por visita',
        description: 'Material de Kraken y extras opcionales, con coste adicional.',
      },
      windows: {
        title: 'Limpieza de ventanas',
        basis: 'Importe mínimo por visita',
        highlightTitle: 'Según sus ventanas y el acceso',
        highlightDetail: 'Persianas según su selección',
        description: 'El tipo y el número de ventanas determinan el precio.',
      },
      deep: {
        title: 'Limpieza a fondo',
        basis: 'Servicio puntual',
        highlightTitle: 'Mínimo por visita: {minimum}',
        highlightDetail: '{hours} horas por visita',
        description: 'Material de Kraken y extras opcionales, con coste adicional.',
      },
      moving: {
        title: 'Pequeñas mudanzas',
        basis: '1 persona + furgoneta',
        highlightTitle: 'Mínimo por encargo: {minimum}',
        highlightDetail: '{hours} horas + {travel} de desplazamiento',
        description: 'El calculador muestra un presupuesto orientativo según la duración estimada.',
        important: 'Usted ayuda a cargar.',
      },
    },
  },
  en: {
    eyebrow: 'Pricing at a glance',
    title: 'Prices for cleaning and small moves',
    intro: 'Prices apply under the stated conditions. Calculate your quote with the extras you need.',
    from: 'From',
    calculate: 'Calculate price',
    calculateAria: 'Calculate a quote for {service}',
    vatNote: 'No VAT is charged.',
    travelNote: 'Travel is included in the calculated cleaning price. For moves, the stated travel charge applies.',
    extrasNote: 'Your selected extras are itemised in the calculator.',
    cards: {
      end: {
        title: 'End-of-tenancy cleaning',
        basis: 'Fixed-price package',
        highlightTitle: 'Up to {rooms} rooms',
        highlightDetail: '{area} m² · {bathrooms} bathroom',
        description: 'Additional bathrooms and selected extras are added in the calculator.',
      },
      regular: {
        title: 'Regular cleaning',
        basis: 'Weekly service',
        highlightTitle: 'Minimum per visit: {minimum}',
        highlightDetail: '{hours} hours per visit',
        description: 'Optional Kraken supplies and extras at an additional cost.',
      },
      windows: {
        title: 'Window cleaning',
        basis: 'Minimum charge per visit',
        highlightTitle: 'Based on your windows and access',
        highlightDetail: 'Blinds and shutters according to your selection',
        description: 'The type and number of windows determine the price.',
      },
      deep: {
        title: 'Deep cleaning',
        basis: 'One-off service',
        highlightTitle: 'Minimum per visit: {minimum}',
        highlightDetail: '{hours} hours per visit',
        description: 'Optional Kraken supplies and extras at an additional cost.',
      },
      moving: {
        title: 'Small moves',
        basis: '1 person + van',
        highlightTitle: 'Minimum per job: {minimum}',
        highlightDetail: '{hours} hours + {travel} travel charge',
        description: 'The calculator provides an indicative quote based on the estimated duration.',
        important: 'You help with loading.',
      },
    },
  },
  fr: {
    eyebrow: 'Nos tarifs',
    title: 'Tarifs de nettoyage et de petits déménagements',
    intro: 'Les tarifs correspondent aux conditions indiquées. Calculez votre devis avec les options dont vous avez besoin.',
    from: 'Dès',
    calculate: 'Calculer le devis',
    calculateAria: 'Calculer le devis pour {service}',
    vatNote: 'Aucune TVA n’est facturée.',
    travelNote: 'Le déplacement est inclus dans le prix calculé pour le nettoyage. Pour les déménagements, les frais de déplacement indiqués s’appliquent.',
    extrasNote: 'Les options choisies sont détaillées dans le calculateur.',
    cards: {
      end: {
        title: 'Nettoyage de fin de bail',
        basis: 'Prix forfaitaire',
        highlightTitle: 'Jusqu’à {rooms} pièces',
        highlightDetail: '{area} m² · {bathrooms} salle de bains',
        description: 'Les salles de bains supplémentaires et les options choisies sont ajoutées dans le calculateur.',
      },
      regular: {
        title: 'Nettoyage régulier',
        basis: 'Service hebdomadaire',
        highlightTitle: 'Minimum par intervention : {minimum}',
        highlightDetail: '{hours} heures par intervention',
        description: 'Matériel Kraken et extras en option, en supplément.',
      },
      windows: {
        title: 'Nettoyage des vitres',
        basis: 'Montant minimum par intervention',
        highlightTitle: 'Selon vos vitres et leur accès',
        highlightDetail: 'Stores selon votre sélection',
        description: 'Le type et le nombre de vitres déterminent le prix.',
      },
      deep: {
        title: 'Nettoyage en profondeur',
        basis: 'Service ponctuel',
        highlightTitle: 'Minimum par intervention : {minimum}',
        highlightDetail: '{hours} heures par intervention',
        description: 'Matériel Kraken et extras en option, en supplément.',
      },
      moving: {
        title: 'Petits déménagements',
        basis: '1 personne + camionnette',
        highlightTitle: 'Minimum par prestation : {minimum}',
        highlightDetail: '{hours} heures + {travel} de déplacement',
        description: 'Le calculateur présente un devis indicatif selon la durée estimée.',
        important: 'Vous aidez au chargement.',
      },
    },
  },
  it: {
    eyebrow: 'I nostri prezzi',
    title: 'Prezzi per pulizie e piccoli traslochi',
    intro: 'Le tariffe si riferiscono alle condizioni indicate. Personalizzi il Suo preventivo con gli extra necessari nel calcolatore.',
    from: 'Da',
    calculate: 'Calcolare il prezzo',
    calculateAria: 'Calcolare il preventivo per {service}',
    vatNote: 'Non viene addebitata l’IVA.',
    travelNote: 'Il prezzo calcolato per la pulizia include la trasferta. Per i traslochi si applica l’importo indicato per la trasferta.',
    extrasNote: 'Gli extra selezionati sono indicati separatamente nel calcolatore.',
    cards: {
      end: {
        title: 'Pulizia di fine locazione',
        basis: 'Prezzo a forfait',
        highlightTitle: 'Fino a {rooms} locali',
        highlightDetail: '{area} m² · {bathrooms} bagno',
        description: 'I bagni aggiuntivi e gli extra selezionati vengono aggiunti nel calcolatore.',
      },
      regular: {
        title: 'Pulizia regolare',
        basis: 'Servizio settimanale',
        highlightTitle: 'Minimo per visita: {minimum}',
        highlightDetail: '{hours} ore per visita',
        description: 'Materiale Kraken ed extra facoltativi, con supplemento.',
      },
      windows: {
        title: 'Pulizia delle finestre',
        basis: 'Importo minimo per visita',
        highlightTitle: 'In base alle Sue finestre e all’accesso',
        highlightDetail: 'Persiane secondo la Sua selezione',
        description: 'Il tipo e il numero di finestre determinano il prezzo.',
      },
      deep: {
        title: 'Pulizia a fondo',
        basis: 'Servizio occasionale',
        highlightTitle: 'Minimo per visita: {minimum}',
        highlightDetail: '{hours} ore per visita',
        description: 'Materiale Kraken ed extra facoltativi, con supplemento.',
      },
      moving: {
        title: 'Piccoli traslochi',
        basis: '1 persona + furgone',
        highlightTitle: 'Minimo per incarico: {minimum}',
        highlightDetail: '{hours} ore + {travel} di trasferta',
        description: 'Il calcolatore mostra un preventivo indicativo in base alla durata stimata.',
        important: 'Lei aiuta a caricare.',
      },
    },
  },
  pt: {
    eyebrow: 'Os nossos preços',
    title: 'Preços de limpeza e pequenas mudanças',
    intro: 'As tarifas correspondem às condições indicadas. Personalize o seu orçamento com os extras de que necessita no calculador.',
    from: 'Desde',
    calculate: 'Calcular orçamento',
    calculateAria: 'Calcular o orçamento de {service}',
    vatNote: 'Não é cobrado IVA.',
    travelNote: 'A deslocação está incluída no preço calculado da limpeza. Nas mudanças, aplica-se o valor de deslocação indicado.',
    extrasNote: 'Os extras escolhidos aparecem discriminados no calculador.',
    cards: {
      end: {
        title: 'Limpeza de fim de arrendamento',
        basis: 'Preço fixo',
        highlightTitle: 'Até {rooms} divisões',
        highlightDetail: '{area} m² · {bathrooms} casa de banho',
        description: 'As casas de banho adicionais e os extras escolhidos são acrescentados no calculador.',
      },
      regular: {
        title: 'Limpeza regular',
        basis: 'Serviço semanal',
        highlightTitle: 'Mínimo por visita: {minimum}',
        highlightDetail: '{hours} horas por visita',
        description: 'Material Kraken e extras opcionais, com custo adicional.',
      },
      windows: {
        title: 'Limpeza de janelas',
        basis: 'Valor mínimo por visita',
        highlightTitle: 'Conforme as suas janelas e o acesso',
        highlightDetail: 'Persianas conforme a sua seleção',
        description: 'O tipo e o número de janelas determinam o preço.',
      },
      deep: {
        title: 'Limpeza profunda',
        basis: 'Serviço pontual',
        highlightTitle: 'Mínimo por visita: {minimum}',
        highlightDetail: '{hours} horas por visita',
        description: 'Material Kraken e extras opcionais, com custo adicional.',
      },
      moving: {
        title: 'Pequenas mudanças',
        basis: '1 pessoa + carrinha',
        highlightTitle: 'Mínimo por serviço: {minimum}',
        highlightDetail: '{hours} horas + {travel} de deslocação',
        description: 'O calculador apresenta um orçamento indicativo conforme a duração estimada.',
        important: 'O cliente ajuda no carregamento.',
      },
    },
  },
};
