export type EvidenceLanguage='de'|'en'|'es'|'pt'|'it'|'fr';
export type RealServicePhoto={src:string;width:number;height:number;alt:Record<EvidenceLanguage,string>;verifiedAt:string;permissionConfirmed:true;origin:'company-original'|'customer-provided'};
export type ConfirmedInsurance={insurer:string;coverageCHF:number;conditionsUrl:string;verifiedAt:string};
type GoogleBusinessProfile={url:string;rating:number;reviewCount:number;verifiedAt:string};

/** Public listing checked against krakenpfm.ch and the Schaffhausen address on Google Maps. */
export const googleBusinessProfile: GoogleBusinessProfile|null={
  url:'https://www.google.com/maps/place/Kraken+Properties+and+Facilities+Management/@47.6994472,8.6556571,17z/data=!3m1!4b1!4m6!3m5!1s0x479a81c10aa14123:0x2078d91beb79b46a!8m2!3d47.6994472!4d8.6556571!16s%2Fg%2F11z0g2lbs1',
  rating:5,
  reviewCount:4,
  verifiedAt:'2026-12-09',
};
/** Publish service photos and insurance only with verified owner-supplied evidence. */
export const realServicePhotos: readonly RealServicePhoto[]=[];
export const confirmedInsurance: ConfirmedInsurance|null=null;
