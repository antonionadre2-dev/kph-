const copy={
 de:{contact:'Sie können uns telefonisch oder per WhatsApp erreichen.',call:'Anrufen',retrying:'Wir versuchen es erneut …',automatic:'Wir versuchen es nach 5, 15 und 30 Sekunden automatisch erneut.',limited:'Bitte versuchen Sie es in einer Minute erneut.'},
 es:{contact:'Puede contactar con nosotros por teléfono o WhatsApp.',call:'Llamar',retrying:'Volviendo a intentar…',automatic:'Volveremos a intentarlo automáticamente a los 5, 15 y 30 segundos.',limited:'Vuelva a intentarlo dentro de un minuto.'},
 en:{contact:'You can reach us by phone or WhatsApp.',call:'Call us',retrying:'Trying again…',automatic:'We will retry automatically after 5, 15 and 30 seconds.',limited:'Please try again in one minute.'},
 pt:{contact:'Pode contactar-nos por telefone ou WhatsApp.',call:'Telefonar',retrying:'A tentar novamente…',automatic:'Vamos tentar novamente após 5, 15 e 30 segundos.',limited:'Tente novamente dentro de um minuto.'},
 it:{contact:'Può contattarci per telefono o WhatsApp.',call:'Chiamare',retrying:'Nuovo tentativo…',automatic:'Riproveremo automaticamente dopo 5, 15 e 30 secondi.',limited:'Riprovi tra un minuto.'},
 fr:{contact:'Vous pouvez nous joindre par téléphone ou WhatsApp.',call:'Appeler',retrying:'Nouvelle tentative…',automatic:'Nous réessaierons automatiquement après 5, 15 et 30 secondes.',limited:'Veuillez réessayer dans une minute.'},
} as const;
export function dashboardRecoveryCopy(locale:string){return copy[locale as keyof typeof copy]||copy.de;}
export const dashboardRecoveryDelays=[5000,15000,30000] as const;
