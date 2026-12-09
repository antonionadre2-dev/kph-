import { bookingLanguage } from './uiCopy.ts';

type CopyRow = readonly [string, string, string, string, string, string];
const index = { de: 0, en: 1, es: 2, fr: 3, it: 4, pt: 5 } as const;

const copy = {
  describe: ['Beschreiben Sie Ihre Wohnung', 'Describe your home', 'Describa su vivienda', 'Décrivez votre logement', 'Descriva la sua abitazione', 'Descreva a sua habitação'],
  reference: ['Einstiegspreis', 'Starting price', 'Precio de partida', 'Prix de départ', 'Prezzo di partenza', 'Preço de partida'],
  detailsForPrice: ['Geben Sie Postleitzahl, Zimmerzahl und Fläche ein, um Ihren Preis zu berechnen.', 'Enter the postcode, room count and area to calculate your price.', 'Indique el código postal, las habitaciones y la superficie para calcular el precio.', 'Indiquez le code postal, le nombre de pièces et la surface pour calculer votre prix.', 'Indichi il codice postale, il numero di locali e la superficie per calcolare il prezzo.', 'Indique o código postal, o número de divisões e a área para calcular o seu preço.'],
  bathrooms: ['Bäder und WCs', 'Bathrooms and toilets', 'Baños y aseos', 'Salles de bains et WC', 'Bagni e servizi', 'Casas de banho e WC'],
  blinds: ['Aussenstoren zur Reinigung', 'Blinds and shutters to clean', 'Persianas que hay que limpiar', 'Stores et volets à nettoyer', 'Oscuranti da pulire', 'Estores a limpar'],
  spaces: ['Weitere Bereiche zur Reinigung', 'Other areas to clean', 'Otras zonas que hay que limpiar', 'Autres espaces à nettoyer', 'Altre aree da pulire', 'Outras áreas a limpar'],
  conditions: ['Besondere Bedingungen', 'Special conditions', 'Condiciones especiales', 'Conditions particulières', 'Condizioni particolari', 'Condições especiais'],
  included: ['Im Festpreis enthalten', 'Included in the fixed price', 'Incluido en el precio fijo', 'Inclus dans le forfait', 'Incluso nel prezzo fisso', 'Incluído no preço fixo'],
  afterFirstBathroom: ['Das erste Bad ist enthalten. Jedes weitere Bad mit Dusche oder Badewanne: {price}.', 'The first bathroom is included. Each additional bathroom with a shower or bath: {price}.', 'El primer baño está incluido. Cada baño adicional con ducha o bañera: {price}.', 'La première salle de bains est incluse. Chaque salle de bains supplémentaire avec douche ou baignoire : {price}.', 'Il primo bagno è incluso. Ogni bagno aggiuntivo con doccia o vasca: {price}.', 'A primeira casa de banho está incluída. Cada casa de banho adicional com duche ou banheira: {price}.'],
  guestWcs: ['{price} pro separates WC mit Lavabo', '{price} per separate toilet with a washbasin', '{price} por aseo independiente con lavabo', '{price} par WC séparé avec lavabo', '{price} per WC separato con lavabo', '{price} por WC separado com lavatório'],
  slatBlinds: ['{price} je Lamellenstore', '{price} per slatted blind', '{price} por persiana de láminas', '{price} par store à lamelles', '{price} per veneziana esterna', '{price} por estore de lâminas'],
  rollerShutters: ['{price} je Rollladen', '{price} per roller shutter', '{price} por persiana enrollable', '{price} par volet roulant', '{price} per tapparella', '{price} por estore de enrolar'],
  smallBalconies: ['{price} pro kleinen Balkon', '{price} per small balcony', '{price} por balcón pequeño', '{price} par petit balcon', '{price} per balcone piccolo', '{price} por varanda pequena'],
  largeBalconies: ['{price} pro Terrasse oder grossen Balkon', '{price} per terrace or large balcony', '{price} por terraza o balcón grande', '{price} par terrasse ou grand balcon', '{price} per terrazza o balcone grande', '{price} por terraço ou varanda grande'],
  storageRooms: ['{price} pro Kellerabteil oder Estrich', '{price} per cellar compartment or attic', '{price} por trastero en sótano o desván', '{price} par cave individuelle ou grenier', '{price} per cantina o soffitta', '{price} por arrecadação na cave ou sótão'],
  garages: ['{price} je Garagenbox', '{price} per individual garage', '{price} por plaza de garaje cerrada', '{price} par box de garage', '{price} per box auto', '{price} por garagem fechada'],
  carpetRooms: ['{price} je Zimmer für Teppichshampoonierung', '{price} per room for carpet shampooing', '{price} por habitación para lavar la moqueta', '{price} par pièce pour shampouinage de moquette', '{price} per locale per il lavaggio della moquette', '{price} por divisão para lavar a alcatifa'],
  lineAmount: ['Für Ihre Auswahl: {price}', 'For your selection: {price}', 'Para su selección: {price}', 'Pour votre sélection : {price}', 'Per la sua selezione: {price}', 'Para a sua seleção: {price}'],
  blindHelp: ['Welche Storen habe ich?', 'Which type of blind do I have?', '¿Qué tipo de persiana tengo?', 'Quel type de store ai-je ?', 'Che tipo di oscurante ho?', 'Que tipo de estore tenho?'],
  slatExplanation: ['Einzelne Lamellen lassen sich neigen.', 'Individual slats tilt to let in light.', 'Las láminas se inclinan para dejar pasar la luz.', 'Les lamelles s’inclinent pour laisser passer la lumière.', 'Le lamelle si inclinano per far passare la luce.', 'As lâminas inclinam-se para deixar passar a luz.'],
  rollerExplanation: ['Der geschlossene Rollladen rollt sich oben auf.', 'The shutter rolls up above the window.', 'La persiana se enrolla en la parte superior.', 'Le volet s’enroule au-dessus de la fenêtre.', 'La tapparella si avvolge sopra la finestra.', 'O estore enrola-se na parte superior.'],
  blindUncertain: ['Sind Sie bei der Anzahl unsicher? Beschreiben Sie die Storen in den Anmerkungen, damit wir den Umfang vor der Bestätigung klären können.', 'Unsure of the count? Describe the blinds in your notes so we can confirm the scope before accepting the job.', '¿Duda sobre la cantidad? Describa las persianas en las observaciones para que podamos aclarar el alcance antes de confirmar.', 'Un doute sur la quantité ? Décrivez les stores dans vos remarques afin que nous puissions préciser la prestation avant de la confirmer.', 'Non è sicuro del numero? Descriva gli oscuranti nelle note, così potremo chiarire la prestazione prima di confermarla.', 'Tem dúvidas sobre a quantidade? Descreva os estores nas observações para podermos confirmar o âmbito antes de aceitar o serviço.'],
  personalQuote: ['Persönliche Offerte anfragen', 'Request a personal quote', 'Solicitar un presupuesto personalizado', 'Demander un devis personnalisé', 'Richiedere un preventivo personalizzato', 'Pedir um orçamento personalizado'],
  appointmentRequest: ['Termin anfragen', 'Request a date', 'Solicitar una fecha', 'Demander une date', 'Richiedere una data', 'Pedir uma data'],
} satisfies Record<string, CopyRow>;

export function endOfTenancyOfferText(language: string, key: keyof typeof copy, params: Record<string, string> = {}) {
  return copy[key][index[bookingLanguage(language)]].replace(/\{([a-zA-Z]+)\}/g, (placeholder, name: string) => params[name] ?? placeholder);
}
