import React from 'react';
import {normalizeHomeLanguage} from './homeTranslations';
import {googleBusinessProfile,realServicePhotos,confirmedInsurance} from '../../src/home/trust-evidence';

const copy={
  de:['Kraken kennenlernen','Unser Google-Unternehmensprofil','Einblicke in unsere Arbeit','Bestätigter Versicherungsschutz','Versicherungsbedingungen'],
  en:['Get to know Kraken','Our Google Business Profile','A look at our work','Confirmed insurance cover','Insurance conditions'],
  es:['Conozca Kraken','Nuestro Perfil de Empresa de Google','Nuestro trabajo en imágenes','Seguro confirmado','Condiciones del seguro'],
  pt:['Conheça a Kraken','O nosso Perfil de Empresa no Google','O nosso trabalho em imagens','Seguro confirmado','Condições do seguro'],
  it:['Conosca Kraken','Il nostro Profilo dell’attività su Google','Il nostro lavoro in immagini','Copertura assicurativa confermata','Condizioni assicurative'],
  fr:['Découvrez Kraken','Notre fiche d’établissement Google','Notre travail en images','Couverture d’assurance confirmée','Conditions d’assurance'],
};
const verified=(date:string)=>Number.isFinite(Date.parse(date));
const https=(href:string)=>{try{return new URL(href).protocol==='https:';}catch{return false;}};
/** No empty placeholders, stock photos, invented ratings or insurance claims are rendered. */
export default function TrustEvidenceSection({language}:{language:string}){
  const locale=normalizeHomeLanguage(language),labels=copy[locale];
  const profile=googleBusinessProfile&&verified(googleBusinessProfile.verifiedAt)&&https(googleBusinessProfile.url)?googleBusinessProfile:null;
  const photos=realServicePhotos.filter(photo=>photo.permissionConfirmed&&verified(photo.verifiedAt)&&photo.width>0&&photo.height>0&&!!photo.alt[locale]);
  const insurance=confirmedInsurance&&verified(confirmedInsurance.verifiedAt)&&confirmedInsurance.insurer.trim()&&confirmedInsurance.coverageCHF>0&&https(confirmedInsurance.conditionsUrl)?confirmedInsurance:null;
  if(!profile&&!photos.length&&!insurance)return null;
  return <section className="container section kr-trust-evidence" aria-labelledby="kr-trust-evidence-title">
    <h2 id="kr-trust-evidence-title">{labels[0]}</h2>
    {profile&&<p><a href={profile.url} target="_blank" rel="noopener noreferrer">{labels[1]}</a></p>}
    {photos.length>0&&<div aria-label={labels[2]}>{photos.map(photo=><img key={photo.src} src={photo.src} width={photo.width} height={photo.height} alt={photo.alt[locale]} loading="lazy" decoding="async"/>)}</div>}
    {insurance&&<div><h3>{labels[3]}</h3><p>{insurance.insurer} · {new Intl.NumberFormat(locale==='de'?'de-CH':locale,{style:'currency',currency:'CHF',maximumFractionDigits:0}).format(insurance.coverageCHF)}</p><a href={insurance.conditionsUrl} target="_blank" rel="noopener noreferrer">{labels[4]}</a></div>}
  </section>;
}
