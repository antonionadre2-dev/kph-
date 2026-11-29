import test from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
registerHooks({ load(url, context, nextLoad) { return url.endsWith('.css') ? { format: 'module', source: 'export {};', shortCircuit: true } : nextLoad(url, context); } });
const { AccountAuthView, accountReturnPath, accountAfterLoginPath, cleanAccountAccessUrl } = await import('../components/account/AccountAuthPage.tsx');
const { I18nProvider } = await import('../i18n.ts');
const { accountText } = await import('../components/account/copy.ts');
const { securityText } = await import('../components/account/account-security.copy.ts');

function render(mode, locale = 'de', extra = {}) {
  return renderToStaticMarkup(React.createElement(I18nProvider, { initialLanguage: locale }, React.createElement(AccountAuthView, { mode, onNavigate() { throw Error('No navigation during render'); }, ...extra })));
}
test('access screens render six locales with real forms and retain guest booking navigation', () => {
  for (const locale of ['de', 'en', 'es', 'fr', 'it', 'pt']) for (const mode of ['login', 'register', 'customer-access']) {
    const html = render(mode, locale);
    assert.ok(html.includes(accountText(locale, mode === 'register' ? 'registerTitle' : mode === 'login' ? 'loginTitle' : 'recoverTitle')));
    assert.ok(html.includes(accountText(locale, 'guest')));
    assert.match(html, new RegExp(`href="${locale === 'de' ? '' : '/' + locale}/offerte"`));
    assert.doesNotMatch(html, /Eventos TEST|Explorar con datos TEST|role-switch/);
  }
});
test('unconfigured email access stays disabled and does not claim an email was sent', () => {
  const html = render('customer-access', 'en', { accessEnabled: false });
  assert.match(html, /Email-link access is not configured yet/);
  assert.match(html, /<button type="submit"[^>]+disabled=""/);
  assert.doesNotMatch(html, /will receive the next steps/);
  assert.doesNotMatch(html, /type="password"/);
});
test('a valid email link offers explicit address verification even if requesting fresh links is disabled', () => {
  const html = render('customer-access', 'es', { hasAccessLink: true, accessEnabled: false });
  assert.match(html, /Confirmar correo y continuar/);
  assert.match(html, /correo al que se envió este enlace/);
  assert.doesNotMatch(html, /<button type="submit"[^>]+disabled=""/);
  assert.doesNotMatch(html, /oobCode|continueUrl|secret-capability/);
});
test('busy access prevents a second action while showing a useful loading state', () => {
  const html = render('register', 'fr', { busy: true, name: 'Local fixture', email: 'fixture@example.test' });
  assert.match(html, /aria-busy="true"/);
  assert.match(html, /Un instant…/);
  assert.match(html, /autocomplete="new-password"/i);
  assert.match(html, /<button type="button"[^>]+disabled=""/);
  assert.match(html, /value="Local fixture"/);
});
test('form errors retain supplied fields and treat messages as plain text', () => {
  const html = render('register', 'en', { name: 'Saved local name', email: 'saved@example.test', error: '<img src=x onerror=alert(1)>' });
  assert.match(html, /value="Saved local name"/); assert.match(html, /value="saved@example.test"/);
  assert.match(html, /&lt;img src=x onerror=alert\(1\)&gt;/);
  assert.doesNotMatch(html, /<img src=x/);
});
test('auth redirects are limited to known private routes', () => {
  assert.equal(accountReturnPath('/admin'), '/admin'); assert.equal(accountReturnPath('/dashboard'), '/dashboard');
  for (const path of ['https://example.invalid', '//example.invalid', '/admin?redirect=elsewhere', '/es/admin', null, '__proto__']) assert.equal(accountReturnPath(path), '/dashboard');
});
test('only the explicit property request intent survives login',()=>{assert.equal(accountAfterLoginPath('/dashboard','?next=property-request'),'/dashboard?tab=properties&request=1');assert.equal(accountAfterLoginPath('/admin','?next=property-request'),'/admin');for(const next of ['https://attacker.test','//attacker.test','/admin','property-request-other'])assert.equal(accountAfterLoginPath(undefined,'?next='+encodeURIComponent(next)),'/dashboard');});
test('consumed Firebase link parameters are removed while the selected language remains', () => {
  const cleaned = cleanAccountAccessUrl('https://krakenpfm.ch/es/customer-access?lang=es&mode=signIn&oobCode=secret-capability&apiKey=public-config&continueUrl=https%3A%2F%2Fexample.invalid&languageCode=es&tenantId=tenant&link=secret-link&deep_link_id=secret#home');
  assert.equal(cleaned, '/es/customer-access?lang=es#home');
});
test('registration renders phone, password guidance and privacy in all six languages',()=>{
 for(const locale of ['de','en','es','pt','it','fr']){
  const html=render('register',locale,{phone:'+41000000000'});
  assert.match(html,/type="tel"/);assert.match(html,/autocomplete="tel"/i);assert.match(html,/minlength="8"/i);
  assert.ok(html.includes(securityText(locale,'minimum')));assert.ok(html.includes(securityText(locale,'show')));
  assert.match(html,new RegExp(`href="${locale==='de'?'':'/'+locale}/gdpr" target="_blank" rel="noopener noreferrer"`));
 }
});
test('admin entry has its own translated heading and no registration or customer copy',()=>{
 for(const locale of ['de','en','es','pt','it','fr']){const html=render('login',locale,{admin:true});assert.ok(html.includes(`<h1>${securityText(locale,'adminTitle')}</h1>`));assert.doesNotMatch(html,/href="[^\"]*\/register"|href="[^\"]*\/customer-access"|auth-guest|auth-story/);assert.ok(!html.includes(accountText(locale,'guest')));}
});
test('email-link navigation is absent until the backend explicitly enables it',()=>{
 assert.doesNotMatch(render('login','de',{accessEnabled:false}),/href="\/customer-access"/);
 assert.match(render('login','de',{accessEnabled:true}),/href="\/customer-access"/);
});
