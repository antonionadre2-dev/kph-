import {normalizeLocalityLabel,postcodeLocalities} from '../booking/postcodeLocation.ts';

/** Compare only actual swisstopo postcode candidates, never an invented local list. */
export function normalizePostcodeLocality(value:string):string {
  return normalizeLocalityLabel(value).replace(/\s*(?:\((?:AG|AI|AR|BE|BL|BS|FR|GE|GL|GR|JU|LU|NE|NW|OW|SG|SH|SO|SZ|TG|TI|UR|VD|VS|ZG|ZH)\)|,?\s+(?:AG|AI|AR|BE|BL|BS|FR|GE|GL|GR|JU|LU|NE|NW|OW|SG|SH|SO|SZ|TG|TI|UR|VD|VS|ZG|ZH))\s*$/i,'')
    .normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[’']/g,'').replace(/\s+/g,' ').trim();
}
export function postcodeLocalityMatches(postalCode:string,city:string,candidates:unknown):boolean {
  const expected=normalizePostcodeLocality(city);
  return Boolean(expected)&&postcodeLocalities(postalCode,candidates).some(place=>normalizePostcodeLocality(place.locality)===expected);
}
