// The cart read back against the shortfall. LCSC sells in minimums and multiples, so a line may be rounded up to exactly that.
export function expected(buy, min = 1, multiple = 1) { const m = multiple || 1; return Math.ceil(Math.max(buy, min || 1) / m) * m; }
export function compare(want, cart) {
  const lines = want.map(w => {
    const got = cart.filter(c => c.code === w.lcsc);
    if (!got.length) return {code: w.lcsc, buy: w.buy, qty: null, verdict: 'MISSING from the cart'};
    const qty = got.reduce((s, c) => s + c.qty, 0); const e = expected(w.buy, got[0].min, got[0].multiple);
    let verdict = qty === w.buy ? 'exact' : qty === e ? `rounded up (minimum ${got[0].min}, multiple ${got[0].multiple})` : `WRONG: expected ${e}`;
    if (got.some(c => c.backordered)) verdict += ', backordered';
    return {code: w.lcsc, buy: w.buy, qty, usd: got[0].usd, verdict};
  });
  for (const c of cart) if (!want.some(w => w.lcsc === c.code)) lines.push({code: c.code, buy: 0, qty: c.qty, verdict: 'EXTRA: not in the shortfall'});
  return {ok: lines.every(l => /^(exact|rounded)/.test(l.verdict)), lines};
}
