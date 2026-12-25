import assert from 'node:assert'; import {jlcState, signedInUrl} from '../signed.mjs';
const C = 'cart.jlcpcb.com', ok = u => signedInUrl(u, C);
assert(ok('https://cart.jlcpcb.com/shopcart/cart'));
assert(ok('https://cart.jlcpcb.com/shopcart/cart?spm=x&up_spm=Jlcpcb.Loginpage.1003'));      // just signed in
assert(!ok('https://passport.jlcpcb.com/#/login?redirectTo=https://cart.jlcpcb.com/shopcart/cart'));
assert(!ok('https://cart.jlcpcb.com/login')); assert(!ok('http://cart.jlcpcb.com/')); assert(!ok('https://cart.jlcpcb.com.evil.test/')); assert(!ok('')); assert(!ok(undefined));
assert(signedInUrl('https://jlcpcb.com/user-center/orders/?up_spm=Jlcpcb.Loginpage.1003', 'jlcpcb.com', '/user-center/'));
assert(!signedInUrl('https://jlcpcb.com/', 'jlcpcb.com', '/user-center/'));
// a sign-in page can be a #/route too, and its own ?redirect text doesn't count
assert(!ok('https://cart.jlcpcb.com/#/login?redirectTo=x')); assert(ok('https://cart.jlcpcb.com/shopcart/cart#/list?from=login'));
const O = 'https://jlcpcb.com/user-center/orders/', cart = 'https://cart.jlcpcb.com/shopcart/cart', P = 'https://passport.jlcpcb.com/#/login';
assert.equal(jlcState(`${cart}?up_spm=Jlcpcb.Loginpage.1003`, O), 'in');
for (const [c, o] of [[P, O], [cart, P], [cart, 'https://jlcpcb.com/user-center/#/login'], ['https://cart.jlcpcb.com/#/login', O]]) assert.equal(jlcState(c, o), 'out', c + ' ' + o);
for (const [c, o] of [[null, null], [cart, null], [cart, 'https://jlcpcb.com/'], ['chrome-error://chromewebdata/', O]]) assert.equal(jlcState(c, o), 'unknown', c + ' ' + o);
console.log('ok');
