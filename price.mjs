// price.mjs - public-form PCB-only price (no login) for a board, via JLC's own calc endpoint.
//   node price.mjs '{"width":118.1,"height":90.1,"layers":2,"pcs":[5,10,30,100]}'
import {launch, sleep} from './cdp.mjs';
const a = JSON.parse(process.argv[2] || '{"width":118.1,"height":90.1,"layers":2,"pcs":[5,10,30,100]}');
const b = await launch(); const reqs = {};
b.on(m => { if (m.method === 'Network.requestWillBeSent' && /calculationGoodsCostsNew|quereyOrderService/.test(m.params.request.url)) reqs[m.params.requestId] = m.params.request; });
await b.goto('https://cart.jlcpcb.com/quote', 14000);
const ids = Object.keys(reqs);
const cid = ids.find(k => /calculationGoodsCostsNew/.test(reqs[k].url));
if (!cid) { console.log('no calc request seen'); process.exit(2); }
const calc = reqs[cid];
const base = JSON.parse(calc.postData);
console.log('default pcbGoodsRequest:', JSON.stringify(base.pcbGoodsRequest));
console.log('services:', JSON.stringify(base.orderServiceConfigVos?.map(x => [x.serviceConfigShow, x.configOptionShow])));
const hdr = {'Content-Type': 'application/json', 'X-XSRF-TOKEN': calc.headers['X-XSRF-TOKEN'], secretkey: calc.headers.secretkey};
for (const pcs of a.pcs) {
  const bb = JSON.parse(JSON.stringify(base));
  Object.assign(bb.pcbGoodsRequest, {stencilLayer: a.layers, stencilPly: '1.6', stencilCounts: pcs, stencilLength: a.width, stencilWidth: a.height,
    stencilLengthInch: a.width, stencilWidthInch: a.height, adornPut: 'HASL(with lead)'});
  const js = `fetch(${JSON.stringify(calc.url)},{method:'POST',headers:${JSON.stringify(hdr)},body:${JSON.stringify(JSON.stringify(bb))}}).then(r=>r.text())`;
  const t = JSON.parse(await b.ev(js));
  console.log(pcs, JSON.stringify(t.data?.orderCountTolls ?? t).slice(0, 600));
  await sleep(1500);
}
await b.close(); process.exit(0);
