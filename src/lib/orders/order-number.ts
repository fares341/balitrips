/**
 * Short order reference from the order sequence (owner, Dec 2026): 18 → BT-1018.
 * Pure. Earlier orders keep their BT-YYYY-NNNN form.
 */
export function formatOrderNumber(sequence: number): string {
  if (!Number.isInteger(sequence) || sequence < 1) {
    throw new Error(`Order sequence must be a positive integer, got ${sequence}`)
  }
  return `BT-${1000 + sequence}`
}
