import InvoicePanel, { visibleInvoiceRows, invoiceIsPayable as payable, type InvoicePanelProps } from './InvoicePanel';
import type { Actor, Invoice } from '../../integrations/invoices-test/shared/invoice';
export { invoiceMoney, restoreInvoiceFocus } from './InvoicePanel';
export type { InvoiceManualPaymentInput, InvoicePaymentPresentation, InvoicePanelActions } from './InvoicePanel';
export type InvoiceTestPanelProps = Omit<InvoicePanelProps, 'environment'>;
/** The isolated review harness remains closed to real invoices and payable QR. */
export const visibleTestInvoices = (actor: Actor | null, invoices: Invoice[]) => visibleInvoiceRows(actor, invoices, 'test');
export const invoiceIsPayable = (invoice: Invoice) => payable(invoice, 'test');
export default function InvoiceTestPanel(props: InvoiceTestPanelProps) { return <InvoicePanel {...props} environment="test"/>; }
