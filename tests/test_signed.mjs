import assert from 'node:assert'; import {signedInUrl} from '../signed.mjs';
const C = 'cart.jlcpcb.com', ok = u => signedInUrl(u, C);
assert(ok('https://cart.jlcpcb.com/shopcart/cart'));
assert(ok('https://cart.jlcpcb.com/shopcart/cart?spm=x&up_spm=Jlcpcb.Loginpage.1003'));      // just signed in
assert(!ok('https://passport.jlcpcb.com/#/login?redirectTo=https://cart.jlcpcb.com/shopcart/cart'));
assert(!ok('https://cart.jlcpcb.com/login')); assert(!ok('http://cart.jlcpcb.com/')); assert(!ok('https://cart.jlcpcb.com.evil.test/')); assert(!ok('')); assert(!ok(undefined));
assert(signedInUrl('https://jlcpcb.com/user-center/orders/?up_spm=Jlcpcb.Loginpage.1003', 'jlcpcb.com', '/user-center/'));
assert(!signedInUrl('https://jlcpcb.com/', 'jlcpcb.com', '/user-center/'));
console.log('ok');
