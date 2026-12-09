type InvoiceInstructionBinding = {
  invoiceId: string;
  agreementHash: string;
  documentVersion: number;
  mode: 'test' | 'live';
  totalCents: number;
};

/** The issue event is private and belongs to one frozen invoice agreement. */
export function matchesInvoicePaymentInstructions(value: unknown, binding: InvoiceInstructionBinding): boolean {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const proof = value as Partial<InvoiceInstructionBinding> & { kind?: unknown; issuedAt?: unknown };
  return proof.invoiceId === binding.invoiceId && proof.agreementHash === binding.agreementHash
    && proof.documentVersion === binding.documentVersion && proof.mode === binding.mode && proof.totalCents === binding.totalCents
    && (proof.kind === 'qr' || proof.kind === 'bank') && typeof proof.issuedAt === 'string'
    && /^\d{4}-\d{2}-\d{2}T/.test(proof.issuedAt) && Number.isFinite(Date.parse(proof.issuedAt));
}
