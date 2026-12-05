export type Locale = 'de' | 'es' | 'en' | 'fr' | 'it' | 'pt';
export type InvoiceStatus = 'open' | 'paid' | 'overdue' | 'void' | 'partially_refunded' | 'refunded';
export type ServiceStatus = 'requested' | 'confirmed' | 'scheduled' | 'in_progress' | 'completed' | 'cancelled';
export type PaymentMethod = 'twint' | 'card' | 'bank_transfer' | 'qr_bill' | 'cash' | 'twint_direct';
export interface Address { name: string; street: string; houseNumber: string; postalCode: string; city: string; country: string; }
/** Public billing facts frozen at issuance; never API keys or policy switches. */
export interface InvoiceBillingSnapshot {
  version: 1;
  biller: Address & { email?: string };
  bank: Address & { iban: string };
}
export interface InvoiceLine { description: Record<Locale, string>; quantity: number; unitCents: number; totalCents: number; }
export interface Payment { id: string; amountCents: number; method: PaymentMethod; paidAt: string; source: 'payrexx_signed' | 'owner_manual'; recordedBy?: string; recordedAt?: string; note?: string; }
export interface Invoice {
  id: string; number: string; bookingId: string; customerId: string; locale: Locale;
  customer: Address; serviceAddress: Address; serviceName: Record<Locale, string>;
  serviceDate: string; issuedAt: string; dueAt: string; currency: 'CHF';
  lines: InvoiceLine[]; totalCents: number; status: InvoiceStatus;
  payment?: Payment; refundedCents: number; previousInvoiceId?: string; replacementInvoiceId?: string;
  voidReason?: string; gatewayId?: number; test: boolean;
  paymentReference?: string; paymentReferenceType?: 'SCOR' | 'QRR';
  paymentReviewCode?: string;
}
export interface Actor { uid: string; role: 'customer' | 'owner' | 'guest'; invoiceIds?: string[]; }
export interface BookingSnapshot {
  id: string; customerId: string; locale: Locale; customer: Address; serviceAddress: Address;
  serviceName: Record<Locale, string>; serviceDate: string; dueAt: string;
  lines: InvoiceLine[]; totalCents: number; status: ServiceStatus; revision: number;
}
export const LOCALES: Locale[] = ['de', 'es', 'en', 'fr', 'it', 'pt'];
export const INVOICE_STATUS: Record<InvoiceStatus, Record<Locale,string>> = {
  open: {de:'Offen',es:'Pendiente',en:'Open',fr:'En attente',it:'Da pagare',pt:'Por pagar'},
  paid: {de:'Bezahlt',es:'Pagada',en:'Paid',fr:'Payée',it:'Pagata',pt:'Paga'},
  overdue: {de:'Überfällig',es:'Vencida',en:'Overdue',fr:'Échue',it:'Scaduta',pt:'Vencida'},
  void: {de:'Storniert',es:'Anulada',en:'Cancelled',fr:'Annulée',it:'Annullata',pt:'Anulada'},
  partially_refunded: {de:'Teilweise erstattet',es:'Reembolsada parcialmente',en:'Partially refunded',fr:'Partiellement remboursée',it:'Parzialmente rimborsata',pt:'Parcialmente reembolsada'},
  refunded: {de:'Erstattet',es:'Reembolsada',en:'Refunded',fr:'Remboursée',it:'Rimborsata',pt:'Reembolsada'}
};
export const SERVICE_STATUS: Record<ServiceStatus, Record<Locale,string>> = {
  requested:{de:'Angefragt',es:'Solicitado',en:'Requested',fr:'Demandé',it:'Richiesto',pt:'Solicitado'},
  confirmed:{de:'Bestätigt',es:'Confirmado',en:'Confirmed',fr:'Confirmé',it:'Confermato',pt:'Confirmado'},
  scheduled:{de:'Geplant',es:'Programado',en:'Scheduled',fr:'Planifié',it:'Programmato',pt:'Agendado'},
  in_progress:{de:'In Arbeit',es:'En curso',en:'In progress',fr:'En cours',it:'In corso',pt:'Em curso'},
  completed:{de:'Abgeschlossen',es:'Completado',en:'Completed',fr:'Terminé',it:'Completato',pt:'Concluído'},
  cancelled:{de:'Storniert',es:'Cancelado',en:'Cancelled',fr:'Annulé',it:'Annullato',pt:'Cancelado'}
};
export const PAYMENT_METHOD: Record<PaymentMethod, Record<Locale,string>> = {
 twint:{de:'TWINT',es:'TWINT',en:'TWINT',fr:'TWINT',it:'TWINT',pt:'TWINT'},
 card:{de:'Karte',es:'Tarjeta',en:'Card',fr:'Carte',it:'Carta',pt:'Cartão'},
 cash:{de:'Barzahlung',es:'Efectivo',en:'Cash',fr:'Espèces',it:'Contanti',pt:'Dinheiro'},
 twint_direct:{de:'TWINT direkt',es:'TWINT directo',en:'Direct TWINT',fr:'TWINT direct',it:'TWINT diretto',pt:'TWINT direto'},
 bank_transfer:{de:'Banküberweisung',es:'Transferencia bancaria',en:'Bank transfer',fr:'Virement bancaire',it:'Bonifico bancario',pt:'Transferência bancária'},
 qr_bill:{de:'QR-Rechnung',es:'Factura QR',en:'QR-bill',fr:'QR-facture',it:'QR-fattura',pt:'Fatura QR'}
};
export const VAT_NOTICE: Record<Locale,string> = {
 de:'Es wird keine Mehrwertsteuer verrechnet.',es:'No se cobra IVA.',en:'No VAT is charged.',fr:'Aucune TVA n’est facturée.',it:'Non viene addebitata l’IVA.',pt:'Não é cobrado IVA.'
};
