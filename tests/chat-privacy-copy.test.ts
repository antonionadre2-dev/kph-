import test from 'node:test';
import assert from 'node:assert/strict';
import {chatPrivacyCopy,chatPrivacyLanguages} from '../src/account/chat-privacy-copy.ts';
import {getGDPRTranslation} from '../components/legal/privacy.ts';
import {getContactRouteCopy} from '../src/contact/route-copy.ts';

test('chat and photo privacy describes the actual processors and technical boundaries in six languages',()=>{
  assert.deepEqual([...chatPrivacyLanguages].sort(),['de','en','es','fr','it','pt']);
  for(const language of chatPrivacyLanguages){
    const copy=chatPrivacyCopy(language),text=copy.paragraphs.join('\n');
    assert.ok(copy.title.trim());assert.ok(copy.paragraphs.length>=5);
    for(const provider of['Firebase Authentication','Firestore','Supabase','Resend','Cloudflare'])assert.ok(text.includes(provider),language+': '+provider);
    assert.match(text,/GPS/);assert.match(text,/JPEG/);assert.match(text,/50/);assert.match(text,/kai@krakenpfm\.ch/);
    assert.doesNotMatch(text,/\bTEST\b|end.to.end|Ende.zu.Ende|extremo a extremo|100\s*%|garantiz|garantiert/i);
    assert.match(copy.updated,/2026/);
    // The combined policy may be newer than its unchanged chat subsection.
    const policy=getGDPRTranslation(language);
    assert.match(policy.lastUpdate,/2026/);
    assert.ok(policy.retentionSharing.includes(getContactRouteCopy(language).dataUse),language);
  }
});
test('unsupported languages use German while Spanish retains exact link and retention qualifications',()=>{
  assert.equal(chatPrivacyCopy('de-CH'),chatPrivacyCopy('de'));
  assert.equal(chatPrivacyCopy('__proto__'),chatPrivacyCopy('de'));
  const spanish=chatPrivacyCopy('es').paragraphs.join('\n');
  assert.match(spanish,/mientras no conste una finalización, se cuenta desde la subida/);
  assert.match(spanish,/Una copia guardada expresamente en una vivienda es independiente/);
  assert.match(spanish,/Quien tenga un enlace válido puede ver la fotografía hasta que caduque/);
  assert.match(spanish,/desde su última actualización/);
  assert.match(spanish,/no aparecen automáticamente en el chat/);
  assert.match(spanish,/se copian de forma independiente al encargo/);
  assert.match(spanish,/miniaturas al propietario de Kraken mediante Resend/);
  assert.match(spanish,/no borra las miniaturas ya recibidas por correo/);
});
test('production photo-storage notice uses the selected Ireland EU region in every language',()=>{
  const regions={de:'Irland (EU)',en:'Ireland (EU)',es:'Irlanda (UE)',pt:'Irlanda (UE)',it:'Irlanda (UE)',fr:'Irlande (UE)'};
  for(const language of chatPrivacyLanguages){
    const photos=chatPrivacyCopy(language).paragraphs[1];
    assert.ok(photos.includes(regions[language]),language);
    assert.doesNotMatch(photos,/Zürich|Zurich|Zúrich|Zurique|Zurigo/);
  }
});
