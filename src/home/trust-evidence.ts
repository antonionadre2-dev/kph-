export type EvidenceLanguage='de'|'en'|'es'|'pt'|'it'|'fr';
export type RealServicePhoto={src:string;width:number;height:number;alt:Record<EvidenceLanguage,string>;verifiedAt:string;permissionConfirmed:true;origin:'company-original'|'customer-provided'};
export type ConfirmedInsurance={insurer:string;coverageCHF:number;conditionsUrl:string;verifiedAt:string};
type GoogleBusinessProfile={url:string;rating:number;reviewCount:number;verifiedAt:string};

/** Public listing checked against krakenpfm.ch and the Schaffhausen address on Google Maps. */
export const googleBusinessProfile: GoogleBusinessProfile|null={
  url:'https://www.google.com/maps/place/Kraken+Properties+and+Facilities+Management/@47.6994472,8.6556571,17z/data=!4m8!3m7!1s0x479a81c10aa14123:0x2078d91beb79b46a!8m2!3d47.6994472!4d8.6556571!9m1!1b1!16s%2Fg%2F11z0g2lbs1',
  rating:5,
  reviewCount:4,
  verifiedAt:'2026-12-09',
};
const companyPhoto = (filename: string, alt: RealServicePhoto['alt']): RealServicePhoto => ({
  src: '/home-approved/real-work/' + filename + '.webp',
  width: 720,
  height: 960,
  alt,
  permissionConfirmed: true,
  verifiedAt: '2026-12-09',
  origin: 'company-original',
});

export const realServicePhotos: readonly RealServicePhoto[] = [
  companyPhoto('kraken-uniform', {
    de: 'Poloshirt mit Kraken-Logo', en: 'Polo shirt with the Kraken logo',
    es: 'Polo con el logo de Kraken', pt: 'Polo com o logótipo da Kraken',
    it: 'Polo con il logo Kraken', fr: 'Polo portant le logo de Kraken',
  }),
  companyPhoto('moving-loading', {
    de: 'Beim Sichern eines Möbelstücks im Transporter', en: 'Securing a piece of furniture in the van',
    es: 'Preparando un mueble para el transporte', pt: 'A preparar um móvel para o transporte',
    it: 'Preparazione di un mobile per il trasporto', fr: 'Préparation d’un meuble pour le transport',
  }),
  companyPhoto('moving-secured-furniture', {
    de: 'Mit Gurten gesichertes Möbelstück', en: 'Furniture secured with straps',
    es: 'Mueble sujeto con correas', pt: 'Móvel fixado com cintas',
    it: 'Mobile fissato con cinghie', fr: 'Meuble maintenu par des sangles',
  }),
  companyPhoto('moving-cargo-view', {
    de: 'Blick in den Laderaum des Transporters', en: 'View inside the van’s cargo area',
    es: 'Vista de la zona de carga de la furgoneta', pt: 'Vista da zona de carga da carrinha',
    it: 'Vista del vano di carico del furgone', fr: 'Vue de l’espace de chargement du fourgon',
  }),
];

export const realServiceClip = {
  src: '/home-approved/real-work/moving-cargo.mp4',
  poster: '/home-approved/real-work/moving-cargo-poster.webp',
  width: 360,
  height: 640,
};

/** Publish insurance only with verified owner-supplied evidence. */
export const confirmedInsurance: ConfirmedInsurance|null=null;
