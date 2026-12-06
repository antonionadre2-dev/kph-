export const CONTACT_ROUTE_LANGUAGES = ['de', 'en', 'es', 'pt', 'it', 'fr'] as const;
export type ContactRouteLanguage = typeof CONTACT_ROUTE_LANGUAGES[number];
export type ContactRouteCopy = {
  title: string; buttonOpen: string; buttonClose: string; loading: string; intro: string;
  addressLabel: string; placeholder: string; search: string; searching: string; retry: string;
  directionLabel: string; outbound: string; inbound: string; resultsLabel: string; resultsIntro: string;
  loadingRoute: string; destination: string; distance: string; duration: string;
  postcodeApproximate: string; placeApproximate: string; estimated: string;
  openMap: string; externalMapHint: string; attribution: string;
  noResults: string; noRoute: string; notConfigured: string; invalidRequest: string;
  rateLimited: string; unavailable: string; outsideDesktop: string; outsideMobile: string;
  dataUse: string; privacyLabel: string;
};

const copy: Record<ContactRouteLanguage, ContactRouteCopy> = {
  de: {
    title: 'Ihr Weg mit Kraken', buttonOpen: 'Fahrstrecke berechnen', buttonClose: 'Routenplanung schliessen',
    loading: 'Routenplanung wird geladen …', intro: 'Geben Sie eine Adresse oder Postleitzahl in der Schweiz ein und wählen Sie den passenden Treffer.',
    addressLabel: 'Adresse oder Schweizer Postleitzahl', placeholder: 'Zum Beispiel Bahnhofstrasse 1, Zürich',
    search: 'Suchen', searching: 'Adresse wird gesucht …', retry: 'Erneut versuchen',
    directionLabel: 'Fahrtrichtung', outbound: 'Kraken → Ihre Adresse', inbound: 'Ihre Adresse → Kraken',
    resultsLabel: 'Gefundene Adressen und Orte', resultsIntro: 'Wählen Sie den gewünschten Ort aus.',
    loadingRoute: 'Fahrstrecke wird berechnet …', destination: 'Ausgewählter Ort', distance: 'Fahrstrecke', duration: 'Geschätzte Fahrzeit',
    postcodeApproximate: 'Eine Postleitzahl bezeichnet ein Gebiet, keine genaue Adresse. Geben Sie für ein genaueres Ziel die vollständige Adresse ein.',
    placeApproximate: 'Der ausgewählte Ort ist ein ungefährer Bezugspunkt. Eine vollständige Adresse macht das Ziel genauer.',
    estimated: 'Geschätzte Autofahrt ohne Live-Verkehr. Die Berechnung bestätigt keine Verfügbarkeit des Services.',
    openMap: 'Route in Google Maps öffnen', externalMapHint: 'Google Maps öffnet sich erst über diesen Link und erhält dabei die Koordinaten der Strecke.',
    attribution: 'Routenberechnung und Kartendaten', noResults: 'Keine passende Schweizer Adresse gefunden. Prüfen Sie die Eingabe und versuchen Sie es erneut.',
    noRoute: 'Für dieses Ziel wurde keine befahrbare Route gefunden. Wählen Sie eine andere Adresse.',
    notConfigured: 'Die Berechnung ist derzeit nicht verfügbar. Bitte kontaktieren Sie uns für die Planung.',
    invalidRequest: 'Prüfen Sie die Adresse oder geben Sie eine vierstellige Schweizer Postleitzahl ein.',
    rateLimited: 'Zu viele Anfragen. Warten Sie einen Moment und versuchen Sie es erneut.',
    unavailable: 'Die Strecke konnte gerade nicht berechnet werden. Versuchen Sie es erneut.',
    outsideDesktop: 'Die Strecke liegt ausserhalb dieser Regionalkarte. Entfernung und Fahrzeit sind berechnet; öffnen Sie die vollständige Route in Google Maps.',
    outsideMobile: 'Die vollständige Strecke passt nicht in diesen mobilen Kartenausschnitt. Öffnen Sie die Route in Google Maps.',
    dataUse: 'Bei der Suche wird das Ziel bei swisstopo abgefragt. Für die Routenberechnung werden seine Koordinaten an HeiGIT/openrouteservice übermittelt.', privacyLabel: 'Datenschutz',
  },
  en: {
    title: 'Your journey with Kraken', buttonOpen: 'Calculate a route', buttonClose: 'Close route planner',
    loading: 'Loading the route planner…', intro: 'Enter an address or postcode in Switzerland, then choose the matching result.',
    addressLabel: 'Address or Swiss postcode', placeholder: 'For example Bahnhofstrasse 1, Zurich',
    search: 'Search', searching: 'Searching for the address…', retry: 'Try again',
    directionLabel: 'Direction of travel', outbound: 'Kraken → your address', inbound: 'Your address → Kraken',
    resultsLabel: 'Matching addresses and places', resultsIntro: 'Choose the place you mean.',
    loadingRoute: 'Calculating the route…', destination: 'Selected place', distance: 'Driving distance', duration: 'Estimated driving time',
    postcodeApproximate: 'A postcode identifies an area, not an exact address. Enter the full address for a more precise destination.',
    placeApproximate: 'The selected place is an approximate reference point. A full address gives a more precise destination.',
    estimated: 'Estimated driving time without live traffic. Calculating a route does not confirm service availability.',
    openMap: 'Open the route in Google Maps', externalMapHint: 'Google Maps opens only when you follow this link and receives the route coordinates.',
    attribution: 'Routing and map data', noResults: 'No matching Swiss address found. Check your search and try again.',
    noRoute: 'No drivable route was found for this destination. Choose another address.',
    notConfigured: 'Route calculation is currently unavailable. Please contact us to plan your journey.',
    invalidRequest: 'Check the address or enter a four-digit Swiss postcode.',
    rateLimited: 'There have been too many requests. Wait a moment and try again.',
    unavailable: 'The route could not be calculated just now. Please try again.',
    outsideDesktop: 'The route extends beyond this regional map. Distance and time have been calculated; open the complete route in Google Maps.',
    outsideMobile: 'The complete route does not fit in this mobile map view. Open the route in Google Maps.',
    dataUse: 'Searching looks up your destination with swisstopo. Calculating a route sends its coordinates to HeiGIT/openrouteservice.', privacyLabel: 'Privacy',
  },
  es: {
    title: 'Su trayecto con Kraken', buttonOpen: 'Calcular trayecto', buttonClose: 'Cerrar el planificador',
    loading: 'Cargando el planificador…', intro: 'Introduzca una dirección o un código postal de Suiza y elija el resultado que corresponda.',
    addressLabel: 'Dirección o código postal de Suiza', placeholder: 'Por ejemplo Bahnhofstrasse 1, Zúrich',
    search: 'Buscar', searching: 'Buscando la dirección…', retry: 'Volver a intentarlo',
    directionLabel: 'Sentido del trayecto', outbound: 'Kraken → su dirección', inbound: 'Su dirección → Kraken',
    resultsLabel: 'Direcciones y lugares encontrados', resultsIntro: 'Seleccione el lugar que busca.',
    loadingRoute: 'Calculando el trayecto…', destination: 'Lugar seleccionado', distance: 'Distancia por carretera', duration: 'Tiempo de conducción estimado',
    postcodeApproximate: 'Un código postal identifica una zona, no una dirección exacta. Introduzca la dirección completa para precisar el destino.',
    placeApproximate: 'El lugar seleccionado es un punto de referencia aproximado. La dirección completa permite precisar el destino.',
    estimated: 'Estimación de conducción sin tráfico en directo. El cálculo no confirma la disponibilidad del servicio.',
    openMap: 'Abrir el trayecto en Google Maps', externalMapHint: 'Google Maps solo se abre al pulsar este enlace y recibe las coordenadas del trayecto.',
    attribution: 'Cálculo del trayecto y datos cartográficos', noResults: 'No se ha encontrado una dirección suiza que coincida. Revise la búsqueda e inténtelo de nuevo.',
    noRoute: 'No se ha encontrado un recorrido por carretera para este destino. Seleccione otra dirección.',
    notConfigured: 'El cálculo no está disponible ahora. Contacte con nosotros para planificar el trayecto.',
    invalidRequest: 'Revise la dirección o introduzca un código postal suizo de cuatro cifras.',
    rateLimited: 'Se han realizado demasiadas consultas. Espere un momento e inténtelo de nuevo.',
    unavailable: 'No se ha podido calcular el trayecto en este momento. Inténtelo de nuevo.',
    outsideDesktop: 'El trayecto queda fuera de este mapa regional. La distancia y el tiempo están calculados; abra el recorrido completo en Google Maps.',
    outsideMobile: 'El recorrido completo no cabe en este recorte del mapa para móvil. Abra el trayecto en Google Maps.',
    dataUse: 'Al buscar, el destino se consulta en swisstopo. Al calcular, sus coordenadas se envían a HeiGIT/openrouteservice para obtener el trayecto.', privacyLabel: 'Privacidad',
  },
  pt: {
    title: 'O seu trajeto com a Kraken', buttonOpen: 'Calcular trajeto', buttonClose: 'Fechar o planeador',
    loading: 'A carregar o planeador…', intro: 'Introduza uma morada ou um código postal da Suíça e escolha o resultado correspondente.',
    addressLabel: 'Morada ou código postal da Suíça', placeholder: 'Por exemplo Bahnhofstrasse 1, Zurique',
    search: 'Pesquisar', searching: 'A pesquisar a morada…', retry: 'Tentar novamente',
    directionLabel: 'Sentido do trajeto', outbound: 'Kraken → a sua morada', inbound: 'A sua morada → Kraken',
    resultsLabel: 'Moradas e locais encontrados', resultsIntro: 'Selecione o local que procura.',
    loadingRoute: 'A calcular o trajeto…', destination: 'Local selecionado', distance: 'Distância por estrada', duration: 'Tempo de condução estimado',
    postcodeApproximate: 'Um código postal identifica uma zona, não uma morada exata. Introduza a morada completa para indicar o destino com maior precisão.',
    placeApproximate: 'O local selecionado é um ponto de referência aproximado. A morada completa permite indicar o destino com maior precisão.',
    estimated: 'Estimativa de condução sem trânsito em direto. O cálculo não confirma a disponibilidade do serviço.',
    openMap: 'Abrir o trajeto no Google Maps', externalMapHint: 'O Google Maps só abre ao selecionar esta ligação e recebe as coordenadas do trajeto.',
    attribution: 'Cálculo do trajeto e dados cartográficos', noResults: 'Não foi encontrada uma morada suíça correspondente. Verifique a pesquisa e tente novamente.',
    noRoute: 'Não foi encontrado um percurso por estrada para este destino. Selecione outra morada.',
    notConfigured: 'O cálculo não está disponível neste momento. Contacte-nos para planear o trajeto.',
    invalidRequest: 'Verifique a morada ou introduza um código postal suíço de quatro algarismos.',
    rateLimited: 'Foram efetuadas demasiadas consultas. Aguarde um momento e tente novamente.',
    unavailable: 'Não foi possível calcular o trajeto neste momento. Tente novamente.',
    outsideDesktop: 'O trajeto ultrapassa este mapa regional. A distância e o tempo foram calculados; abra o percurso completo no Google Maps.',
    outsideMobile: 'O percurso completo não cabe neste recorte do mapa para telemóvel. Abra o trajeto no Google Maps.',
    dataUse: 'Ao pesquisar, o destino é consultado no swisstopo. Ao calcular, as suas coordenadas são enviadas à HeiGIT/openrouteservice para obter o trajeto.', privacyLabel: 'Privacidade',
  },
  it: {
    title: 'Il suo percorso con Kraken', buttonOpen: 'Calcolare il percorso', buttonClose: 'Chiudere la pianificazione',
    loading: 'Caricamento della pianificazione…', intro: 'Inserisca un indirizzo o un codice postale svizzero e scelga il risultato corrispondente.',
    addressLabel: 'Indirizzo o codice postale svizzero', placeholder: 'Per esempio Bahnhofstrasse 1, Zurigo',
    search: 'Cercare', searching: 'Ricerca dell’indirizzo…', retry: 'Riprovare',
    directionLabel: 'Direzione del percorso', outbound: 'Kraken → il suo indirizzo', inbound: 'Il suo indirizzo → Kraken',
    resultsLabel: 'Indirizzi e luoghi trovati', resultsIntro: 'Selezioni il luogo desiderato.',
    loadingRoute: 'Calcolo del percorso…', destination: 'Luogo selezionato', distance: 'Distanza su strada', duration: 'Tempo di guida stimato',
    postcodeApproximate: 'Un codice postale identifica una zona, non un indirizzo esatto. Inserisca l’indirizzo completo per precisare la destinazione.',
    placeApproximate: 'Il luogo selezionato è un punto di riferimento approssimativo. L’indirizzo completo permette di precisare la destinazione.',
    estimated: 'Stima del tragitto in auto senza traffico in tempo reale. Il calcolo non conferma la disponibilità del servizio.',
    openMap: 'Aprire il percorso in Google Maps', externalMapHint: 'Google Maps si apre solo selezionando questo collegamento e riceve le coordinate del percorso.',
    attribution: 'Calcolo del percorso e dati cartografici', noResults: 'Nessun indirizzo svizzero corrispondente. Controlli la ricerca e riprovi.',
    noRoute: 'Non è stato trovato un percorso stradale per questa destinazione. Selezioni un altro indirizzo.',
    notConfigured: 'Il calcolo non è disponibile al momento. Ci contatti per pianificare il tragitto.',
    invalidRequest: 'Controlli l’indirizzo o inserisca un codice postale svizzero di quattro cifre.',
    rateLimited: 'Sono state effettuate troppe richieste. Attenda un momento e riprovi.',
    unavailable: 'Non è stato possibile calcolare il percorso. Riprovi.',
    outsideDesktop: 'Il percorso si estende oltre questa mappa regionale. Distanza e tempo sono stati calcolati; apra il percorso completo in Google Maps.',
    outsideMobile: 'Il percorso completo non rientra in questo ritaglio della mappa per dispositivi mobili. Apra il percorso in Google Maps.',
    dataUse: 'Durante la ricerca, la destinazione viene cercata su swisstopo. Per calcolare il percorso, le sue coordinate vengono inviate a HeiGIT/openrouteservice.', privacyLabel: 'Privacy',
  },
  fr: {
    title: 'Votre trajet avec Kraken', buttonOpen: 'Calculer un trajet', buttonClose: 'Fermer le planificateur',
    loading: 'Chargement du planificateur…', intro: 'Saisissez une adresse ou un code postal suisse, puis choisissez le résultat correspondant.',
    addressLabel: 'Adresse ou code postal suisse', placeholder: 'Par exemple Bahnhofstrasse 1, Zurich',
    search: 'Rechercher', searching: 'Recherche de l’adresse…', retry: 'Réessayer',
    directionLabel: 'Sens du trajet', outbound: 'Kraken → votre adresse', inbound: 'Votre adresse → Kraken',
    resultsLabel: 'Adresses et lieux trouvés', resultsIntro: 'Sélectionnez le lieu recherché.',
    loadingRoute: 'Calcul du trajet…', destination: 'Lieu sélectionné', distance: 'Distance par la route', duration: 'Temps de conduite estimé',
    postcodeApproximate: 'Un code postal correspond à une zone, pas à une adresse précise. Saisissez l’adresse complète pour préciser la destination.',
    placeApproximate: 'Le lieu sélectionné est un point de référence approximatif. Une adresse complète permet de préciser la destination.',
    estimated: 'Estimation du trajet en voiture sans trafic en temps réel. Le calcul ne confirme pas la disponibilité du service.',
    openMap: 'Ouvrir le trajet dans Google Maps', externalMapHint: 'Google Maps s’ouvre uniquement si vous suivez ce lien et reçoit les coordonnées du trajet.',
    attribution: 'Calcul du trajet et données cartographiques', noResults: 'Aucune adresse suisse correspondante. Vérifiez votre recherche et réessayez.',
    noRoute: 'Aucun itinéraire routier trouvé pour cette destination. Sélectionnez une autre adresse.',
    notConfigured: 'Le calcul est momentanément indisponible. Contactez-nous pour préparer votre trajet.',
    invalidRequest: 'Vérifiez l’adresse ou saisissez un code postal suisse à quatre chiffres.',
    rateLimited: 'Trop de demandes ont été effectuées. Patientez un instant et réessayez.',
    unavailable: 'Le trajet n’a pas pu être calculé pour le moment. Réessayez.',
    outsideDesktop: 'Le trajet dépasse cette carte régionale. La distance et le temps ont été calculés ; ouvrez le trajet complet dans Google Maps.',
    outsideMobile: 'Le trajet complet ne tient pas dans cet extrait de carte pour mobile. Ouvrez le trajet dans Google Maps.',
    dataUse: 'La recherche consulte la destination auprès de swisstopo. Le calcul transmet ses coordonnées à HeiGIT/openrouteservice pour obtenir le trajet.', privacyLabel: 'Confidentialité',
  },
};

export function normalizeContactRouteLanguage(value: unknown): ContactRouteLanguage {
  const code = typeof value === 'string' ? value.trim().toLowerCase().replace(/_/g, '-').split('-')[0] : '';
  return CONTACT_ROUTE_LANGUAGES.includes(code as ContactRouteLanguage) ? code as ContactRouteLanguage : 'de';
}
export function getContactRouteCopy(language: unknown): ContactRouteCopy {
  return copy[normalizeContactRouteLanguage(language)];
}
export function contactRouteNumberLocale(language: unknown): string {
  return ({ de: 'de-CH', en: 'en-GB', es: 'es-ES', pt: 'pt-PT', it: 'it-IT', fr: 'fr-CH' })[normalizeContactRouteLanguage(language)];
}
