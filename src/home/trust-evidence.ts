export type EvidenceLanguage='de'|'en'|'es'|'pt'|'it'|'fr';
export type RealServicePhoto={src:string;width:number;height:number;alt:Record<EvidenceLanguage,string>;verifiedAt:string;permissionConfirmed:true;origin:'company-original'|'customer-provided'};
export type ConfirmedInsurance={insurer:string;coverageCHF:number;conditionsUrl:string;verifiedAt:string};

/** Populate only with owner-supplied, checked evidence. Empty values publish nothing. */
export const googleBusinessProfile: {url:string;verifiedAt:string}|null=null;
export const realServicePhotos: readonly RealServicePhoto[]=[];
export const confirmedInsurance: ConfirmedInsurance|null=null;
