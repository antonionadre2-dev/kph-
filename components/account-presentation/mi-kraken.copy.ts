import { routeLanguage, type RouteLanguage } from '../../src/routing/site-paths';

export type MiKrakenCopy = {
  name: string; title: string; intro: string;
  benefits: readonly { title: string; description: string }[];
  register: string; login: string; trust: string; guest: string; privacy: string;
  welcome: string; welcomeUnnamed: string; returningIntro: string; dashboard: string;
  compactTitle: string; compactIntro: string; compactReadyIntro: string; compactRegister: string; dismiss: string;
  preview: { example: string; label: string; greeting: string; next: string; service: string; date: string; confirmed: string; home: string; homeDetails: string; repeat: string };
  /** Editorially prepared only: QR payments are not yet an enabled customer capability. */
  futureInvoiceBenefit: { title: string; description: string };
};

export const miKrakenCopy: Record<RouteLanguage, MiKrakenCopy> = {
  de: {
    name: 'Mein Kraken', title: 'Ihre nächste Reinigung, einfacher geplant.', intro: 'Speichern Sie Ihre Wohnung einmal. Beim nächsten Mal übernehmen Sie Ihre Angaben und prüfen nur noch, was sich geändert hat.',
    benefits: [
      { title: 'Gespeicherte Wohnung', description: 'Adresse, Fläche und Zimmer geben Sie nur einmal ein.' },
      { title: 'Ihre Aufträge', description: 'Datum, Status und Nachrichten an einem Ort.' },
      { title: 'Erneut buchen', description: 'Übernehmen Sie Ihre Angaben und prüfen Sie den nächsten Einsatz.' },
    ],
    register: 'Konto kostenlos erstellen', login: 'Ich habe bereits ein Konto', trust: 'Kostenlos · Mit Google oder E-Mail · Sie können auch', guest: 'ohne Konto anfragen', privacy: 'Datenschutz',
    welcome: 'Willkommen zurück, {name}', welcomeUnnamed: 'Willkommen zurück', returningIntro: 'Ihre gespeicherten Wohnungen, Aufträge und Nachrichten finden Sie in Mein Kraken.', dashboard: 'Zu Mein Kraken',
    compactTitle: 'Angaben für das nächste Mal speichern?', compactIntro: 'Erstellen Sie ein Konto und speichern Sie Ihre Wohnung für die nächste Anfrage.', compactReadyIntro: 'Ihre Angaben können Sie im Konto übernehmen. Prüfen und bestätigen Sie sie nach der Registrierung.', compactRegister: 'Konto erstellen', dismiss: 'Nicht jetzt',
    preview: { example: 'Beispiel', label: 'Beispielansicht von Mein Kraken: nächster Einsatz, gespeicherte Wohnung und erneut buchen.', greeting: 'Guten Tag, Anna', next: 'Nächster Einsatz', service: 'Regelmässige Reinigung', date: 'Do, 17. Dez., 10:00', confirmed: 'Bestätigt', home: 'Meine Wohnung', homeDetails: 'Schaffhausen · 3.5 Zimmer · 80 m²', repeat: 'Erneut buchen' },
    futureInvoiceBenefit: { title: 'Rechnungen und Zahlungen', description: 'Rechnung ansehen und mit TWINT, Karte oder QR-Rechnung bezahlen.' },
  },
  en: {
    name: 'My Kraken', title: 'Your next clean, easier to plan.', intro: 'Save your home once. Next time, reuse your details and review what has changed.',
    benefits: [
      { title: 'Your saved home', description: 'Enter your address, floor area and rooms just once.' },
      { title: 'Your bookings', description: 'Dates, status and messages in one place.' },
      { title: 'Book again', description: 'Reuse your details and review your next service.' },
    ],
    register: 'Create my free account', login: 'I already have an account', trust: 'Free · With Google or email · You can also', guest: 'request a service without an account', privacy: 'Privacy policy',
    welcome: 'Welcome back, {name}', welcomeUnnamed: 'Welcome back', returningIntro: 'Find your saved homes, bookings and messages in My Kraken.', dashboard: 'Go to My Kraken',
    compactTitle: 'Save your details for next time?', compactIntro: 'Create an account and save your home for your next request.', compactReadyIntro: 'You can bring your details into your account. Review and confirm them after registering.', compactRegister: 'Create an account', dismiss: 'Not now',
    preview: { example: 'Example', label: 'Example of My Kraken: next service, saved home and booking again.', greeting: 'Hello, Anna', next: 'Next service', service: 'Regular cleaning', date: 'Thu, 17 Dec, 10:00', confirmed: 'Confirmed', home: 'My home', homeDetails: 'Schaffhausen · 3.5 rooms · 80 m²', repeat: 'Book again' },
    futureInvoiceBenefit: { title: 'Invoices and payments', description: 'View your invoice and pay with TWINT, card or a QR-bill.' },
  },
  es: {
    name: 'Mi Kraken', title: 'Su próxima limpieza, más fácil de planificar.', intro: 'Guarde su vivienda una vez. La próxima vez podrá recuperar sus datos y revisar lo que haya cambiado.',
    benefits: [
      { title: 'Vivienda guardada', description: 'Dirección, metros y habitaciones se escriben una sola vez.' },
      { title: 'Sus encargos', description: 'Fecha, estado y mensajes en un mismo lugar.' },
      { title: 'Pedir de nuevo', description: 'Recupere sus datos y revise el próximo servicio.' },
    ],
    register: 'Crear mi cuenta gratis', login: 'Ya tengo cuenta', trust: 'Gratis · Con Google o con su correo · También puede', guest: 'solicitar sin cuenta', privacy: 'Privacidad',
    welcome: 'Le damos la bienvenida de nuevo, {name}', welcomeUnnamed: 'Le damos la bienvenida de nuevo', returningIntro: 'Encontrará sus viviendas guardadas, encargos y mensajes en Mi Kraken.', dashboard: 'Ir a Mi Kraken',
    compactTitle: '¿Guardar sus datos para la próxima vez?', compactIntro: 'Cree una cuenta y guarde su vivienda para su próxima solicitud.', compactReadyIntro: 'Podrá incorporar sus datos a la cuenta. Revíselos y confírmelos después de registrarse.', compactRegister: 'Crear cuenta', dismiss: 'Ahora no',
    preview: { example: 'Ejemplo', label: 'Vista de ejemplo de Mi Kraken: próximo servicio, vivienda guardada y pedir de nuevo.', greeting: 'Buenos días, Anna', next: 'Próximo servicio', service: 'Limpieza periódica', date: 'Jue., 17 dic., 10:00', confirmed: 'Confirmado', home: 'Mi vivienda', homeDetails: 'Schaffhausen · 3,5 habitaciones · 80 m²', repeat: 'Pedir de nuevo' },
    futureInvoiceBenefit: { title: 'Facturas y pagos', description: 'Consulte su factura y pague con TWINT, tarjeta o factura QR.' },
  },
  pt: {
    name: 'O meu Kraken', title: 'A sua próxima limpeza, mais fácil de planear.', intro: 'Guarde a sua casa uma vez. Da próxima vez, poderá recuperar os seus dados e rever o que mudou.',
    benefits: [
      { title: 'Casa guardada', description: 'Introduza a morada, a área e as divisões uma única vez.' },
      { title: 'Os seus serviços', description: 'Data, estado e mensagens no mesmo lugar.' },
      { title: 'Pedir novamente', description: 'Recupere os seus dados e reveja o próximo serviço.' },
    ],
    register: 'Criar a minha conta grátis', login: 'Já tenho conta', trust: 'Grátis · Com Google ou email · Também pode', guest: 'pedir um serviço sem conta', privacy: 'Privacidade',
    welcome: 'Bem-vindo de novo, {name}', welcomeUnnamed: 'Bem-vindo de novo', returningIntro: 'Encontre as suas casas guardadas, serviços e mensagens em O meu Kraken.', dashboard: 'Ir para O meu Kraken',
    compactTitle: 'Guardar os seus dados para a próxima vez?', compactIntro: 'Crie uma conta e guarde a sua casa para o próximo pedido.', compactReadyIntro: 'Poderá transferir os seus dados para a conta. Reveja-os e confirme-os após o registo.', compactRegister: 'Criar conta', dismiss: 'Agora não',
    preview: { example: 'Exemplo', label: 'Exemplo de O meu Kraken: próximo serviço, casa guardada e pedir novamente.', greeting: 'Bom dia, Anna', next: 'Próximo serviço', service: 'Limpeza regular', date: 'Qui., 17 dez., 10:00', confirmed: 'Confirmado', home: 'A minha casa', homeDetails: 'Schaffhausen · 3,5 divisões · 80 m²', repeat: 'Pedir novamente' },
    futureInvoiceBenefit: { title: 'Faturas e pagamentos', description: 'Consulte a fatura e pague com TWINT, cartão ou fatura QR.' },
  },
  it: {
    name: 'Il mio Kraken', title: 'La sua prossima pulizia, più facile da organizzare.', intro: 'Salvi la sua abitazione una volta. La prossima volta potrà recuperare i dati e verificare cosa è cambiato.',
    benefits: [
      { title: 'Abitazione salvata', description: 'Inserisca indirizzo, superficie e locali una sola volta.' },
      { title: 'I suoi incarichi', description: 'Data, stato e messaggi in un unico posto.' },
      { title: 'Richiedere di nuovo', description: 'Recuperi i suoi dati e verifichi il prossimo servizio.' },
    ],
    register: 'Creare il mio account gratuito', login: 'Ho già un account', trust: 'Gratuito · Con Google o email · Può anche', guest: 'richiedere un servizio senza account', privacy: 'Privacy',
    welcome: 'Bentornato, {name}', welcomeUnnamed: 'Bentornato', returningIntro: 'Troverà le abitazioni salvate, gli incarichi e i messaggi in Il mio Kraken.', dashboard: 'Vai a Il mio Kraken',
    compactTitle: 'Salvare i suoi dati per la prossima volta?', compactIntro: 'Crei un account e salvi la sua abitazione per la prossima richiesta.', compactReadyIntro: 'Potrà trasferire i suoi dati nell’account. Li verifichi e confermi dopo la registrazione.', compactRegister: 'Creare un account', dismiss: 'Non ora',
    preview: { example: 'Esempio', label: 'Esempio di Il mio Kraken: prossimo servizio, abitazione salvata e nuova richiesta.', greeting: 'Buongiorno, Anna', next: 'Prossimo servizio', service: 'Pulizia regolare', date: 'Gio, 17 dic, 10:00', confirmed: 'Confermato', home: 'La mia abitazione', homeDetails: 'Schaffhausen · 3,5 locali · 80 m²', repeat: 'Richiedere di nuovo' },
    futureInvoiceBenefit: { title: 'Fatture e pagamenti', description: 'Consulti la fattura e paghi con TWINT, carta o fattura QR.' },
  },
  fr: {
    name: 'Mon Kraken', title: 'Votre prochain nettoyage, plus simple à organiser.', intro: 'Enregistrez votre logement une fois. La prochaine fois, reprenez vos informations et vérifiez ce qui a changé.',
    benefits: [
      { title: 'Logement enregistré', description: 'Saisissez adresse, surface et pièces une seule fois.' },
      { title: 'Vos prestations', description: 'Date, statut et messages au même endroit.' },
      { title: 'Demander à nouveau', description: 'Reprenez vos informations et vérifiez la prochaine prestation.' },
    ],
    register: 'Créer mon compte gratuit', login: 'J’ai déjà un compte', trust: 'Gratuit · Avec Google ou votre e-mail · Vous pouvez aussi', guest: 'faire une demande sans compte', privacy: 'Confidentialité',
    welcome: 'Heureux de vous retrouver, {name}', welcomeUnnamed: 'Heureux de vous retrouver', returningIntro: 'Retrouvez vos logements enregistrés, prestations et messages dans Mon Kraken.', dashboard: 'Accéder à Mon Kraken',
    compactTitle: 'Enregistrer vos informations pour la prochaine fois ?', compactIntro: 'Créez un compte et enregistrez votre logement pour votre prochaine demande.', compactReadyIntro: 'Vous pourrez reprendre vos informations dans votre compte. Vérifiez-les et confirmez-les après l’inscription.', compactRegister: 'Créer un compte', dismiss: 'Pas maintenant',
    preview: { example: 'Exemple', label: 'Exemple de Mon Kraken : prochaine prestation, logement enregistré et nouvelle demande.', greeting: 'Bonjour, Anna', next: 'Prochaine prestation', service: 'Nettoyage régulier', date: 'Jeu. 17 déc., 10:00', confirmed: 'Confirmé', home: 'Mon logement', homeDetails: 'Schaffhausen · 3,5 pièces · 80 m²', repeat: 'Demander à nouveau' },
    futureInvoiceBenefit: { title: 'Factures et paiements', description: 'Consultez la facture et payez avec TWINT, carte ou facture QR.' },
  },
};

export function getMiKrakenCopy(language: unknown): MiKrakenCopy { return miKrakenCopy[routeLanguage(language) || 'de']; }

/** Disabled pending an end-to-end production check of the advertised payment methods. */
export const MI_KRAKEN_INVOICE_BENEFIT_ENABLED = false as const;
