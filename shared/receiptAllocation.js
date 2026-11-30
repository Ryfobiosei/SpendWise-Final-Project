// Allocate a document/payment total in whole cents. Item weights need not
// include tax/discount: the final allocations always match the confirmed total.
export function allocateReceiptTotal(items, total) {
  const text = String(total ?? '')
  if (!/^\d+(?:\.\d{1,2})?$/.test(text) || Number(text) <= 0 || Number(text) >= 10_000_000_000)
    throw new Error('Enter a positive document or payment total with up to two decimal places.')
  const cents = Math.round(Number(text) * 100)
  const weights = items.map((item) => Math.round(Number(item.amount) * 100))
  if (!weights.length || weights.some((weight) => !Number.isFinite(weight) || weight <= 0))
    throw new Error('Every included item needs a positive amount.')
  const sum = weights.reduce((a, b) => a + b, 0)
  const portions = weights.map((weight, index) => ({
    index,
    exact: cents * (weight / sum),
    cents: Math.floor(cents * (weight / sum)),
  }))
  let remainder = cents - portions.reduce((value, item) => value + item.cents, 0)
  const ranked = [...portions].sort(
    (a, b) => b.exact - b.cents - (a.exact - a.cents) || a.index - b.index,
  )
  for (let i = 0; remainder > 0; i++, remainder--) ranked[i % ranked.length].cents += 1
  return portions
    .map((portion, index) => ({ ...items[index], amount: (portion.cents / 100).toFixed(2) }))
    .filter((item) => Number(item.amount) > 0)
}
