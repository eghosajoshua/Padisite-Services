/** All amounts are integers in minor units (2 decimals assumed for every supported currency). */
export function formatMoney(minor, currency = 'USD') {
  try { return new Intl.NumberFormat('en-US', { style: 'currency', currency }).format(minor / 100); }
  catch { return `${(minor / 100).toFixed(2)} ${currency}`; }
}
