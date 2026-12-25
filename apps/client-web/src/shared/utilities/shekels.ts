/**
 * A price in whole shekels, VAT included (R-8), the one way both apps write it: "250 ₪", "1,500 ₪". The number and
 * the sign never break apart. The customer app and the console's preview use the same function body.
 */
export function shekels(value: number): string {
  return `${value.toLocaleString("he-IL", { maximumFractionDigits: 0 })}\u00a0₪`;
}
