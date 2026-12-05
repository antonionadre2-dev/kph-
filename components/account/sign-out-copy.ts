const copy={
 de:{title:'Möchten Sie sich abmelden?',body:'Ihre Wohnungen, Aufträge und Nachrichten bleiben gespeichert.',dirty:'Nicht gesendete Angaben gehen verloren.',cancel:'Abbrechen',confirm:'Abmelden',busy:'Abmeldung läuft…',done:'Sie haben sich abgemeldet.',dismiss:'Hinweis schliessen'},
 en:{title:'Would you like to sign out?',body:'Your homes, bookings and messages will remain saved.',dirty:'Unsent information will be lost.',cancel:'Cancel',confirm:'Sign out',busy:'Signing out…',done:'You have signed out.',dismiss:'Dismiss notice'},
 es:{title:'¿Cerrar sesión?',body:'Sus viviendas, encargos y mensajes seguirán guardados.',dirty:'Se perderán los datos que no haya enviado.',cancel:'Cancelar',confirm:'Cerrar sesión',busy:'Cerrando sesión…',done:'Ha cerrado sesión.',dismiss:'Cerrar aviso'},
 pt:{title:'Pretende terminar a sessão?',body:'As suas casas, pedidos e mensagens continuarão guardados.',dirty:'Os dados não enviados serão perdidos.',cancel:'Cancelar',confirm:'Terminar sessão',busy:'A terminar a sessão…',done:'Terminou a sessão.',dismiss:'Fechar aviso'},
 it:{title:'Desidera disconnettersi?',body:'Le sue abitazioni, gli incarichi e i messaggi rimarranno salvati.',dirty:'I dati non inviati andranno persi.',cancel:'Annulla',confirm:'Disconnettersi',busy:'Disconnessione…',done:'Si è disconnesso.',dismiss:'Chiudi avviso'},
 fr:{title:'Souhaitez-vous vous déconnecter ?',body:'Vos logements, commandes et messages restent enregistrés.',dirty:'Les données non envoyées seront perdues.',cancel:'Annuler',confirm:'Se déconnecter',busy:'Déconnexion…',done:'Vous vous êtes déconnecté.',dismiss:'Fermer l’avis'},
} as const;
export function signOutCopy(language:string){return copy[language as keyof typeof copy]||copy.de;}
