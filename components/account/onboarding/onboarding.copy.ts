import type { Locale } from '../../../src/dashboard/types';

export interface OnboardingCopy {
  replay: string;
  welcomeTitle: string;
  welcomeNamedTitle: string;
  welcomeBody: string;
  start: string;
  later: string;
  close: string;
  skip: string;
  previous: string;
  next: string;
  finish: string;
  stepOf: string;
  preparing: string;
  steps: readonly { id: string; title: string; description: string }[];
}

export const onboardingCopy: Record<Locale, OnboardingCopy> = {
  de: {
    replay: 'Rundgang ansehen', welcomeTitle: 'Willkommen bei Kraken.',
    welcomeNamedTitle: 'Willkommen bei Kraken, {name}.',
    welcomeBody: 'Hier verwalten Sie Ihre Wohnungen, fragen Leistungen an und behalten Ihre Aufträge im Blick. Wir zeigen Ihnen, wie Sie starten.',
    start: 'Rundgang starten', later: 'Später', close: 'Rundgang schliessen',
    skip: 'Rundgang überspringen', previous: 'Zurück', next: 'Weiter', finish: 'Fertig',
    stepOf: 'Schritt {current} von {total}', preparing: 'Einen Moment bitte …',
    steps: [
      { id: 'overview', title: 'Ihr Überblick', description: 'Hier finden Sie Ihre Anfragen und den nächsten Schritt zu Ihrem Auftrag.' },
      { id: 'homes', title: 'Ihre Wohnungen', description: 'Speichern Sie die Angaben zu Ihren Wohnungen, um sie bei künftigen Anfragen wiederzuverwenden.' },
      { id: 'new-request', title: 'Eine Leistung anfragen', description: 'Wählen Sie die gewünschte Leistung und bereiten Sie Ihre Anfrage vor. Kraken prüft die Angaben und bestätigt den Auftrag vor der Zahlung.' },
      { id: 'orders', title: 'Ihre Aufträge', description: 'Sehen Sie den Stand Ihrer Anfragen und welche nächsten Schritte für Ihren Auftrag verfügbar sind.' },
      { id: 'account', title: 'Ihr Konto', description: 'Prüfen Sie Ihre Angaben und Einstellungen. Diesen Rundgang können Sie jederzeit erneut öffnen.' },
    ],
  },
  en: {
    replay: 'Take a tour', welcomeTitle: 'Welcome to Kraken.',
    welcomeNamedTitle: 'Welcome to Kraken, {name}.',
    welcomeBody: 'Manage your homes, request services and keep track of your jobs in one place. Let us show you how to get started.',
    start: 'Start the tour', later: 'Not now', close: 'Close tour',
    skip: 'Skip tour', previous: 'Back', next: 'Next', finish: 'Finish',
    stepOf: 'Step {current} of {total}', preparing: 'One moment …',
    steps: [
      { id: 'overview', title: 'Your overview', description: 'Find your requests and the next step for each job here.' },
      { id: 'homes', title: 'Your homes', description: 'Save the details of your homes so you can use them again in future requests.' },
      { id: 'new-request', title: 'Request a service', description: 'Choose the service you need and prepare your request. Kraken reviews the details and confirms the job before payment.' },
      { id: 'orders', title: 'Your jobs', description: 'Check the progress of your requests and the actions available for each job.' },
      { id: 'account', title: 'Your account', description: 'Review your details and preferences. You can open this tour again whenever you need it.' },
    ],
  },
  es: {
    replay: 'Ver recorrido', welcomeTitle: 'Bienvenido a Kraken.',
    welcomeNamedTitle: 'Bienvenido a Kraken, {name}.',
    welcomeBody: 'Aquí puede organizar sus viviendas, solicitar servicios y seguir sus encargos. Le enseñamos cómo empezar.',
    start: 'Empezar el recorrido', later: 'Ahora no', close: 'Cerrar recorrido',
    skip: 'Omitir recorrido', previous: 'Anterior', next: 'Siguiente', finish: 'Terminar',
    stepOf: 'Paso {current} de {total}', preparing: 'Un momento…',
    steps: [
      { id: 'overview', title: 'Su resumen', description: 'Desde aquí puede ver sus solicitudes y encontrar el siguiente paso de cada encargo.' },
      { id: 'homes', title: 'Mis viviendas', description: 'Guarde los datos de sus viviendas para utilizarlos en futuras solicitudes.' },
      { id: 'new-request', title: 'Solicitar un servicio', description: 'Elija el servicio y prepare su solicitud. Kraken revisará los detalles y confirmará el encargo antes del pago.' },
      { id: 'orders', title: 'Mis encargos', description: 'Consulte cómo avanza cada solicitud y las acciones disponibles para su encargo.' },
      { id: 'account', title: 'Mi cuenta', description: 'Revise sus datos y preferencias. Puede volver a abrir este recorrido cuando lo necesite.' },
    ],
  },
  pt: {
    replay: 'Ver apresentação', welcomeTitle: 'Bem-vindo à Kraken.',
    welcomeNamedTitle: 'Bem-vindo à Kraken, {name}.',
    welcomeBody: 'Aqui pode organizar as suas casas, pedir serviços e acompanhar os seus pedidos. Mostramos-lhe como começar.',
    start: 'Começar a apresentação', later: 'Agora não', close: 'Fechar apresentação',
    skip: 'Saltar apresentação', previous: 'Anterior', next: 'Seguinte', finish: 'Terminar',
    stepOf: 'Passo {current} de {total}', preparing: 'Um momento…',
    steps: [
      { id: 'overview', title: 'A sua visão geral', description: 'Encontre os seus pedidos e o próximo passo de cada serviço.' },
      { id: 'homes', title: 'As minhas casas', description: 'Guarde os dados das suas casas para os reutilizar em futuros pedidos.' },
      { id: 'new-request', title: 'Pedir um serviço', description: 'Escolha o serviço e prepare o seu pedido. A Kraken revê os dados e confirma o serviço antes do pagamento.' },
      { id: 'orders', title: 'Os meus pedidos', description: 'Consulte o estado de cada pedido e as ações disponíveis para o seu serviço.' },
      { id: 'account', title: 'A minha conta', description: 'Reveja os seus dados e preferências. Pode voltar a abrir esta apresentação quando precisar.' },
    ],
  },
  it: {
    replay: 'Guarda la guida', welcomeTitle: 'Benvenuto in Kraken.',
    welcomeNamedTitle: 'Benvenuto in Kraken, {name}.',
    welcomeBody: 'Qui può gestire le sue abitazioni, richiedere servizi e seguire i suoi incarichi. Le mostriamo come iniziare.',
    start: 'Inizia la guida', later: 'Non ora', close: 'Chiudi la guida',
    skip: 'Salta la guida', previous: 'Indietro', next: 'Avanti', finish: 'Fine',
    stepOf: 'Passaggio {current} di {total}', preparing: 'Un momento…',
    steps: [
      { id: 'overview', title: 'La sua panoramica', description: 'Qui trova le sue richieste e il passaggio successivo per ogni incarico.' },
      { id: 'homes', title: 'Le mie abitazioni', description: 'Salvi i dati delle sue abitazioni per riutilizzarli nelle richieste future.' },
      { id: 'new-request', title: 'Richiedere un servizio', description: 'Scelga il servizio e prepari la richiesta. Kraken verifica i dettagli e conferma l’incarico prima del pagamento.' },
      { id: 'orders', title: 'I miei incarichi', description: 'Consulti lo stato delle richieste e le azioni disponibili per ogni incarico.' },
      { id: 'account', title: 'Il mio account', description: 'Controlli i suoi dati e le preferenze. Può riaprire questa guida quando ne ha bisogno.' },
    ],
  },
  fr: {
    replay: 'Voir la visite', welcomeTitle: 'Bienvenue chez Kraken.',
    welcomeNamedTitle: 'Bienvenue chez Kraken, {name}.',
    welcomeBody: 'Retrouvez vos logements, demandez des services et suivez vos prestations au même endroit. Nous vous montrons comment commencer.',
    start: 'Commencer la visite', later: 'Plus tard', close: 'Fermer la visite',
    skip: 'Passer la visite', previous: 'Précédent', next: 'Suivant', finish: 'Terminer',
    stepOf: 'Étape {current} sur {total}', preparing: 'Un instant…',
    steps: [
      { id: 'overview', title: 'Votre aperçu', description: 'Retrouvez vos demandes et la prochaine étape pour chaque prestation.' },
      { id: 'homes', title: 'Mes logements', description: 'Enregistrez les informations de vos logements pour les réutiliser lors de vos prochaines demandes.' },
      { id: 'new-request', title: 'Demander un service', description: 'Choisissez le service et préparez votre demande. Kraken vérifie les détails et confirme la prestation avant le paiement.' },
      { id: 'orders', title: 'Mes prestations', description: 'Consultez l’avancement de vos demandes et les actions disponibles pour chaque prestation.' },
      { id: 'account', title: 'Mon compte', description: 'Vérifiez vos informations et vos préférences. Vous pouvez rouvrir cette visite quand vous le souhaitez.' },
    ],
  },
};
