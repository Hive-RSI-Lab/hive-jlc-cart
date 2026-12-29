// freight.mjs GRAMS... - shipping to the ship-to country for each cart weight, read from the quote page's own estimate call. Matched the cart at 2360, 2520 and 2590 g.
// Usage: node freight.mjs --ship-to 'Germany (Bavaria)' --gerber FILE 1410 2520   (no ship-to: exits 2 with ASK, never a guessed country; no --gerber: exits 2)
import {signedIn, upload, sleep} from './lib.mjs';
import {resolveShipTo, setCountry} from './shipto.mjs'; import {signedInUrl} from './signed.mjs';
const args = process.argv.slice(2); const gi = args.indexOf('--gerber');
const gerber = gi >= 0 ? args.splice(gi, 2)[1] : '';
if (!gerber) { console.log('USAGE --gerber FILE is required: the gerber zip whose quote page gives the freight estimate'); process.exit(2); }
const si = args.indexOf('--ship-to'); const shipText = si >= 0 ? args.splice(si, 2)[1] : '';
let shipTo; try { shipTo = resolveShipTo(shipText); } catch (e) { if (!e.ask) throw e; console.log('ASK', e.message); process.exit(2); }
const b = await signedIn();
await b.goto('https://cart.jlcpcb.com/quote', 8000);
if (!signedInUrl(await b.ev('location.href'), 'cart.jlcpcb.com', '/quote')) { console.log('STOP not signed in'); await b.close(); process.exit(1); }
try { await setCountry(b, shipTo, {sleep}); } catch (e) { console.log('STOP ship-to:', e.message); await b.close(); process.exit(1); }
await b.cdp('Network.enable',{});
let cap=null;
b.on(m=>{ if(m.method==='Network.requestWillBeSent'&&/calculateGoodsFreight/.test(m.params.request.url)) cap=m.params.request; });
await upload(b,'input[type=file]',gerber);
for(let i=0;i<60&&!cap;i++) await sleep(3000);   // a big 10-layer zip took over a minute to be read
if(!cap){console.log('no request: the page made no freight estimate in 3 min');await b.close();process.exit(1);}
const body=JSON.parse(cap.postData);
const hdr={}; for(const k of Object.keys(cap.headers)) if(!/^(content-length|referer|origin|user-agent|sec-|accept-encoding)/i.test(k)) hdr[k]=cap.headers[k];
const w=args.map(Number);
for(const g of w){ const x={...body,totalWeight:g};
  const r=await b.ev(`fetch(${JSON.stringify(cap.url)},{method:'POST',credentials:'include',headers:${JSON.stringify(hdr)},body:${JSON.stringify(JSON.stringify(x))}}).then(r=>r.text())`);
  try{const j=JSON.parse(r); console.log(g, (j.data.orderShippingVoList||[]).map(o=>(o.showOptions||o.options)+'='+o.cost).join(' | ')||r.slice(0,200));}catch(e){console.log(g,'bad',String(r).slice(0,200));} }
await b.close(); process.exit(0);
