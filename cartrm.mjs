// cartrm.mjs - list the JLC cart, or delete rows whose text contains a string. Never opens checkout.
// Usage: node cartrm.mjs                 list rows
//        node cartrm.mjs --delete TEXT   delete each cart item whose row text contains TEXT
//        node cartrm.mjs --select TEXT --shot out.png   tick each cart item whose row text contains TEXT, so the
//                                        summary shows its total and shipping estimate, then screenshot the page
//        --record out.mp4                film the run (any form)
import {signedIn, sleep, realClick, record} from './lib.mjs'; import {signedInUrl} from './signed.mjs';
const di = process.argv.indexOf('--delete'); const target = di > 0 ? process.argv[di + 1] : null;
const si = process.argv.indexOf('--select'); const select = si > 0 ? process.argv[si + 1] : null;
const hi = process.argv.indexOf('--shot'); const shotOut = hi > 0 ? process.argv[hi + 1] : null;
const ri = process.argv.indexOf('--record'); const recOut = ri > 0 ? process.argv[ri + 1] : null;
const b = await signedIn();
const rec = recOut ? record(b, recOut) : null;
if (rec) await rec.start();
await b.goto('https://cart.jlcpcb.com/shopcart/cart', 9000);
if (!signedInUrl(await b.ev('location.href'), 'cart.jlcpcb.com', '/shopcart/cart')) { console.log('STOP not signed in'); await b.close(); process.exit(1); }
const body = () => b.ev(`document.body.innerText.replace(/[\\t\\n]+/g,' | ')`);
// A cart that is still loading shows "All (0)" and "Loading...": no row matches there, and that isn't an empty cart.
const loaded = async () => {
  for (let i = 0; i < 60; i++) { const t = await b.ev(`document.body?.innerText||''`).catch(() => '') || ''; if (/All \(\d+\)/.test(t) && !/Loading\.\.\./.test(t)) return; await sleep(500); }
  console.log('STOP the cart did not load'); await b.close(); process.exit(1);
};
await loaded();
console.log('BEFORE', (await body()).slice(0, 2500));
const icons = `[...document.querySelectorAll('.main-cl-del__fa i.icon-remove_icon')].filter(x=>x.offsetParent)`;   // row icons only: the header has its own trash icon for bulk delete
console.log('trash icons', await b.ev(`${icons}.length`));
for (let n = 0; target && n < 10; n++) {
  // walk up from each trash icon to the smallest block holding the target text
  const pick = `(${icons}.find(i=>{let r=i;for(let k=0;k<8&&r;k++){r=r.parentElement; if(r&&r.querySelectorAll('i.icon-remove_icon').length>1) return false; if(r&&r.innerText.includes(${JSON.stringify(target)})) return true;} return false;}))`;
  if (!await b.ev(`!!${pick}`)) break;
  console.log('click', await realClick(b, pick)); await sleep(2000);
  // The confirm is a small popover beside the row, with its own Delete button; stop if it doesn't show rather than click on.
  const yes = `[...document.querySelectorAll('.el-popover button,.el-message-box button,.el-dialog button')].filter(x=>x.getBoundingClientRect().width>0).find(x=>/^\\s*Delete\\s*$/i.test(x.innerText))`;
  const ok = await realClick(b, yes); console.log('confirm', ok);
  if (!ok) { console.log('STOP no confirm button'); if (rec) console.log(await rec.stop()); await b.close(); process.exit(1); }
  await sleep(6000);
  await b.goto('https://cart.jlcpcb.com/shopcart/cart', 8000); await loaded();
}
console.log('AFTER', (await body()).slice(0, 2500));
if (select) {
  // One checkbox per item (its PCB and PCBA rows together); take the smallest block that holds one checkbox and the text.
  const boxes = `[...document.querySelectorAll('label.cart-checkbox')].filter(x=>x.offsetParent)`;
  const mine = `${boxes}.filter(c=>{let r=c;for(let k=0;k<10&&r;k++){r=r.parentElement; if(r&&r.querySelectorAll('label.cart-checkbox').length>1) return false; if(r&&r.innerText.includes(${JSON.stringify(select)})) return true;} return false;})`;
  const n = await b.ev(`${mine}.length`); console.log('select rows', n);
  if (!n) { console.log('STOP no item matches', select); await b.close(); process.exit(1); }
  for (let k = 0; k < n; k++) if (!await b.ev(`${mine}[${k}].classList.contains('is-checked')`)) { console.log('tick', await realClick(b, `${mine}[${k}]`)); await sleep(1500); }
  await sleep(8000);
  console.log('SUMMARY', await b.ev(`(document.querySelector('[class*=summary],[class*=Summary]')||{}).innerText?.replace(/\\s+/g,' ').slice(0,600)||''`));
}
if (shotOut) { await b.ev(`window.scrollTo(0,0)`); await sleep(1000); await b.shot(shotOut); console.log('shot', shotOut); }
if (rec) { await b.ev(`window.scrollTo(0,600)`); await sleep(1500); await b.ev(`window.scrollTo(0,0)`); await sleep(1500); console.log(await rec.stop()); }
await b.close(); process.exit(0);
