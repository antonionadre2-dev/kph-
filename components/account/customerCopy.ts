import type { ServiceId } from '../../src/dashboard/types';
import { GatewayError } from '../../src/dashboard/domain';
import { serviceName } from '../../src/config/service-names.mjs';

// The visible interface follows the site's i18n context; stored messages and snapshots are never translated here.
import {getAccountCatalog} from './account-locale';
import {customerCopySources} from './account-locale-keys';
export {customerCopySources} from './account-locale-keys';
const knownSources=new Set<string>(customerCopySources);
export type CustomerTranslator=(source:string,params?:Record<string,string|number>)=>string;
/** Only static UI source copy is formalized; interpolation happens afterwards. */
function formalSpanish(source:string):string {
  const replacements:Record<string,string>={tu:'su',tus:'sus',tú:'usted',te:'le',tienes:'tiene',necesitas:'necesita',conoces:'conoce',puedes:'puede',podrás:'podrá',quieres:'desea',aceptes:'acepte',guardes:'guarde',edites:'edite',solicites:'solicite',encontrarás:'encontrará',revisarás:'revisará',pedirás:'pedirá',consultarás:'consultará',incluyas:'incluya',elige:'elija',revisa:'revise',añade:'añada',selecciona:'seleccione',introduce:'introduzca',actualiza:'actualice',mantén:'mantenga',describe:'describa',contacta:'contacte',verifica:'verifique',inténtalo:'inténtelo',acepta:'acepte'};
  return source.replace(/^Tú$/,'Usted').replace(/\b(?:tu|tus|tú|te|tienes|necesitas|conoces|puedes|podrás|quieres|aceptes|guardes|edites|solicites|encontrarás|revisarás|pedirás|consultarás|incluyas|elige|revisa|añade|selecciona|introduce|actualiza|mantén|describe|contacta|verifica|inténtalo|acepta)\b/gi,word=>{
    const value=replacements[word.toLowerCase()];return word[0]===word[0].toUpperCase()?value[0].toUpperCase()+value.slice(1):value;
  }).replaceAll('Inicia sesión','Inicie sesión').replaceAll('Consulta el estado','Consulte el estado').replaceAll('Guarda los datos una vez.','Guarde los datos una vez.');
}
export function customerText(language:string,source:string,params?:Record<string,string|number>):string{
 const locale=language.trim().toLowerCase().split(/[-_]/)[0];
 const service=({'Limpieza de ventanas':'windows','Limpieza regular':'regular','Limpieza profunda':'deep','Limpieza de fin de alquiler':'endOfTenancy','Pequeña mudanza':'moving','Limpieza de fin de obra':'construction'} as Record<string,string>)[source];
 let value=service?serviceName(locale,service):knownSources.has(source)?getAccountCatalog(locale).customer[source]:locale==='es'?formalSpanish(source):source;
 if(params)for(const [key,replacement]of Object.entries(params))value=value.replaceAll(`{${key}}`,String(replacement));
 return value;
}
export function customerServiceLabels(language: string): Record<ServiceId, string> {
  return { windows:customerText(language,'Limpieza de ventanas'), regular:customerText(language,'Limpieza regular'), deep:customerText(language,'Limpieza profunda'), moveout:customerText(language,'Limpieza de fin de alquiler'), moving:customerText(language,'Pequeña mudanza'), construction:customerText(language,'Limpieza de fin de obra') };
}
export function customerExtraLabel(language: string, id: string): string {
  return customerText(language, id === 'oven' ? 'Horno' : id === 'fridge' ? 'Nevera' : id);
}
export function customerError(error: unknown, t: CustomerTranslator): string {
  if (error instanceof GatewayError) {
    if (error.code === 'POSTCODE_LOCALITY_MISMATCH') return t('El código postal y la localidad no coinciden.');
    if (error.code === 'POSTCODE_LOCALITY_UNAVAILABLE') return t('No se ha podido comprobar el código postal y la localidad. Inténtelo de nuevo antes de guardar.');
    if (error.code === 'PROFILE_PHONE_REQUIRED') return t('Añade un teléfono de contacto válido en Mi cuenta antes de solicitar un servicio.');
    if (error.code === 'EMAIL_VERIFICATION_REQUIRED') return t('Verifica el correo de tu cuenta antes de solicitar el servicio.');
    if (error.status === 401 || error.code === 'SESSION_REQUIRED') return t('La sesión ha caducado. Inicia sesión de nuevo.');
    if (error.status === 409 || error.status === 412) return t('El registro ha cambiado. Actualiza la vista y revisa los datos.');
    if (['REQUEST_TIMEOUT','NETWORK_ERROR','OPERATION_UNKNOWN'].includes(error.code) || error.status >= 500) return t('No se ha podido confirmar el resultado. Actualice el encargo antes de volver a intentarlo.');
    if (Object.keys(error.fields).length) return t('Revisa los campos de la vivienda indicados.');
  }
  if (error instanceof Error && knownSources.has(error.message)) return t(error.message);
  return t('No se ha podido completar la operación. Revisa los datos e inténtalo de nuevo.');
}
