import type { Locale } from '../../src/dashboard/types';
const languages: Locale[] = ['de','en','es','pt','it','fr'];
const copy = {
  invoices: ['Rechnungen','Invoices','Facturas','Faturas','Fatture','Factures'],
  issueTitle: ['Rechnung erstellen','Create an invoice','Crear una factura','Criar uma fatura','Creare una fattura','Créer une facture'],
  issueIntro: ['Wählen Sie einen bestätigten Auftrag. Datum, Umfang und Betrag übernimmt der Server.','Choose a confirmed service. The server supplies its date, scope and amount.','Seleccione un encargo confirmado. El servidor toma su fecha, alcance e importe.','Escolha um serviço confirmado. O servidor fornece a data, o âmbito e o montante.','Scelga un servizio confermato. Il server fornisce data, prestazioni e importo.','Choisissez une prestation confirmée. Le serveur fournit sa date, son contenu et son montant.'],
  booking: ['Bestätigter Auftrag','Confirmed service','Encargo confirmado','Serviço confirmado','Servizio confermato','Prestation confirmée'],
  choose: ['Auftrag auswählen','Choose a service','Seleccione un encargo','Escolha um serviço','Scelga un servizio','Choisissez une prestation'],
  issue: ['Rechnung erstellen','Create invoice','Crear factura','Criar fatura','Creare fattura','Créer la facture'],
  working: ['Einen Moment …','One moment …','Un momento…','Um momento…','Un momento…','Un instant…'],
  issueError: ['Die Erstellung wurde nicht bestätigt. Aktualisieren Sie die Liste, bevor Sie es erneut versuchen.','Invoice creation was not confirmed. Refresh the list before trying again.','No se ha confirmado la creación de la factura. Actualice la lista antes de repetirla.','A criação da fatura não foi confirmada. Atualize a lista antes de tentar novamente.','La creazione della fattura non è stata confermata. Aggiorni l’elenco prima di riprovare.','La création de la facture n’a pas été confirmée. Actualisez la liste avant de réessayer.'],
} as const;
export function invoiceAccountText(locale: Locale,key:keyof typeof copy){return copy[key][Math.max(0,languages.indexOf(locale))];}
