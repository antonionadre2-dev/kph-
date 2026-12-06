// Intersection of SIX QR-bill v2.4 section 4.1.1 and the current PDF's
// Helvetica/WinAnsi glyphs. Other SIX-valid characters need an embedded font
// before they can be accepted without changing the bank's instruction.
const exactBankCharacters = /^[\u0020-\u007e\u00a0-\u00ff\u0152-\u0153\u0160-\u0161\u0178\u017d-\u017e\u20ac]*$/;
/** Exact QR/PDF representation: reject rather than transliterate or normalize. */
export function isExactBankText(value:unknown):value is string {
  return typeof value==='string' && value.normalize('NFC')===value && exactBankCharacters.test(value);
}
/** Preserve a bank's routing instruction exactly in both QR and current PDF. */
export function isExactBankMessage(value:unknown):value is string {
  return typeof value==='string' && value.length<=140 && value.trim().length>0
    && isExactBankText(value);
}
