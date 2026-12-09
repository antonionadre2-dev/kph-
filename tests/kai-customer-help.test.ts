import test from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {respondKai} from '../server/kaiAssistant.ts';
import {customerHelpTopic} from '../server/kaiCustomerHelp.ts';
import {emptyKaiDraft} from '../src/kai/types.ts';
import {getTermsPolicy} from '../src/legal/terms-policy.ts';
import {publicHref} from '../src/routing/site-paths.ts';
import {getKaiFact} from '../src/kai/facts.ts';
import KaiMessageText from '../src/kai/KaiMessageText.tsx';
import TrustEvidenceSection from '../components/home/TrustEvidenceSection.tsx';

const cases={
  de:['Wie kann ich bezahlen?','Kann ich mit TWINT bezahlen?','Wie erreiche ich euch?','Bringt ihr die Putzmittel mit?','Wie lange dauert die Reinigung?','Ich habe mein Passwort vergessen','Wie melde ich mich in meinem Konto an?','Sind Sie versichert?'],
  en:['How can I pay?','Can I pay with TWINT?','How can I contact you?','Do you bring cleaning products?','How long does cleaning take?','I forgot my password','How do I log in to my account?','Are you insured?'],
  es:['¿Cómo puedo pagar?','¿Puedo pagar con TWINT?','¿Cómo puedo contactar con ustedes?','¿Traen los productos de limpieza?','¿Cuánto dura la limpieza?','He olvidado mi contraseña','¿Cómo inicio sesión en mi cuenta?','¿Tienen seguro?'],
  pt:['Como posso pagar?','Posso pagar com TWINT?','Como posso contactar a Kraken?','Trazem os produtos de limpeza?','Quanto tempo demora a limpeza?','Esqueci a minha palavra-passe','Como inicio sessão na minha conta?','Têm seguro?'],
  it:['Come posso pagare?','Posso pagare con TWINT?','Come posso contattarvi?','Portate i prodotti per la pulizia?','Quanto dura la pulizia?','Ho dimenticato la password','Come accedo al mio account?','Siete assicurati?'],
  fr:['Comment puis-je payer ?','Puis-je payer avec TWINT ?','Comment vous contacter ?','Apportez-vous les produits de nettoyage ?','Combien de temps dure le nettoyage ?','J’ai oublié mon mot de passe','Comment me connecter à mon compte ?','Êtes-vous assurés ?'],
} as const;
test('customer help answers the eight requested topics in six languages without model guesses or a service menu',async()=>{
  let providerCalls=0;
  for(const language of Object.keys(cases) as (keyof typeof cases)[])for(const[index,message]of cases[language].entries()){
    const response=await respondKai({message,messages:[],language,draft:emptyKaiDraft(language)},{provider:async()=>{providerCalls++;throw Error('Public facts must not reach the model');}});
    assert.equal(response.mode,'guided',language+':'+message);
    assert.deepEqual(response.suggestions,[],language+':'+message);
    assert.ok(response.message.length>25);
    if(index===0)assert.match(response.message,/48/,'the existing payment deadline remains authoritative');
    if(index===1)assert.match(response.message,/TWINT/);
    if(index===2){assert.match(response.message,/41774505705/);assert.match(response.message,/kai@krakenpfm\.ch/);assert.match(response.message,/09:00/);assert.match(response.message,/19:00/);}
    if(index===3)assert.equal(response.message,getTermsPolicy(language).materials);
    if(index===4)assert.ok(response.message.includes(publicHref('/quote',language)));
    if(index===5)assert.ok(response.message.includes(publicHref('/login?reset=1',language)));
    if(index===6)assert.ok(response.message.includes(publicHref('/login',language)));
    if(index===7)assert.equal(response.message,getKaiFact('insurance',language).answer,'unconfirmed insurance stays unchanged');
  }
  assert.equal(providerCalls,0);
});
test('human requests, payment deadlines and price questions retain their intended priority',async()=>{
  const reply=(message:string)=>respondKai({message,messages:[],language:'de',draft:emptyKaiDraft('de')});
  const human=await reply('I want a human to reset my password');
  assert.equal(human.contactCard,true);assert.deepEqual(human.actions,['contact']);
  for(const message of ['How long do I have to pay?','Wie lange habe ich Zeit zu bezahlen?','¿Cuánto tiempo tengo para pagar?','Quanto tempo tenho para pagar?','Combien de temps ai-je pour payer ?']){
    const response=await reply(message);assert.match(response.message,/48/);assert.doesNotMatch(response.message,/Fläche|floor area|superficie|sujidade/);
  }
  assert.equal(customerHelpTopic('Wie viel bezahle ich für eine Endreinigung?'),undefined);
  assert.equal(customerHelpTopic('How much will I pay?'),undefined);
  const response=await reply('Wie viel bezahle ich für eine Endreinigung?');
  assert.doesNotMatch(response.message,/Banküberweisung|TWINT/);
});
test('known calculator hours are echoed only as planned hours, not as a guaranteed elapsed duration',async()=>{
  const draft=emptyKaiDraft('de');draft.service='regular';draft.services=['regular'];draft.fields.hours='4';
  const response=await respondKai({message:'Wie lange dauert die Reinigung?',messages:[],language:'de',draft});
  assert.match(response.message,/4/);assert.match(response.message,/Teamgrösse/);assert.match(response.message,/offerte/);
  assert.doesNotMatch(response.message,/garantiert.{0,20}4/);
  draft.service='end';draft.services=['end'];
  const fixed=await respondKai({message:'Wie lange dauert die Reinigung?',messages:[],language:'de',draft});
  assert.doesNotMatch(fixed.message,/angegebene Stunden: 4/,'an unrelated default cannot promise a fixed-package duration');
});
test('chat links are actionable only for approved public destinations, retaining punctuation as text',()=>{
  const html=renderToStaticMarkup(React.createElement(KaiMessageText,{text:'https://krakenpfm.ch/es/login?reset=1. mailto:kai@krakenpfm.ch. https://wa.me/41774505705'}));
  assert.equal((html.match(/<a\b/g)||[]).length,3);assert.match(html,/href="https:\/\/krakenpfm.ch\/es\/login\?reset=1"/);
  for(const text of ['https://krakenpfm.ch.evil.test/es/login','https://evil.test/?next=https://krakenpfm.ch/login','https://user:secret@krakenpfm.ch/login','https://krakenpfm.ch/login?next=https://evil.test','javascript:alert(1)']){
    assert.doesNotMatch(renderToStaticMarkup(React.createElement(KaiMessageText,{text})),/<a\b/);
  }
});
test('the checked Google Maps profile links to its original reviews and photo gallery in all languages',()=>{
  const labels={
    de:'4 Bewertungen',en:'4 reviews',es:'4 reseñas',pt:'4 avaliações',it:'4 recensioni',fr:'4 avis',
  };
  for(const [language,reviewCount] of Object.entries(labels)){
    const html=renderToStaticMarkup(React.createElement(TrustEvidenceSection,{language}));
    assert.match(html, /<strong>5[.,]0 \/ 5<\/strong>/);
    assert.ok(html.includes(reviewCount));
    assert.match(html, /<time dateTime="2026-12-09">/i);
    assert.match(html, /https:\/\/www\.google\.com\/maps\/place\/Kraken\+Properties\+and\+Facilities\+Management\/.+0x2078d91beb79b46a.+!9m1!1b1/);
    assert.match(html, /rel="noopener noreferrer"/);
    assert.doesNotMatch(html, /AggregateRating|ratingValue|<iframe\b|<script\b/);
    const images = html.match(/<img\b[^>]*>/g) ?? [];
    assert.equal(images.length, 6);
    assert.ok(images.every(image => image.includes('/home-approved/real-work/') && image.includes('loading="lazy"')));
    assert.match(html, /type="range"[^>]*aria-valuetext="50%/);
    assert.match(html, /<video\b[^>]*moving-cargo\.mp4[^>]*preload="none"[^>]*controls/);
  }
});
