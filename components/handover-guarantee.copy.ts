import type { RouteLanguage } from '../src/routing/site-paths';

/** Summary of the published guarantee in AGB §9.1–9.9. */
export const HANDOVER_GUARANTEE_COPY = {
  de: {
    title: 'Abnahmegarantie im Fixpreis für die Umzugsreinigung',
    remedy: 'Beanstandet Ihre Verwaltung oder Vermieterschaft bei der offiziellen Wohnungsabgabe vereinbarte Reinigungsarbeiten, reinigen wir die betroffenen Bereiche kostenlos nach.',
    link: 'So funktioniert die Abnahmegarantie',
    conditions: 'Die Abgabe erfolgt innert {handover} Stunden nach der Reinigung. Die Wohnung bleibt bis dahin unbewohnt und ungenutzt. Melden Sie Beanstandungen innert {report} Stunden nach der Abgabe schriftlich mit Protokoll oder Fotos und gewähren Sie uns Zutritt zur Nachreinigung. Unsere Teilnahme an der Abgabe wird separat vereinbart.',
    hourly: 'Stundenreinigung erfolgt ohne Abnahmegarantie.',
    exclusions: 'Ausgeschlossen sind unter anderem Schäden, normale Abnutzung und nicht beauftragte Arbeiten. Es gelten die Garantiebedingungen gemäss AGB Ziff. 9.',
    short: 'Abnahmegarantie für die vereinbarte Reinigung inklusive',
  },
  en: {
    title: 'Handover guarantee included in the fixed price',
    remedy: 'If your property management or landlord raises a complaint about the agreed cleaning at the official handover, we reclean the affected areas free of charge.',
    link: 'How the handover guarantee works',
    conditions: 'Handover must take place within {handover} hours of cleaning. The property must stay unoccupied and unused until then. Report complaints in writing within {report} hours of handover, with the handover report or photos, and give us access to reclean. Our attendance at the handover is agreed separately.',
    hourly: 'Hourly cleaning has no handover guarantee.',
    exclusions: 'Exclusions include damage, normal wear and work that was not commissioned. The guarantee conditions in section 9 of our terms apply.',
    short: 'Handover guarantee included for the agreed cleaning',
  },
  es: {
    title: 'Garantía de entrega incluida en la limpieza a precio cerrado',
    remedy: 'Si la administración o el arrendador señala un problema con la limpieza acordada en la entrega oficial, volvemos a limpiar las zonas afectadas sin coste.',
    link: 'Cómo funciona la garantía de entrega',
    conditions: 'La entrega debe hacerse en las {handover} horas siguientes a la limpieza. Hasta entonces, la vivienda debe permanecer desocupada y sin uso. Comunique la incidencia por escrito en las {report} horas siguientes a la entrega, con el acta o fotos, y facilítenos el acceso para repetir la limpieza. Nuestra presencia en la entrega se acuerda por separado.',
    hourly: 'La limpieza por horas se realiza sin garantía de entrega.',
    exclusions: 'Entre las exclusiones están los daños, el desgaste normal y los trabajos no contratados. Se aplican las condiciones de garantía del apartado 9.',
    short: 'Garantía de entrega incluida para la limpieza acordada',
  },
  pt: {
    title: 'Garantia de entrega incluída na limpeza a preço fixo',
    remedy: 'Se a administração do imóvel ou o senhorio apresentar uma reclamação sobre a limpeza acordada na entrega oficial, voltamos a limpar as áreas afetadas sem custos.',
    link: 'Como funciona a garantia de entrega',
    conditions: 'A entrega deve ocorrer nas {handover} horas seguintes à limpeza. Até então, a habitação deve permanecer desocupada e sem uso. Comunique a reclamação por escrito nas {report} horas seguintes à entrega, com o auto de entrega ou fotografias, e permita-nos o acesso para repetir a limpeza. A nossa presença na entrega é acordada separadamente.',
    hourly: 'A limpeza à hora é prestada sem garantia de entrega.',
    exclusions: 'Entre as exclusões estão danos, desgaste normal e trabalhos não contratados. Aplicam-se as condições da garantia da cláusula 9.',
    short: 'Garantia de entrega incluída para a limpeza acordada',
  },
  it: {
    title: 'Garanzia di riconsegna inclusa nella pulizia a prezzo fisso',
    remedy: 'Se l’amministrazione o il locatore contesta la pulizia concordata alla riconsegna ufficiale, puliamo di nuovo le zone interessate gratuitamente.',
    link: 'Come funziona la garanzia di riconsegna',
    conditions: 'La riconsegna deve avvenire entro {handover} ore dalla pulizia. Fino ad allora l’alloggio deve restare disabitato e inutilizzato. Segnali il problema per iscritto entro {report} ore dalla riconsegna, con il verbale o delle foto, e ci consenta di accedere per ripetere la pulizia. La nostra presenza alla riconsegna va concordata a parte.',
    hourly: 'La pulizia a ore viene eseguita senza garanzia di riconsegna.',
    exclusions: 'Fra le esclusioni rientrano danni, normale usura e lavori non commissionati. Si applicano le condizioni di garanzia del punto 9.',
    short: 'Garanzia di riconsegna inclusa per la pulizia concordata',
  },
  fr: {
    title: 'Garantie de remise incluse dans le nettoyage au forfait',
    remedy: 'Si la régie ou le bailleur conteste le nettoyage convenu lors de la remise officielle, nous nettoyons à nouveau les zones concernées gratuitement.',
    link: 'Comment fonctionne la garantie de remise',
    conditions: 'La remise doit avoir lieu dans les {handover} heures suivant le nettoyage. Le logement doit rester inoccupé et inutilisé jusque-là. Signalez tout problème par écrit dans les {report} heures suivant la remise, avec l’état des lieux ou des photos, et donnez-nous accès pour reprendre le nettoyage. Notre présence à la remise se convient séparément.',
    hourly: 'Le nettoyage à l’heure est effectué sans garantie de remise.',
    exclusions: 'Les exclusions comprennent notamment les dégâts, l’usure normale et les travaux non commandés. Les conditions de garantie de l’article 9 s’appliquent.',
    short: 'Garantie de remise incluse pour le nettoyage convenu',
  },
} satisfies Record<RouteLanguage, Record<'title' | 'remedy' | 'link' | 'conditions' | 'exclusions' | 'hourly' | 'short', string>>;
