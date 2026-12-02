import {normalizeHomeLanguage, type HomeLanguage} from '../components/home/homeTranslations.ts';
import {businessHoursSentence} from '../src/config/business-hours.mjs';
import {paymentMethodsSentence, paymentMethodsVerifiedAt, verifiedPayrexxMethods} from '../src/config/payment-methods.ts';
import {getTermsPolicy} from '../src/legal/terms-policy.ts';
import {publicHref} from '../src/routing/site-paths.ts';
import {KAI_CONTACT} from '../src/kai/facts.ts';
import {kaiPolicySummary} from '../src/kai/policy-summaries.ts';
import type {KaiDraft} from '../src/kai/types.ts';

const languages: readonly HomeLanguage[]=['de','en','es','pt','it','fr'];
type Row=readonly[string,string,string,string,string,string];
const pick=(row:Row,locale:HomeLanguage)=>row[languages.indexOf(locale)];
const fold=(s:string)=>s.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase();
type Topic='password'|'login'|'contact'|'materials'|'duration'|'twint'|'payment';
export function customerHelpTopic(message:string):Topic|undefined{
  const s=fold(message);
  if(/passwort.{0,25}vergess|vergess.{0,25}passwort|forgot.{0,25}password|reset.{0,25}password|olvid.{0,25}contras|esquec.{0,25}(?:senha|palavra.passe)|dimentic.{0,25}password|oubli.{0,25}mot.de.passe|recuper.{0,25}(?:contras|senha|password|passe)/.test(s))return'password';
  if(/anmeld|melde.{0,45}\ban\b|einlogg|log.?in|sign.?in|inici(?:ar|o) sesion|inici(?:ar|o) sessao|acceder.{0,20}cuenta|entrar.{0,20}(?:conta|cuenta)|acced.{0,20}account|connect.{0,20}compte/.test(s))return'login';
  if(/wie.{0,15}erreich|euch erreichen|sie erreichen|contact.{0,20}(?:you|kraken)|how.{0,20}(?:reach|contact)|telefon|whatsapp|correo|como.{0,20}contact|como.{0,20}falar|come.{0,20}contatt|comment.{0,20}(?:joindre|contact)/.test(s))return'contact';
  if(/putzmittel|reinigungsmittel|cleaning (?:products|supplies)|produits.{0,20}nettoy|produtos.{0,20}limpeza|prodotti.{0,20}pulizi|productos.{0,20}limpieza/.test(s))return'materials';
  const paymentTime=/bezahl|zahl|\bpay\b|payment|pag(?:ar|o|amento|are)|paiement|payer/.test(s);
  if(paymentTime&&/wie lange|how long|cuanto tiempo|quanto tempo|combien de temps|deadline|frist|plazo/.test(s))return'payment';
  if(!paymentTime&&/wie lange|dauer|duration|how long|cuanto (?:tiempo|dura)|quanto (?:tempo|dura)|combien de temps/.test(s))return'duration';
  if(/twint/.test(s))return'twint';
  const price=/wie viel|wie teuer|how much|cost|preis|precio|preco|prezzo|combien|cuanto|quanto.{0,10}(?:cust|pag)/.test(s);
  if(!price&&/wie.{0,15}(?:bezahl|zahl)|how.{0,15}pay|payment methods|metod.{0,15}pag|formas.{0,15}pag|como.{0,15}pag|comment.{0,15}pay|come.{0,15}pag/.test(s))return'payment';
}
const login:Row=[
  'Melden Sie sich bei Mein Kraken mit Google oder Ihrer E-Mail-Adresse und Ihrem Passwort an:',
  'Sign in to My Kraken with Google or your email address and password:',
  'Entre en Mi Kraken con Google o con su correo electrónico y contraseña:',
  'Entre em A minha Kraken com Google ou com o seu e-mail e palavra-passe:',
  'Acceda a Il mio Kraken con Google oppure con e-mail e password:',
  'Connectez-vous à Mon Kraken avec Google ou votre adresse e-mail et votre mot de passe :',
];
const password:Row=[
  'Hier können Sie mit Ihrer E-Mail-Adresse einen Link zum Zurücksetzen Ihres Passworts anfordern. Prüfen Sie danach auch Ihren Spamordner:',
  'Request a password-reset link using your email address here. Check your spam folder afterwards too:',
  'Solicite aquí un enlace para restablecer su contraseña con su correo electrónico. Revise también la carpeta de correo no deseado:',
  'Peça aqui uma ligação para redefinir a palavra-passe com o seu e-mail. Verifique também a pasta de spam:',
  'Richieda qui un link per reimpostare la password con la Sua e-mail. Controlli anche la posta indesiderata:',
  'Demandez ici un lien de réinitialisation avec votre adresse e-mail. Vérifiez aussi vos courriers indésirables :',
];
const contact:Row=[
  'Sie erreichen Kraken telefonisch unter', 'You can reach Kraken by phone at',
  'Puede contactar con Kraken por teléfono en', 'Pode contactar a Kraken pelo telefone',
  'Può contattare Kraken al numero', 'Vous pouvez joindre Kraken par téléphone au',
];
const unknownTwint:Row=[
  'Ob TWINT derzeit verfügbar ist, kann ich noch nicht bestätigen.',
  'I cannot yet confirm whether TWINT is currently available.',
  'Todavía no puedo confirmar si TWINT está disponible actualmente.',
  'Ainda não posso confirmar se o TWINT está atualmente disponível.',
  'Non posso ancora confermare se TWINT sia attualmente disponibile.',
  'Je ne peux pas encore confirmer si TWINT est actuellement disponible.',
];
const activeTwint:Row=['TWINT ist als aktive Zahlungsart bestätigt.','TWINT is confirmed as an active payment method.','TWINT está confirmado como método de pago activo.','O TWINT está confirmado como método de pagamento ativo.','TWINT è confermato come metodo di pagamento attivo.','TWINT est confirmé comme moyen de paiement actif.'];
const inactiveTwint:Row=['TWINT ist derzeit nicht in der bestätigten Liste aktiver Zahlungsarten.','TWINT is not currently in the verified list of active payment methods.','TWINT no figura actualmente en la lista verificada de métodos de pago activos.','O TWINT não consta atualmente da lista verificada de métodos de pagamento ativos.','TWINT non figura attualmente nell’elenco verificato dei metodi attivi.','TWINT ne figure actuellement pas dans la liste vérifiée des moyens de paiement actifs.'];
const duration:Row=[
  'Die Dauer vor Ort hängt von Fläche, Verschmutzung, ausgewählten Extras und Teamgrösse ab. Geben Sie den Umfang im Rechner an; bei Stundenleistungen können Sie dort die Stunden planen. Den Termin bestätigen wir persönlich.',
  'Time on site depends on floor area, condition, selected extras and team size. Enter the scope in the calculator; for hourly services you can plan the hours there. We confirm the appointment personally.',
  'La duración depende de la superficie, la suciedad, los extras elegidos y el tamaño del equipo. Indique el alcance en el calculador; en los servicios por horas puede planificar allí las horas. Confirmamos la cita personalmente.',
  'A duração depende da área, da sujidade, dos extras escolhidos e do tamanho da equipa. Indique o âmbito no simulador; nos serviços à hora pode planear aí as horas. Confirmamos a marcação pessoalmente.',
  'La durata dipende da superficie, sporco, extra scelti e dimensione del gruppo. Indichi le prestazioni nel calcolatore; per i servizi orari può pianificare lì le ore. Confermiamo personalmente l’appuntamento.',
  'La durée dépend de la surface, de l’état, des options et de la taille de l’équipe. Indiquez les prestations dans le calculateur ; pour les services horaires, vous pouvez y prévoir les heures. Nous confirmons personnellement le rendez-vous.',
];
const planned:Row=['Im Rechner angegebene Stunden:','Hours entered in the calculator:','Horas indicadas en el calculador:','Horas indicadas no simulador:','Ore indicate nel calcolatore:','Heures indiquées dans le calculateur :'];

/** Authoritative public answers bypass the model and never claim a live booking or unknown payment method. */
export function customerHelpAnswer(topic:Topic,language:unknown,draft:KaiDraft):{message:string;contactCard?:boolean}{
  const locale=normalizeHomeLanguage(language),url=(route:string)=>'https://krakenpfm.ch'+publicHref(route,locale);
  if(topic==='password'||topic==='login')return{message:pick(topic==='password'?password:login,locale)+' '+url(topic==='password'?'/login?reset=1':'/login')};
  if(topic==='contact')return{message:`${pick(contact,locale)} ${KAI_CONTACT.phone} (${KAI_CONTACT.telephone}). WhatsApp: ${KAI_CONTACT.whatsapp} · E-mail: mailto:${KAI_CONTACT.email}. ${businessHoursSentence(locale)}`,contactCard:true};
  if(topic==='materials')return{message:getTermsPolicy(locale).materials};
  if(topic==='duration'){
    const hours=Number(draft.fields.hours);
    const known=['regular','deep'].includes(draft.service||'')&&draft.fields.hours&&Number.isFinite(hours)&&hours>0&&hours<=200?`${pick(planned,locale)} ${new Intl.NumberFormat(locale==='de'?'de-CH':locale).format(hours)}. `:'';
    return{message:known+pick(duration,locale)+' '+url('/quote')};
  }
  if(topic==='twint'){
    const answer=!paymentMethodsVerifiedAt?unknownTwint:verifiedPayrexxMethods.some(method=>method.toLowerCase()==='twint')?activeTwint:inactiveTwint;
    return{message:pick(answer,locale)+' '+paymentMethodsSentence(locale)};
  }
  return{message:kaiPolicySummary('payment',locale)+' '+paymentMethodsSentence(locale)};
}
