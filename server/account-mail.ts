import type { AccountMail } from './account-auth.ts';
import { BUSINESS_HOURS, businessHoursLongLabel } from '../src/config/business-hours.mjs';
const copy:Record<string,string[]>={
 de:['Passwort zurücksetzen','Sicher bei Kraken anmelden','Neue Anmeldung in Ihrer Verwaltung','Dieser Link kann nur einmal verwendet werden.','Passwort ändern','Anmelden','Wenn Sie diese Anmeldung nicht kennen, ändern Sie Ihr Passwort und melden Sie alle Geräte ab.','Gültig bis'],
 en:['Reset your password','Sign in securely to Kraken','New sign-in to your administration','This link can only be used once.','Change password','Sign in','If you do not recognise this sign-in, change your password and sign out on all devices.','Valid until'],
 es:['Restablecer su contraseña','Acceder a Kraken de forma segura','Nuevo acceso a su administración','Este enlace solo puede utilizarse una vez.','Cambiar contraseña','Entrar','Si no reconoce este acceso, cambie su contraseña y cierre la sesión en todos los dispositivos.','Válido hasta'],
 pt:['Repor a sua palavra-passe','Entrar no Kraken em segurança','Novo acesso à sua administração','Esta ligação só pode ser utilizada uma vez.','Alterar palavra-passe','Entrar','Se não reconhece este acesso, altere a sua palavra-passe e termine a sessão em todos os dispositivos.','Válido até'],
 it:['Reimposti la password','Acceda a Kraken in sicurezza','Nuovo accesso alla sua amministrazione','Questo link può essere utilizzato una sola volta.','Cambia password','Accedi','Se non riconosce questo accesso, cambi la password e disconnetta tutti i dispositivi.','Valido fino al'],
 fr:['Réinitialiser votre mot de passe','Se connecter à Kraken en toute sécurité','Nouvelle connexion à votre administration','Ce lien ne peut être utilisé qu’une seule fois.','Changer le mot de passe','Se connecter','Si vous ne reconnaissez pas cette connexion, changez votre mot de passe et déconnectez tous les appareils.','Valable jusqu’au']
};
const escape=(s:string)=>s.replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]!));
/** Only application-issued same-origin links enter these security emails. */
export function renderAccountMail(mail:AccountMail,origin:string,from:string){
 const language=Object.hasOwn(copy,mail.language)?mail.language:'de',t=copy[language],title=t[mail.kind==='password_reset'?0:mail.kind==='email_link'?1:2];
 let url='';if(mail.url){const parsed=new URL(mail.url);if(parsed.origin!==new URL(origin).origin||!['/login','/customer-access'].includes(parsed.pathname))throw Error('INVALID_ACCOUNT_MAIL_LINK');url=parsed.href;}
 const expiry=mail.expiresAt?`${t[7]}: ${new Intl.DateTimeFormat(language==='de'?'de-CH':language,{dateStyle:'medium',timeStyle:'short',timeZone:BUSINESS_HOURS.timeZone}).format(mail.expiresAt)} (${BUSINESS_HOURS.timeZone})`:'';
 const body=mail.kind==='new_device'?t[6]:t[3],label=t[mail.kind==='password_reset'?4:5],hours=businessHoursLongLabel(language);
 return{from,to:mail.email,subject:`Kraken · ${title}`,idempotencyKey:mail.idempotencyKey,text:[title,body,expiry,url,'Kraken PFM · kai@krakenpfm.ch',hours].filter(Boolean).join('\n\n'),html:`<!doctype html><html lang="${language}"><body style="background:#f2f7fa;color:#082e50;font:16px Arial,sans-serif;padding:24px"><main style="max-width:600px;margin:auto;background:white;padding:28px;border-radius:18px"><strong>Kraken PFM</strong><h1>${escape(title)}</h1><p>${escape(body)}</p><p>${escape(expiry)}</p>${url?`<p><a href="${escape(url)}" style="display:inline-block;padding:15px 22px;background:#9ef0ce;color:#082e50;border-radius:10px">${escape(label)}</a></p>`:''}<p>kai@krakenpfm.ch<br>${escape(hours)}</p></main></body></html>`};
}
