// Is this address a signed-in page of `host`? Only the host, the path and the #/route count: after a sign-in JLC adds its tracking to the
// address (?up_spm=Jlcpcb.Loginpage.1003), and reading "login" there called a signed-in account signed out.
const parse = url => { try { return new URL(url); } catch { return null; } };
const signInPage = u => /passport|login|signin/i.test(u.host + u.pathname + u.hash.split('?')[0]);
export function signedInUrl(url, host, path = '/') {
  const u = parse(url);
  return !!u && u.protocol === 'https:' && u.host === host && u.pathname.startsWith(path) && !signInPage(u);
}
// Where the cart and then the order history ended up: 'in' only when both stayed on their own signed-in pages, 'out' when either went to a
// sign-in page, else 'unknown' (a page that didn't load, an address not seen before).
export function jlcState(cart, orders) {
  if (signedInUrl(cart, 'cart.jlcpcb.com') && signedInUrl(orders, 'jlcpcb.com', '/user-center/')) return 'in';
  return [cart, orders].map(parse).some(u => u && signInPage(u)) ? 'out' : 'unknown';
}
