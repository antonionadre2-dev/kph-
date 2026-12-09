import React from 'react';
import {normalizeHomeLanguage} from './homeTranslations';
import {googleBusinessProfile,realServicePhotos,realServiceClip,confirmedInsurance} from '../../src/home/trust-evidence';
import {beforeAfterCases} from '../../src/home/before-after';
import BeforeAfterComparison from './BeforeAfterComparison';

const copy={
  de:{title:'Kraken kennenlernen', reviews:'Bewertungen', checked:'Stand', maps:'Bewertungen und Fotos auf Google Maps', photos:'Einblicke in unsere Arbeit', insurance:'Bestätigter Versicherungsschutz', terms:'Versicherungsbedingungen'},
  en:{title:'Get to know Kraken', reviews:'reviews', checked:'Checked', maps:'Reviews and photos on Google Maps', photos:'A look at our work', insurance:'Confirmed insurance cover', terms:'Insurance conditions'},
  es:{title:'Conozca Kraken', reviews:'reseñas', checked:'Verificado el', maps:'Ver reseñas y fotos en Google Maps', photos:'Nuestro trabajo en imágenes', insurance:'Seguro confirmado', terms:'Condiciones del seguro'},
  pt:{title:'Conheça a Kraken', reviews:'avaliações', checked:'Verificado em', maps:'Ver avaliações e fotos no Google Maps', photos:'O nosso trabalho em imagens', insurance:'Seguro confirmado', terms:'Condições do seguro'},
  it:{title:'Conosca Kraken', reviews:'recensioni', checked:'Verificato il', maps:'Vedi recensioni e foto su Google Maps', photos:'Il nostro lavoro in immagini', insurance:'Copertura assicurativa confermata', terms:'Condizioni assicurative'},
  fr:{title:'Découvrez Kraken', reviews:'avis', checked:'Vérifié le', maps:'Voir les avis et les photos sur Google Maps', photos:'Notre travail en images', insurance:'Couverture d’assurance confirmée', terms:'Conditions d’assurance'},
};
const clipLabels = {
  de: 'Video: Blick in den Transporter',
  en: 'Video: a look inside the van',
  es: 'Vídeo: un vistazo al interior de la furgoneta',
  pt: 'Vídeo: o interior da carrinha',
  it: 'Video: uno sguardo all’interno del furgone',
  fr: 'Vidéo : un aperçu de l’intérieur du fourgon',
};
const verified=(date:string)=>Number.isFinite(Date.parse(date));
const https=(href:string)=>{try{return new URL(href).protocol==='https:';}catch{return false;}};
/** No empty placeholders, stock photos, invented ratings or insurance claims are rendered. */
export default function TrustEvidenceSection({language}:{language:string}){
  const locale=normalizeHomeLanguage(language),labels=copy[locale];
  const profile=googleBusinessProfile&&verified(googleBusinessProfile.verifiedAt)&&https(googleBusinessProfile.url)
    &&googleBusinessProfile.rating>0&&googleBusinessProfile.rating<=5&&Number.isInteger(googleBusinessProfile.reviewCount)&&googleBusinessProfile.reviewCount>0
    ?googleBusinessProfile:null;
  const photos=realServicePhotos.filter(photo=>photo.permissionConfirmed&&verified(photo.verifiedAt)&&photo.width>0&&photo.height>0&&!!photo.alt[locale]);
  const insurance=confirmedInsurance&&verified(confirmedInsurance.verifiedAt)&&confirmedInsurance.insurer.trim()&&confirmedInsurance.coverageCHF>0&&https(confirmedInsurance.conditionsUrl)?confirmedInsurance:null;
  if(!profile&&!photos.length&&!beforeAfterCases.length&&!insurance)return null;
  const dateFormat=new Intl.DateTimeFormat(locale,{dateStyle:'medium',timeZone:'Europe/Zurich'});
  const scoreFormat=new Intl.NumberFormat(locale,{minimumFractionDigits:1,maximumFractionDigits:1});
  return <section className="container section kr-trust-evidence" aria-labelledby="kr-trust-evidence-title">
    <h2 id="kr-trust-evidence-title">{labels.title}</h2>
    {profile&&<div className="kr-trust-google">
      <div>
        <p className="kr-trust-rating"><strong>{scoreFormat.format(profile.rating)} / 5</strong><span>{profile.reviewCount} {labels.reviews}</span></p>
        <p className="kr-trust-source">Google Maps · {labels.checked} <time dateTime={profile.verifiedAt}>{dateFormat.format(new Date(profile.verifiedAt))}</time></p>
      </div>
      <a className="button button-outline" href={profile.url} target="_blank" rel="noopener noreferrer">{labels.maps}</a>
    </div>}
    {(beforeAfterCases.length>0||photos.length>0)&&<div className="kr-trust-media">
      <BeforeAfterComparison cases={beforeAfterCases} language={locale}/>
      {photos.length>0&&<section aria-labelledby="kr-trust-photos">
        <h3 id="kr-trust-photos">{labels.photos}</h3>
        <ul className="kr-trust-photos">
          {photos.map(photo=><li key={photo.src}>
            <a href={photo.src} target="_blank" rel="noopener noreferrer">
              <img src={photo.src} width={photo.width} height={photo.height} alt={photo.alt[locale]} loading="lazy" decoding="async"/>
              <span aria-hidden="true">{photo.alt[locale]}</span>
            </a>
          </li>)}
        </ul>
        <details className="kr-trust-clip">
          <summary>{clipLabels[locale]}</summary>
          <video src={realServiceClip.src} poster={realServiceClip.poster} width={realServiceClip.width}
            height={realServiceClip.height} preload="none" controls playsInline aria-label={clipLabels[locale]}/>
        </details>
      </section>}
    </div>}
    {insurance&&<div><h3>{labels.insurance}</h3><p>{insurance.insurer} · {new Intl.NumberFormat(locale==='de'?'de-CH':locale,{style:'currency',currency:'CHF',maximumFractionDigits:0}).format(insurance.coverageCHF)}</p><a href={insurance.conditionsUrl} target="_blank" rel="noopener noreferrer">{labels.terms}</a></div>}
  </section>;
}
