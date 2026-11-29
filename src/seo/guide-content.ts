import { normalizeHomeLanguage } from '../../components/home/homeTranslations.ts';
import { GUIDE_PATHS } from '../routing/guide-paths.ts';

/**
 * Reviewed guide articles. Each guide exists in all six site languages so its
 * canonical and reciprocal alternates describe genuinely translated content.
 * Guides contain no numeric prices: the calculator remains the only price source.
 */
export interface GuidePage {
  id: string;
  slug: string;
  seo: { title: string; description: string };
  eyebrow: string;
  h1: string;
  lead: string;
  sections: { title: string; paragraphs: string[] }[];
  checklistTitle: string;
  checklistIntro: string;
  checklist: { title: string; items: string[] }[];
  sourcesTitle: string;
  sources: { label: string; url: string }[];
  note: string;
  faqTitle: string;
  faqs: { question: string; answer: string }[];
  closing: { title: string; body: string; ctaLabel: string };
  relatedTitle: string;
  related: { label: string; path: string }[];
  ui: { home: string; breadcrumb: string; guides: string; terms: string };
}

export { GUIDE_PATHS };

const HANDOVER = GUIDE_PATHS[0];
const OR_267 = 'https://www.fedlex.admin.ch/eli/cc/27/317_321_377/de#art_267';
const relatedPaths = ['/umzugsreinigung/schaffhausen', '/umzugsreinigung/winterthur', '/umzugsreinigung/zuerich', '/kleine-umzuege'];
const related = (labels: string[]) => labels.map((label, index) => ({ label, path: relatedPaths[index] }));

const GUIDES: Record<string, GuidePage[]> = {
  de: [{
    id: 'wohnungsabgabe-checkliste', slug: HANDOVER,
    seo: {
      title: 'Wohnungsabgabe: Checkliste für die Reinigung | Kraken PFM',
      description: 'Checkliste für die Wohnungsabgabe: Küche, Bad, Fenster, Storen und Nebenräume. Was bei der Abnahme häufig geprüft wird und wie Sie sich vorbereiten.',
    },
    eyebrow: 'Ratgeber für Mieterinnen und Mieter',
    h1: 'Wohnungsabgabe: die Checkliste für die Reinigung',
    lead: 'Bei der Wohnungsabgabe prüft die Verwaltung, ob die Wohnung gereinigt und vollständig zurückgegeben wird. Massgebend sind Ihr Mietvertrag und die Vorgaben der Verwaltung. Diese Checkliste zeigt, welche Stellen häufig genau angeschaut werden und was Sie vor dem Termin klären sollten.',
    sections: [
      {
        title: 'Zuerst klären: Was verlangt Ihre Verwaltung?',
        paragraphs: [
          'Lesen Sie den Mietvertrag und fragen Sie die Verwaltung nach einem Merkblatt zur Wohnungsabgabe. Viele Verwaltungen halten darin fest, was gereinigt, entkalkt oder ersetzt werden soll. Klären Sie auch, ob Dübellöcher zu schliessen sind und welche Schlüssel Sie abgeben müssen.',
          'Planen Sie die Reinigung so, dass sie nach dem Auszug der Möbel und vor dem Abgabetermin stattfindet. Leere Räume lassen sich gründlicher reinigen, und Sie haben Zeit, einzelne Stellen nachzubessern.',
        ],
      },
      {
        title: 'Was das Gesetz zur Rückgabe sagt',
        paragraphs: [
          'Nach Art. 267 des Obligationenrechts geben Sie die Wohnung in dem Zustand zurück, der sich aus dem vertragsgemässen Gebrauch ergibt. Art. 267a hält fest, dass die Vermieterschaft den Zustand bei der Rückgabe prüft und Mängel, für die Sie einstehen sollen, sofort meldet.',
          'Lesen Sie das Übergabeprotokoll in Ruhe, bevor Sie unterschreiben. Sind Sie mit einem Punkt nicht einverstanden, können Sie das im Protokoll vermerken. Fotos vom Zustand der Wohnung helfen bei späteren Rückfragen.',
        ],
      },
      {
        title: 'Selber reinigen oder eine Firma beauftragen?',
        paragraphs: [
          'Wer selber reinigt, sollte genug Zeit und passendes Material für Backofen, Kalk und Storen einplanen. Eine Reinigungsfirma lohnt sich vor allem, wenn der Zügeltag ohnehin voll ist oder die Verwaltung eine gründliche Endreinigung erwartet.',
          'Kraken PFM übernimmt Umzugsreinigungen für Wohnungen bis 5.5 Zimmer in Schaffhausen, Winterthur und Zürich. Die Abnahmegarantie gilt nur für die Umzugsreinigung zum Pauschalpreis und nur für die in der Auftragsbestätigung vereinbarten Reinigungsarbeiten.',
        ],
      },
    ],
    checklistTitle: 'Checkliste: Diese Stellen werden häufig geprüft',
    checklistIntro: 'Die Liste ersetzt die Vorgaben Ihrer Verwaltung nicht. Sie hilft Ihnen, nichts Übliches zu vergessen.',
    checklist: [
      { title: 'Küche', items: ['Backofen, Bleche und Roste ohne eingebrannte Rückstände', 'Dampfabzug gereinigt, Filter gereinigt oder ersetzt', 'Kühlschrank und Gefrierfach abgetaut, Dichtungen sauber', 'Geschirrspüler mit gereinigtem Sieb', 'Schränke und Schubladen innen und aussen', 'Armaturen und Spülbecken ohne Kalk'] },
      { title: 'Bad und WC', items: ['Armaturen, Duschwand und Plättli ohne Kalk', 'WC auch unter dem Rand und am Sockel', 'Abflüsse frei und sauber', 'Lüftungsgitter entstaubt', 'Spiegelschrank innen und aussen'] },
      { title: 'Wohnräume', items: ['Fenster innen und aussen, Rahmen und Falze', 'Storen, Rollläden oder Fensterläden', 'Böden und Sockelleisten', 'Türen, Griffe, Lichtschalter und Steckdosen', 'Einbauschränke innen ausgewischt'] },
      { title: 'Nebenräume und Abgabe', items: ['Keller- und Estrichabteil leer und besenrein', 'Balkon oder Sitzplatz gewischt, Abläufe frei', 'Briefkasten und Milchkasten geleert und gereinigt', 'Alle Schlüssel vollständig bereit', 'Zählerstände notiert, falls verlangt'] },
    ],
    sourcesTitle: 'Offizielle Quelle',
    sources: [{ label: 'Obligationenrecht, Art. 267 und 267a (Fedlex)', url: OR_267 }],
    note: 'Dieser Ratgeber ist eine allgemeine Orientierung und keine Rechtsberatung. Bei Streitfragen helfen die Schlichtungsbehörde Ihres Wohnorts oder ein Mieterinnen- und Mieterverband.',
    faqTitle: 'Häufige Fragen zur Wohnungsabgabe',
    faqs: [
      { question: 'Wie sauber muss die Wohnung bei der Abgabe sein?', answer: 'Massgebend sind Ihr Mietvertrag und die Vorgaben Ihrer Verwaltung. Fragen Sie frühzeitig nach einem Merkblatt zur Wohnungsabgabe, damit Sie den erwarteten Umfang kennen.' },
      { question: 'Muss ich für normale Abnutzung aufkommen?', answer: 'Nach Art. 267 des Obligationenrechts geben Sie die Wohnung in dem Zustand zurück, der sich aus dem vertragsgemässen Gebrauch ergibt. Was im Einzelfall dazu zählt, klären Sie mit der Verwaltung oder der Schlichtungsbehörde.' },
      { question: 'Wann sollte ich die Umzugsreinigung planen?', answer: 'Am besten nach dem Auszug der Möbel und vor dem Abgabetermin. Fragen Sie Ihren Wunschtermin früh an, weil vor den üblichen Zügelterminen viele Haushalte gleichzeitig umziehen.' },
      { question: 'Was deckt die Abnahmegarantie von Kraken PFM?', answer: 'Die Abnahmegarantie gilt nur für die Umzugsreinigung zum Pauschalpreis und nur für die in der Auftragsbestätigung vereinbarten Reinigungsarbeiten. Reinigung auf Stundenbasis erfolgt ohne Abnahmegarantie. Die Einzelheiten stehen in den AGB.' },
    ],
    closing: { title: 'Umzugsreinigung planen', body: 'Geben Sie Zimmerzahl, Zustand und Wunschtermin im Rechner an. Sie sehen den Preis für Ihren Auftrag, bevor Sie anfragen. Eine Anfrage ist noch keine Terminbestätigung.', ctaLabel: 'Umzugsreinigung berechnen' },
    relatedTitle: 'Passende Leistungen',
    related: related(['Umzugsreinigung Schaffhausen', 'Umzugsreinigung Winterthur', 'Umzugsreinigung Zürich', 'Kleine Umzüge']),
    ui: { home: 'Startseite', breadcrumb: 'Brotkrumennavigation', guides: 'Ratgeber', terms: 'AGB ansehen' },
  }],
  en: [{
    id: 'wohnungsabgabe-checkliste', slug: HANDOVER,
    seo: {
      title: 'Flat handover in Switzerland: cleaning checklist | Kraken PFM',
      description: 'Cleaning checklist for handing back a rented flat in Switzerland: kitchen, bathroom, windows, shutters and storage rooms, plus how to prepare for the inspection.',
    },
    eyebrow: 'Guide for tenants',
    h1: 'Flat handover in Switzerland: the cleaning checklist',
    lead: 'When you hand back a rented flat, the property manager checks that it is clean and complete. Your tenancy agreement and the manager’s instructions set the standard. This checklist shows which areas are often inspected closely and what to clarify before the appointment.',
    sections: [
      {
        title: 'First, find out what your property manager expects',
        paragraphs: [
          'Read your tenancy agreement and ask the property manager for a handover information sheet. Many managers list what must be cleaned, descaled or replaced. Also ask whether dowel holes must be filled and which keys you need to return.',
          'Plan the cleaning for after the furniture has left and before the handover appointment. Empty rooms can be cleaned more thoroughly, and you keep time to touch up individual areas.',
        ],
      },
      {
        title: 'What Swiss law says about returning the flat',
        paragraphs: [
          'Under Article 267 of the Swiss Code of Obligations, you return the flat in the condition that results from use in accordance with the contract. Article 267a states that the landlord inspects the condition on return and immediately reports defects for which you are to be held responsible.',
          'Read the handover report carefully before you sign it. If you disagree with an item, you can note that in the report. Photos of the flat’s condition help with later questions.',
        ],
      },
      {
        title: 'Clean it yourself or hire a company?',
        paragraphs: [
          'If you clean yourself, allow enough time and suitable products for the oven, limescale and shutters. A cleaning company is most useful when moving day is already full or the manager expects a thorough final clean.',
          'Kraken PFM carries out end-of-tenancy cleaning for flats with up to 5.5 rooms in Schaffhausen, Winterthur and Zurich. The handover guarantee applies only to end-of-tenancy cleaning at a fixed price and only to the cleaning work agreed in the order confirmation.',
        ],
      },
    ],
    checklistTitle: 'Checklist: areas that are often inspected',
    checklistIntro: 'This list does not replace your property manager’s instructions. It helps you remember the usual points.',
    checklist: [
      { title: 'Kitchen', items: ['Oven, trays and racks free of burnt-on residue', 'Extractor hood cleaned, filter cleaned or replaced', 'Fridge and freezer defrosted, seals clean', 'Dishwasher with a cleaned filter', 'Cupboards and drawers inside and out', 'Taps and sink free of limescale'] },
      { title: 'Bathroom and toilet', items: ['Taps, shower screen and tiles free of limescale', 'Toilet, including under the rim and around the base', 'Drains clear and clean', 'Ventilation grille dusted', 'Mirror cabinet inside and out'] },
      { title: 'Living rooms', items: ['Windows inside and out, frames and rebates', 'Blinds, roller shutters or window shutters', 'Floors and skirting boards', 'Doors, handles, light switches and sockets', 'Built-in wardrobes wiped inside'] },
      { title: 'Storage rooms and handover', items: ['Cellar and attic compartments empty and swept', 'Balcony or patio swept, drains clear', 'Letterbox and parcel box emptied and cleaned', 'All keys ready and complete', 'Meter readings noted, if required'] },
    ],
    sourcesTitle: 'Official source',
    sources: [{ label: 'Swiss Code of Obligations, Art. 267 and 267a (Fedlex, in German)', url: OR_267 }],
    note: 'This guide gives general orientation and is not legal advice. For disputes, contact the conciliation authority where you live or a tenants’ association.',
    faqTitle: 'Common questions about the flat handover',
    faqs: [
      { question: 'How clean does the flat have to be at the handover?', answer: 'Your tenancy agreement and your property manager’s instructions set the standard. Ask early for a handover information sheet so that you know the expected scope.' },
      { question: 'Do I have to pay for normal wear and tear?', answer: 'Under Article 267 of the Swiss Code of Obligations, you return the flat in the condition that results from use in accordance with the contract. What that covers in your case is best clarified with the property manager or the conciliation authority.' },
      { question: 'When should I schedule the end-of-tenancy cleaning?', answer: 'Ideally after the furniture has left and before the handover appointment. Request your preferred date early, because many households move at the same time around the customary moving dates.' },
      { question: 'What does the Kraken PFM handover guarantee cover?', answer: 'The handover guarantee applies only to end-of-tenancy cleaning at a fixed price and only to the cleaning work agreed in the order confirmation. Cleaning charged by the hour comes without a handover guarantee. The details are set out in the terms and conditions.' },
    ],
    closing: { title: 'Plan your end-of-tenancy cleaning', body: 'Enter the number of rooms, the condition and your preferred date in the calculator. You see the price for your job before you enquire. An enquiry does not yet confirm an appointment.', ctaLabel: 'Calculate end-of-tenancy cleaning' },
    relatedTitle: 'Related services',
    related: related(['End-of-tenancy cleaning Schaffhausen', 'End-of-tenancy cleaning Winterthur', 'End-of-tenancy cleaning Zurich', 'Small moves']),
    ui: { home: 'Home', breadcrumb: 'Breadcrumb navigation', guides: 'Guides', terms: 'View terms and conditions' },
  }],
  es: [{
    id: 'wohnungsabgabe-checkliste', slug: HANDOVER,
    seo: {
      title: 'Entrega del piso en Suiza: lista de limpieza | Kraken PFM',
      description: 'Lista de limpieza para la entrega de un piso de alquiler en Suiza: cocina, baño, ventanas, persianas y trastero, y cómo prepararse para la inspección.',
    },
    eyebrow: 'Guía para inquilinos',
    h1: 'Entrega del piso en Suiza: la lista de limpieza',
    lead: 'En la entrega del piso, la administración comprueba que la vivienda se devuelve limpia y completa. Lo que cuenta es su contrato de alquiler y las indicaciones de la administración. Esta lista muestra qué puntos suelen revisarse con detalle y qué conviene aclarar antes de la cita.',
    sections: [
      {
        title: 'Primero, aclare qué exige su administración',
        paragraphs: [
          'Lea el contrato de alquiler y pida a la administración una hoja informativa sobre la entrega. Muchas administraciones indican en ella qué debe limpiarse, descalcificarse o sustituirse. Pregunte también si hay que tapar los agujeros de los tacos y qué llaves debe devolver.',
          'Planifique la limpieza para después de sacar los muebles y antes de la cita de entrega. Las habitaciones vacías se limpian mejor y le queda tiempo para repasar algún punto.',
        ],
      },
      {
        title: 'Qué dice la ley suiza sobre la devolución',
        paragraphs: [
          'Según el artículo 267 del Código de Obligaciones suizo, usted devuelve la vivienda en el estado que resulta de un uso conforme al contrato. El artículo 267a establece que el arrendador comprueba el estado en la devolución y comunica de inmediato los defectos de los que usted deba responder.',
          'Lea con calma el acta de entrega antes de firmarla. Si no está de acuerdo con algún punto, puede hacerlo constar en el acta. Las fotos del estado de la vivienda ayudan ante consultas posteriores.',
        ],
      },
      {
        title: '¿Limpiar usted mismo o contratar una empresa?',
        paragraphs: [
          'Si limpia usted mismo, reserve tiempo suficiente y productos adecuados para el horno, la cal y las persianas. Una empresa de limpieza resulta útil sobre todo cuando el día de la mudanza ya está lleno o la administración espera una limpieza final a fondo.',
          'Kraken PFM realiza limpiezas de fin de alquiler en viviendas de hasta 5,5 habitaciones en Schaffhausen, Winterthur y Zúrich. La garantía de entrega solo se aplica a la limpieza de fin de alquiler a precio cerrado y solo a los trabajos de limpieza acordados en la confirmación del encargo.',
        ],
      },
    ],
    checklistTitle: 'Lista: los puntos que más se revisan',
    checklistIntro: 'La lista no sustituye las indicaciones de su administración. Le ayuda a no olvidar lo habitual.',
    checklist: [
      { title: 'Cocina', items: ['Horno, bandejas y rejillas sin restos quemados', 'Campana extractora limpia, filtro limpio o sustituido', 'Frigorífico y congelador descongelados, juntas limpias', 'Lavavajillas con el filtro limpio', 'Armarios y cajones por dentro y por fuera', 'Grifos y fregadero sin cal'] },
      { title: 'Baño y aseo', items: ['Grifos, mampara y azulejos sin cal', 'Inodoro, también bajo el borde y en la base', 'Desagües libres y limpios', 'Rejilla de ventilación sin polvo', 'Armario de espejo por dentro y por fuera'] },
      { title: 'Habitaciones', items: ['Ventanas por dentro y por fuera, marcos y galces', 'Persianas, estores o contraventanas', 'Suelos y rodapiés', 'Puertas, manillas, interruptores y enchufes', 'Armarios empotrados limpios por dentro'] },
      { title: 'Trasteros y entrega', items: ['Trastero y desván vacíos y barridos', 'Balcón o terraza barridos, desagües libres', 'Buzón y cajón de paquetes vacíos y limpios', 'Todas las llaves preparadas y completas', 'Lecturas de contadores anotadas, si se piden'] },
    ],
    sourcesTitle: 'Fuente oficial',
    sources: [{ label: 'Código de Obligaciones suizo, art. 267 y 267a (Fedlex, en alemán)', url: OR_267 }],
    note: 'Esta guía es una orientación general y no constituye asesoramiento jurídico. En caso de conflicto, puede acudir a la autoridad de conciliación de su municipio o a una asociación de inquilinos.',
    faqTitle: 'Preguntas frecuentes sobre la entrega del piso',
    faqs: [
      { question: '¿Cómo de limpio debe estar el piso en la entrega?', answer: 'Lo que cuenta es su contrato de alquiler y las indicaciones de su administración. Pida pronto una hoja informativa sobre la entrega para conocer el alcance esperado.' },
      { question: '¿Tengo que pagar el desgaste normal?', answer: 'Según el artículo 267 del Código de Obligaciones suizo, usted devuelve la vivienda en el estado que resulta de un uso conforme al contrato. Qué incluye eso en su caso conviene aclararlo con la administración o con la autoridad de conciliación.' },
      { question: '¿Cuándo conviene programar la limpieza de fin de alquiler?', answer: 'Lo mejor es después de sacar los muebles y antes de la cita de entrega. Solicite pronto la fecha que prefiere, porque en torno a las fechas habituales de mudanza muchos hogares se mudan a la vez.' },
      { question: '¿Qué cubre la garantía de entrega de Kraken PFM?', answer: 'La garantía de entrega solo se aplica a la limpieza de fin de alquiler a precio cerrado y solo a los trabajos de limpieza acordados en la confirmación del encargo. La limpieza por horas se realiza sin garantía de entrega. Los detalles figuran en las condiciones generales.' },
    ],
    closing: { title: 'Planifique su limpieza de fin de alquiler', body: 'Indique en la calculadora el número de habitaciones, el estado y la fecha que prefiere. Verá el precio de su encargo antes de solicitarlo. Una solicitud todavía no confirma una cita.', ctaLabel: 'Calcular la limpieza de fin de alquiler' },
    relatedTitle: 'Servicios relacionados',
    related: related(['Limpieza de fin de alquiler en Schaffhausen', 'Limpieza de fin de alquiler en Winterthur', 'Limpieza de fin de alquiler en Zúrich', 'Pequeñas mudanzas']),
    ui: { home: 'Inicio', breadcrumb: 'Ruta de navegación', guides: 'Guías', terms: 'Ver las condiciones generales' },
  }],
  pt: [{
    id: 'wohnungsabgabe-checkliste', slug: HANDOVER,
    seo: {
      title: 'Entrega da casa na Suíça: lista de limpeza | Kraken PFM',
      description: 'Lista de limpeza para a entrega de uma casa arrendada na Suíça: cozinha, casa de banho, janelas, estores e arrecadações, e como preparar a vistoria.',
    },
    eyebrow: 'Guia para inquilinos',
    h1: 'Entrega da casa na Suíça: a lista de limpeza',
    lead: 'Na entrega da casa, a administração verifica se a habitação é devolvida limpa e completa. O que conta é o seu contrato de arrendamento e as indicações da administração. Esta lista mostra os pontos que costumam ser vistos com mais atenção e o que convém esclarecer antes da marcação.',
    sections: [
      {
        title: 'Primeiro, esclareça o que a sua administração exige',
        paragraphs: [
          'Leia o contrato de arrendamento e peça à administração uma folha informativa sobre a entrega. Muitas administrações indicam nela o que deve ser limpo, descalcificado ou substituído. Pergunte também se os furos das buchas devem ser tapados e que chaves tem de devolver.',
          'Planeie a limpeza para depois de retirar os móveis e antes da data de entrega. As divisões vazias limpam-se melhor e fica com tempo para retocar algum ponto.',
        ],
      },
      {
        title: 'O que diz a lei suíça sobre a devolução',
        paragraphs: [
          'Segundo o artigo 267.º do Código das Obrigações suíço, devolve a casa no estado que resulta de uma utilização conforme ao contrato. O artigo 267.º-A estabelece que o senhorio verifica o estado na devolução e comunica de imediato os defeitos pelos quais o inquilino deva responder.',
          'Leia com calma o auto de entrega antes de o assinar. Se não concordar com algum ponto, pode registá-lo no auto. Fotografias do estado da casa ajudam em questões posteriores.',
        ],
      },
      {
        title: 'Limpar por conta própria ou contratar uma empresa?',
        paragraphs: [
          'Se limpar por conta própria, reserve tempo suficiente e produtos adequados para o forno, o calcário e os estores. Uma empresa de limpeza é útil sobretudo quando o dia da mudança já está cheio ou a administração espera uma limpeza final profunda.',
          'A Kraken PFM realiza limpezas de fim de arrendamento em casas com até 5,5 divisões em Schaffhausen, Winterthur e Zurique. A garantia de entrega aplica-se apenas à limpeza de fim de arrendamento a preço fixo e apenas aos trabalhos de limpeza acordados na confirmação do serviço.',
        ],
      },
    ],
    checklistTitle: 'Lista: os pontos mais verificados',
    checklistIntro: 'A lista não substitui as indicações da sua administração. Ajuda a não esquecer o habitual.',
    checklist: [
      { title: 'Cozinha', items: ['Forno, tabuleiros e grelhas sem resíduos queimados', 'Exaustor limpo, filtro limpo ou substituído', 'Frigorífico e congelador descongelados, borrachas limpas', 'Máquina de lavar loiça com o filtro limpo', 'Armários e gavetas por dentro e por fora', 'Torneiras e lava-loiça sem calcário'] },
      { title: 'Casa de banho e WC', items: ['Torneiras, resguardo do duche e azulejos sem calcário', 'Sanita, também sob o rebordo e na base', 'Ralos desobstruídos e limpos', 'Grelha de ventilação sem pó', 'Armário de espelho por dentro e por fora'] },
      { title: 'Divisões', items: ['Janelas por dentro e por fora, caixilhos e rebaixos', 'Estores, persianas ou portadas', 'Pavimentos e rodapés', 'Portas, puxadores, interruptores e tomadas', 'Roupeiros embutidos limpos por dentro'] },
      { title: 'Arrecadações e entrega', items: ['Cave e sótão vazios e varridos', 'Varanda ou terraço varridos, ralos desobstruídos', 'Caixa de correio e caixa de encomendas vazias e limpas', 'Todas as chaves prontas e completas', 'Leituras dos contadores anotadas, se forem pedidas'] },
    ],
    sourcesTitle: 'Fonte oficial',
    sources: [{ label: 'Código das Obrigações suíço, art. 267.º e 267.º-A (Fedlex, em alemão)', url: OR_267 }],
    note: 'Este guia é uma orientação geral e não constitui aconselhamento jurídico. Em caso de litígio, pode recorrer à autoridade de conciliação da sua localidade ou a uma associação de inquilinos.',
    faqTitle: 'Perguntas frequentes sobre a entrega da casa',
    faqs: [
      { question: 'Quão limpa tem de estar a casa na entrega?', answer: 'O que conta é o seu contrato de arrendamento e as indicações da sua administração. Peça cedo uma folha informativa sobre a entrega para conhecer o âmbito esperado.' },
      { question: 'Tenho de pagar o desgaste normal?', answer: 'Segundo o artigo 267.º do Código das Obrigações suíço, devolve a casa no estado que resulta de uma utilização conforme ao contrato. O que isso abrange no seu caso deve ser esclarecido com a administração ou com a autoridade de conciliação.' },
      { question: 'Quando devo marcar a limpeza de fim de arrendamento?', answer: 'O ideal é depois de retirar os móveis e antes da data de entrega. Peça cedo a data que prefere, porque nas datas habituais de mudança muitas famílias mudam-se ao mesmo tempo.' },
      { question: 'O que cobre a garantia de entrega da Kraken PFM?', answer: 'A garantia de entrega aplica-se apenas à limpeza de fim de arrendamento a preço fixo e apenas aos trabalhos de limpeza acordados na confirmação do serviço. A limpeza à hora é feita sem garantia de entrega. Os pormenores constam das condições gerais.' },
    ],
    closing: { title: 'Planeie a sua limpeza de fim de arrendamento', body: 'Indique na calculadora o número de divisões, o estado e a data que prefere. Vê o preço do seu serviço antes de fazer o pedido. Um pedido ainda não confirma uma marcação.', ctaLabel: 'Calcular a limpeza de fim de arrendamento' },
    relatedTitle: 'Serviços relacionados',
    related: related(['Limpeza de fim de arrendamento em Schaffhausen', 'Limpeza de fim de arrendamento em Winterthur', 'Limpeza de fim de arrendamento em Zurique', 'Pequenas mudanças']),
    ui: { home: 'Início', breadcrumb: 'Percurso de navegação', guides: 'Guias', terms: 'Ver as condições gerais' },
  }],
  it: [{
    id: 'wohnungsabgabe-checkliste', slug: HANDOVER,
    seo: {
      title: 'Riconsegna dell’alloggio: lista per la pulizia | Kraken PFM',
      description: 'Lista per la pulizia alla riconsegna di un alloggio in affitto in Svizzera: cucina, bagno, finestre, tapparelle e locali accessori, e come prepararsi.',
    },
    eyebrow: 'Guida per inquilini',
    h1: 'Riconsegna dell’alloggio in Svizzera: la lista per la pulizia',
    lead: 'Alla riconsegna dell’alloggio, l’amministrazione verifica che l’abitazione sia restituita pulita e completa. Fanno stato il contratto di locazione e le indicazioni dell’amministrazione. Questa lista mostra i punti controllati più spesso e che cosa chiarire prima dell’appuntamento.',
    sections: [
      {
        title: 'Per prima cosa, chiarisca che cosa chiede l’amministrazione',
        paragraphs: [
          'Legga il contratto di locazione e chieda all’amministrazione un foglio informativo sulla riconsegna. Molte amministrazioni vi indicano che cosa va pulito, decalcificato o sostituito. Chieda anche se i fori dei tasselli vanno chiusi e quali chiavi deve restituire.',
          'Pianifichi la pulizia dopo l’uscita dei mobili e prima dell’appuntamento di riconsegna. I locali vuoti si puliscono più a fondo e le resta il tempo per ritoccare singoli punti.',
        ],
      },
      {
        title: 'Che cosa dice la legge svizzera sulla restituzione',
        paragraphs: [
          'Secondo l’articolo 267 del Codice delle obbligazioni, lei restituisce l’alloggio nello stato risultante da un uso conforme al contratto. L’articolo 267a stabilisce che il locatore verifica lo stato alla restituzione e segnala subito i difetti di cui lei deve rispondere.',
          'Legga con calma il verbale di riconsegna prima di firmarlo. Se non è d’accordo su un punto, può annotarlo nel verbale. Le fotografie dello stato dell’alloggio aiutano in caso di domande successive.',
        ],
      },
      {
        title: 'Pulire da sé o incaricare un’impresa?',
        paragraphs: [
          'Se pulisce da sé, preveda tempo sufficiente e prodotti adatti per forno, calcare e tapparelle. Un’impresa di pulizie è utile soprattutto quando il giorno del trasloco è già pieno o l’amministrazione si aspetta una pulizia finale approfondita.',
          'Kraken PFM esegue pulizie di fine locazione per alloggi fino a 5,5 locali a Sciaffusa, Winterthur e Zurigo. La garanzia di riconsegna vale solo per la pulizia di fine locazione a prezzo forfettario e solo per i lavori di pulizia concordati nella conferma dell’incarico.',
        ],
      },
    ],
    checklistTitle: 'Lista: i punti controllati più spesso',
    checklistIntro: 'La lista non sostituisce le indicazioni della sua amministrazione. La aiuta a non dimenticare i punti abituali.',
    checklist: [
      { title: 'Cucina', items: ['Forno, teglie e griglie senza residui bruciati', 'Cappa pulita, filtro pulito o sostituito', 'Frigorifero e congelatore sbrinati, guarnizioni pulite', 'Lavastoviglie con il filtro pulito', 'Armadi e cassetti dentro e fuori', 'Rubinetti e lavello senza calcare'] },
      { title: 'Bagno e WC', items: ['Rubinetti, parete doccia e piastrelle senza calcare', 'WC, anche sotto il bordo e alla base', 'Scarichi liberi e puliti', 'Griglia di ventilazione spolverata', 'Armadietto a specchio dentro e fuori'] },
      { title: 'Locali abitativi', items: ['Finestre dentro e fuori, telai e battute', 'Tapparelle, lamelle o imposte', 'Pavimenti e battiscopa', 'Porte, maniglie, interruttori e prese', 'Armadi a muro puliti all’interno'] },
      { title: 'Locali accessori e riconsegna', items: ['Cantina e solaio vuoti e scopati', 'Balcone o terrazza scopati, scarichi liberi', 'Cassetta delle lettere e cassetta dei pacchi vuote e pulite', 'Tutte le chiavi pronte e complete', 'Letture dei contatori annotate, se richieste'] },
    ],
    sourcesTitle: 'Fonte ufficiale',
    sources: [{ label: 'Codice delle obbligazioni, art. 267 e 267a (Fedlex, in tedesco)', url: OR_267 }],
    note: 'Questa guida offre un orientamento generale e non è una consulenza giuridica. In caso di controversia può rivolgersi all’autorità di conciliazione del suo comune o a un’associazione degli inquilini.',
    faqTitle: 'Domande frequenti sulla riconsegna dell’alloggio',
    faqs: [
      { question: 'Quanto deve essere pulito l’alloggio alla riconsegna?', answer: 'Fanno stato il contratto di locazione e le indicazioni della sua amministrazione. Chieda per tempo un foglio informativo sulla riconsegna per conoscere la portata attesa.' },
      { question: 'Devo pagare la normale usura?', answer: 'Secondo l’articolo 267 del Codice delle obbligazioni, lei restituisce l’alloggio nello stato risultante da un uso conforme al contratto. Che cosa vi rientri nel suo caso va chiarito con l’amministrazione o con l’autorità di conciliazione.' },
      { question: 'Quando conviene pianificare la pulizia di fine locazione?', answer: 'Idealmente dopo l’uscita dei mobili e prima dell’appuntamento di riconsegna. Richieda presto la data desiderata, perché attorno alle date di trasloco abituali molte economie domestiche traslocano contemporaneamente.' },
      { question: 'Che cosa copre la garanzia di riconsegna di Kraken PFM?', answer: 'La garanzia di riconsegna vale solo per la pulizia di fine locazione a prezzo forfettario e solo per i lavori di pulizia concordati nella conferma dell’incarico. La pulizia a ore avviene senza garanzia di riconsegna. I dettagli figurano nelle condizioni generali.' },
    ],
    closing: { title: 'Pianifichi la pulizia di fine locazione', body: 'Indichi nel calcolatore il numero di locali, lo stato e la data desiderata. Vede il prezzo del suo incarico prima di inviare la richiesta. Una richiesta non conferma ancora un appuntamento.', ctaLabel: 'Calcolare la pulizia di fine locazione' },
    relatedTitle: 'Servizi correlati',
    related: related(['Pulizia di fine locazione a Sciaffusa', 'Pulizia di fine locazione a Winterthur', 'Pulizia di fine locazione a Zurigo', 'Piccoli traslochi']),
    ui: { home: 'Home', breadcrumb: 'Percorso di navigazione', guides: 'Guide', terms: 'Vedere le condizioni generali' },
  }],
  fr: [{
    id: 'wohnungsabgabe-checkliste', slug: HANDOVER,
    seo: {
      title: 'Remise du logement : check-list de nettoyage | Kraken PFM',
      description: 'Check-list de nettoyage pour la remise d’un logement loué en Suisse : cuisine, salle de bain, vitres, stores et locaux annexes, et comment vous préparer.',
    },
    eyebrow: 'Guide pour les locataires',
    h1: 'Remise du logement en Suisse : la check-list de nettoyage',
    lead: 'Lors de la remise du logement, la gérance vérifie qu’il est rendu propre et complet. Votre contrat de bail et les consignes de la gérance font foi. Cette check-list montre les points souvent examinés de près et ce qu’il faut clarifier avant le rendez-vous.',
    sections: [
      {
        title: 'D’abord, clarifiez ce que demande votre gérance',
        paragraphs: [
          'Lisez votre contrat de bail et demandez à la gérance une notice sur la remise du logement. Beaucoup de gérances y indiquent ce qui doit être nettoyé, détartré ou remplacé. Demandez aussi si les trous de chevilles doivent être rebouchés et quelles clés vous devez rendre.',
          'Prévoyez le nettoyage après le départ des meubles et avant le rendez-vous de remise. Des pièces vides se nettoient plus à fond, et il vous reste du temps pour reprendre certains points.',
        ],
      },
      {
        title: 'Ce que dit le droit suisse sur la restitution',
        paragraphs: [
          'Selon l’article 267 du Code des obligations, vous restituez le logement dans l’état qui résulte d’un usage conforme au contrat. L’article 267a prévoit que le bailleur vérifie l’état lors de la restitution et signale immédiatement les défauts dont vous devez répondre.',
          'Lisez tranquillement le procès-verbal de remise avant de le signer. Si vous n’êtes pas d’accord avec un point, vous pouvez le mentionner dans le procès-verbal. Des photos de l’état du logement aident en cas de questions ultérieures.',
        ],
      },
      {
        title: 'Nettoyer soi-même ou mandater une entreprise ?',
        paragraphs: [
          'Si vous nettoyez vous-même, prévoyez assez de temps et des produits adaptés pour le four, le calcaire et les stores. Une entreprise de nettoyage est surtout utile lorsque le jour du déménagement est déjà chargé ou que la gérance attend un nettoyage final approfondi.',
          'Kraken PFM réalise des nettoyages de fin de bail pour des logements jusqu’à 5,5 pièces à Schaffhouse, Winterthour et Zurich. La garantie de remise s’applique uniquement au nettoyage de fin de bail à prix forfaitaire et uniquement aux travaux de nettoyage convenus dans la confirmation de mandat.',
        ],
      },
    ],
    checklistTitle: 'Check-list : les points souvent contrôlés',
    checklistIntro: 'Cette liste ne remplace pas les consignes de votre gérance. Elle vous aide à ne rien oublier d’habituel.',
    checklist: [
      { title: 'Cuisine', items: ['Four, plaques et grilles sans résidus brûlés', 'Hotte nettoyée, filtre nettoyé ou remplacé', 'Réfrigérateur et congélateur dégivrés, joints propres', 'Lave-vaisselle avec le filtre nettoyé', 'Armoires et tiroirs à l’intérieur et à l’extérieur', 'Robinetterie et évier sans calcaire'] },
      { title: 'Salle de bain et WC', items: ['Robinetterie, paroi de douche et carrelage sans calcaire', 'WC, y compris sous le rebord et au pied', 'Écoulements dégagés et propres', 'Grille de ventilation dépoussiérée', 'Armoire à miroir à l’intérieur et à l’extérieur'] },
      { title: 'Pièces à vivre', items: ['Vitres à l’intérieur et à l’extérieur, cadres et feuillures', 'Stores, volets roulants ou volets', 'Sols et plinthes', 'Portes, poignées, interrupteurs et prises', 'Armoires encastrées essuyées à l’intérieur'] },
      { title: 'Locaux annexes et remise', items: ['Cave et galetas vides et balayés', 'Balcon ou terrasse balayés, écoulements dégagés', 'Boîte aux lettres et boîte à paquets vidées et nettoyées', 'Toutes les clés prêtes et complètes', 'Relevés des compteurs notés, s’ils sont demandés'] },
    ],
    sourcesTitle: 'Source officielle',
    sources: [{ label: 'Code des obligations, art. 267 et 267a (Fedlex, en allemand)', url: OR_267 }],
    note: 'Ce guide donne une orientation générale et ne constitue pas un conseil juridique. En cas de litige, adressez-vous à l’autorité de conciliation de votre lieu de domicile ou à une association de locataires.',
    faqTitle: 'Questions fréquentes sur la remise du logement',
    faqs: [
      { question: 'À quel point le logement doit-il être propre lors de la remise ?', answer: 'Votre contrat de bail et les consignes de votre gérance font foi. Demandez tôt une notice sur la remise du logement afin de connaître l’étendue attendue.' },
      { question: 'Dois-je payer l’usure normale ?', answer: 'Selon l’article 267 du Code des obligations, vous restituez le logement dans l’état qui résulte d’un usage conforme au contrat. Ce que cela recouvre dans votre cas se clarifie avec la gérance ou l’autorité de conciliation.' },
      { question: 'Quand prévoir le nettoyage de fin de bail ?', answer: 'Idéalement après le départ des meubles et avant le rendez-vous de remise. Demandez tôt la date souhaitée, car de nombreux ménages déménagent en même temps autour des termes de déménagement usuels.' },
      { question: 'Que couvre la garantie de remise de Kraken PFM ?', answer: 'La garantie de remise s’applique uniquement au nettoyage de fin de bail à prix forfaitaire et uniquement aux travaux de nettoyage convenus dans la confirmation de mandat. Le nettoyage à l’heure est réalisé sans garantie de remise. Les détails figurent dans les conditions générales.' },
    ],
    closing: { title: 'Planifiez votre nettoyage de fin de bail', body: 'Indiquez dans le calculateur le nombre de pièces, l’état et la date souhaitée. Vous voyez le prix de votre prestation avant de faire votre demande. Une demande ne confirme pas encore un rendez-vous.', ctaLabel: 'Calculer le nettoyage de fin de bail' },
    relatedTitle: 'Prestations associées',
    related: related(['Nettoyage de fin de bail à Schaffhouse', 'Nettoyage de fin de bail à Winterthour', 'Nettoyage de fin de bail à Zurich', 'Petits déménagements']),
    ui: { home: 'Accueil', breadcrumb: 'Fil d’Ariane', guides: 'Guides', terms: 'Voir les conditions générales' },
  }],
};

export function getGuideByPath(pathname: string, language: string): GuidePage | null {
  const path = pathname.split(/[?#]/)[0].replace(/\/$/, '') || '/';
  return GUIDES[normalizeHomeLanguage(language)].find(page => page.slug === path) || null;
}
export function getGuide(guideId: string, language: string): GuidePage | null {
  return GUIDES[normalizeHomeLanguage(language)].find(page => page.id === guideId) || null;
}
export function getGuides(language: string): GuidePage[] { return GUIDES[normalizeHomeLanguage(language)]; }
