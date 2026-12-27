// cart_fill.mjs as core/cartrun.py starts it, on the stand-in shop: for core/test_cart_run.py. The list is the one it ships with. STUB_OUT: where to write what reached the shop. STUB: startShop's settings.
import fs from 'node:fs'; import {main} from '../cart_fill.mjs'; import {startShop} from './stub_shop.mjs';
const out = process.env.STUB_OUT, shop = await startShop(JSON.parse(process.env.STUB || '{}'));
process.on('exit', () => { fs.writeFileSync(out, JSON.stringify({hits: shop.hits, added: shop.added, sent: shop.sent.map(b => b.toString('base64'))})); shop.close(); });
await main({profile: `${out}.profile`, at: shop.at, chromeArgs: shop.chromeArgs, slow: 6e3, settle: 30});
