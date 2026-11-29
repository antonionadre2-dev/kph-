const copy={
 de:{save:'Angaben für das nächste Mal speichern',register:'Konto erstellen',note:'Nach der Bestätigung Ihrer E-Mail-Adresse finden Sie Ihren Auftrag und die vorhandenen Wohnungsangaben in Ihrem Konto.',use:'Gespeicherte Wohnung verwenden'},
 en:{save:'Save your details for next time',register:'Create an account',note:'After verifying your email address, your account will show your booking and its available property details.',use:'Use a saved property'},
 es:{save:'Guarde sus datos para la próxima vez',register:'Crear cuenta',note:'Tras verificar su correo, su cuenta mostrará el encargo y los datos disponibles de la vivienda.',use:'Usar una vivienda guardada'},
 pt:{save:'Guarde os seus dados para a próxima vez',register:'Criar conta',note:'Após verificar o seu e-mail, a conta mostrará o pedido e os dados disponíveis do imóvel.',use:'Usar um imóvel guardado'},
 it:{save:'Salvi i dati per la prossima volta',register:'Crea un account',note:'Dopo aver verificato la sua e-mail, troverà la richiesta e i dati disponibili dell’abitazione nel suo account.',use:'Usa un’abitazione salvata'},
 fr:{save:'Enregistrez vos coordonnées pour la prochaine fois',register:'Créer un compte',note:'Après vérification de votre adresse e-mail, votre compte affichera la demande et les informations disponibles sur le logement.',use:'Utiliser un logement enregistré'}
};
export function accountEntryCopy(language:string){return copy[language.slice(0,2) as keyof typeof copy]||copy.de;}
