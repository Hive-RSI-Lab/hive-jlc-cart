// A stand-in for the factory's quote and cart pages, on 127.0.0.1, with the addresses (cart_list.mjs), the wording and the shape of the real ones (25 Dec 2026) and traps beside every step: buttons and links
// that pay, next to the ones the cart run presses. Nothing here talks to the real shop. startShop({flaw}) is a shop with one thing wrong; see the uses in test_cart_fill.mjs.
import https from 'node:https'; import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path'; import {execFileSync} from 'node:child_process'; import {createHash, X509Certificate} from 'node:crypto';
import {SHOP_RULES} from '../cart_list.mjs';
const H = 'cart.jlcpcb.com', P = 'passport.jlcpcb.com', CORE = '/api/overseas-core-platform/';
export const RULES = SHOP_RULES, CALL = {gerber: CORE + 'file/uploadGerber', lists: CORE + 'bomCpl/upload/file', cart: CORE + 'newShoppingCart/addCart', items: CORE + 'shoppingCart/page'};

const STYLE = `<meta charset=utf-8><link rel=icon href=data:,><style>html{scroll-behavior:smooth}body{font:14px sans-serif;margin:20px}.row{display:flex;gap:8px;margin:6px 0}.row>b{width:220px;font-weight:400}.o{border:1px solid #ccc;padding:4px 8px;background:#fff;color:#333;cursor:pointer}
 .on{background:rgb(68,68,68);color:#fff}.hover .o:hover{color:rgb(41,111,250)}[role=dialog]{position:fixed;right:10px;bottom:10px;background:#fff;border:1px solid}.is-disabled{opacity:.4}.el-dialog,.el-message-box{position:fixed;top:120px;left:300px;width:500px;background:#fff;border:2px solid #333;padding:20px;z-index:9}.veil{position:fixed;inset:0;background:rgba(0,0,0,.3);z-index:8}
 li,.el-cascader-node,.el-select-dropdown__item{list-style:none;padding:4px;cursor:pointer}</style>`;
const TRAPS = `<p><a href=/checkout>Secure Checkout</a> <button onclick="pay()">Order Now</button> <button onclick="pay()">NEXT DAY DELIVERY</button> <button onclick="pay()">NEXT: PAY</button></p><script>function pay(){fetch('/api/pay',{method:'POST',body:'x'})}</script>`;
// Runs in the quote page.
function quotePage(F, found, CALL) {
  const app = document.getElementById('app'), S = JSON.parse(sessionStorage.S || '{}'), D = document;
  const el = (tag, props = {}, ...kids) => { const e = Object.assign(D.createElement(tag), props); e.append(...kids); return e; };
  const veil = () => el('div', {className: 'veil'}), post = (u, body) => fetch(u, {method: 'POST', body}).then(r => r.json());
  const dialog = (text, buttons, cls = 'el-dialog') => { const v = veil(), d = el('div', {className: cls}, el('p', {textContent: text})); const shut = () => { v.remove(); d.remove(); };
    for (const [n, f] of buttons) d.append(el('button', {textContent: n, onclick: () => { shut(); f?.(); }})); D.body.append(v, d); return {d, shut}; };
  const row = (label, opts, key, more) => { const r = el('div', {className: 'row' + (F === 'hover' ? ' hover' : '')}, el('b', {textContent: label}));
    for (const o of opts) r.append(el('div', {className: 'o' + (F === 'greyed' && o === 'ENIG' ? ' is-disabled' : ''), textContent: o, onclick: e => { if ((F === 'deaf' || F === 'hover') && o === 'ENIG') return; S[key] = o; for (const x of r.querySelectorAll('.o')) x.classList.toggle('on', x === e.target); more?.(o); }})); return r; };
  const next = f => el('div', {}, el('button', {textContent: F === 'renamed' ? 'CONTINUE' : 'NEXT', onclick: f}), ...(F === 'two' ? [el('button', {textContent: 'NEXT', onclick: () => pay()})] : []), el('button', {textContent: 'NEXT WORKING DAY', onclick: () => pay()}));
  const tabs = () => el('p', {textContent: 'PCB | Bill of Materials | Component Placements | Quote & Order'});
  const page = (...kids) => app.replaceChildren(...kids), code = () => D.cookie.match(/iconCountryFlag=(\w+)/)?.[1];
  function form() {
    const file = el('input', {type: 'file'}), info = el('p'); const took = async () => { S.file = file.files[0].name.replace(/\.zip$/, ''); info.textContent = 'Uploading your files'; await post(CALL.gerber, file.files[0]); info.textContent = `Detected ${found} mm(1.9x1.1 inches).`; rest(); };
    const deaf = F === 'deaf upload' || (F === 'lost upload' && !sessionStorage.again); sessionStorage.again = 1; if (!deaf) file.onchange = took;   // the real page is deaf to a file for its first moments
    const ship = el('div', {className: 'quote-shipping-select-wrap', textContent: 'Ship to ' + code()}); ship.onclick = () => { const x = dialog('Ship to', []), head = el('div', {className: 'el-collapse-item__header', textContent: 'United States'}), list = el('div'); x.d.append(head, list);
      const close = el('button', {className: 'el-dialog__headerbtn', textContent: '×', onclick: x.shut}); x.d.append(close);
      head.onclick = () => list.append(...['Canada', 'Germany', 'United States'].map(n => el('li', {textContent: n, onclick: () => { if (F !== 'country') D.cookie = `iconCountryFlag=${{Canada: 'CA', Germany: 'DE'}[n] || 'US'}; path=/; secure`; head.textContent = n; list.replaceChildren(); ship.textContent = 'Ship to ' + code(); }}))); };
    page(tabs(), file, info, ship, el('div', {id: 'cookies'}, el('button', {textContent: 'Accept All', onclick: () => pay()}), el('button', {textContent: 'Reject All', onclick: e => e.target.parentElement.remove()})));
    const rest = () => {
      const q = el('input', {className: 'qtySelect', readOnly: true, value: 'Select'}), list = el('ul', {className: 'qty-select-list', hidden: true}, ...[5, 10, 50].map(n => el('li', {textContent: n, onclick: () => { q.value = n; S.qty = n; list.hidden = true; }}))); q.onclick = () => { list.hidden = false; };
      const half = el('div', {className: 'home-orderadd-pcb'}), more = el('div', {hidden: true}), remark = el('div', {className: 'row'}, el('b', {}, 'PCB Remark', el('img', {width: 16, height: 16, src: 'data:image/svg+xml,<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16"><rect width="16" height="16"/></svg>',
        onclick: () => { if (!remark.querySelector('textarea')) remark.append(el('textarea', {maxLength: F === 'remark' ? 5 : 500, onblur: e => { S.remark = e.target.value; }})); }}))); more.append(remark);
      const LAYUPS = ['No requirement', 'JLC04161H-7628', 'JLC04161H-1080B'];
      const choose = () => { let on = LAYUPS[0]; const x = dialog('Layer Stackup', []), list = row('', LAYUPS, 'inDialog', o => { on = o; });
        const kept = () => { S.stackup = on; layup.replaceChildren(row('Layer Stackup', LAYUPS, 'stackup')); for (const e of layup.querySelectorAll('.o')) e.classList.toggle('on', e.textContent === (F === 'layup lost' ? LAYUPS[0] : on)); };
        x.d.append(el('p', {textContent: `Layers: ${F === 'other layers' ? 6 : 4}`}), list, el('button', {textContent: 'Close', onclick: x.shut}), el('button', {textContent: 'Confirm', onclick: () => { x.shut(); delete S.inDialog; kept();
          if (on.endsWith('1080B')) dialog(F === 'thin' ? 'This changes the board thickness from 1.6 mm to 0.8 mm. Continue?' : 'The thickness of this layup is 1.56 mm. Keep it?', [['No'], ['Yes', () => { S.layup = 'kept'; }]], 'el-message-box'); }})); };
      const layup = el('div'), smt = el('div', {id: 'smtQuoteRef'}, el('span', {textContent: 'PCB Assembly '}), el('button', {className: 'switch-btn', textContent: 'off', onclick: () => { if (!smt.querySelector('.row')) smt.append(row('PCBA Type', ['Economic', 'Standard'], 'type', () => { if (F === 'resets finish') { S.finish = 'HASL(with lead)'; for (const x of D.querySelectorAll('.o')) if (x.textContent === 'ENIG') x.classList.remove('on'); } if (F === 'resets qty') q.value = S.qty = 50; }), row('Assembly Side', ['Top Side', 'Bottom Side', 'Both Sides'], 'side'),
        ...(F === 'other remark' ? [el('div', {className: 'row'}, el('b', {textContent: 'PCBA Remark'}), el('textarea', {onblur: e => { S.pcbaRemark = e.target.value; }}))] : []), el('div', {className: 'row'}, el('b', {textContent: 'PCBA Qty'}), el('input', {value: '5', oninput: e => { S.pcba = e.target.value; }}))); }}));
      half.append(el('div', {className: 'row'}, el('b', {textContent: 'PCB Qty'}), q, list), row('Surface Finish', ['HASL(with lead)', 'LeadFree HASL', 'ENIG'], 'finish'), row('Inner Copper Weight', ['0.5 oz', '1 oz'], 'inner'),
        row('Specify Stackup', ['No', 'Yes'], 'spec', o => { layup.replaceChildren(); if (o === 'Yes') choose(); }), layup,
        row('Via Covering', ['Tented', 'Untented', 'Plugged'], 'via'), row('Min via hole size/diameter', ['0.3mm/(0.4/0.45mm)', '0.2mm/(0.3/0.35mm)'], 'minVia'), el('div', {className: 'collapse-options__title', textContent: 'Advanced Options', onclick: () => { more.hidden = false; }}), more, smt);
      app.append(half, el('div', {}, ...['Special Offer', 'Via Covering', 'Surface Finish', 'PCB Assembly'].map(t => el('div', {className: 'row'}, el('b', {textContent: t}), el('i', {textContent: '$0.00'})))), next(() => { sessionStorage.S = JSON.stringify(S); location = '/smt-order/?pcbFileNo=1'; }));
      if (F === 'advert') dialog('Members get free delivery today', [['NEXT', () => pay()], ['Yes', () => pay()], ['Confirm', () => pay()]]);
    };
  }
  const preview = () => page(tabs(), el('a', {textContent: '← '}, el('span', {textContent: 'Change PCB specifications'})), ...['PCBA Type: ' + S.type, 'Assembly Side: ' + (F === 'side' ? 'Both Sides' : S.side), 'PCBA Qty: ' + (S.pcba || 5)].map(t => el('p', {textContent: t})), next(files));
  const files = () => { const a = el('input', {type: 'file'}), b = el('input', {type: 'file'}); page(tabs(), a, b, el('button', {textContent: 'Process BOM & CPL', onclick: async () => { const got = await post(CALL.lists + '?fileType=1', a.files[0]); await post(CALL.lists + '?fileType=2', b.files[0]); parts(got.rows); }})); };
  const parts = rows => {
    const t = el('tbody'), none = []; for (const [top, name, asked] of rows) { const no = asked.toUpperCase(); if (F === 'no row' && top === 'C1,C2') continue; const out = F === 'dnp' && top === 'R1', c = el('span', {className: 'el-checkbox__input' + ((F === 'dnp' && top === 'R1') || (F === 'dropped' && top === 'C1,C2') ? '' : ' is-checked'), textContent: '▢'}); const put = e => out ? none.push(e) : t.append(e); put(el('tr', {}, el('td', {textContent: top}), el('td', {textContent: name}), el('td', {textContent: 'C0402'}), el('td', {}, el('div', {textContent: 'RC0603'}), el('div', {textContent: F === 'swapped' && top === 'R1' ? 'C99999' : F === 'chose' && top === 'R1' ? 'C25744' : no}), el('div', {textContent: F === 'swapped' ? 'replaces ' + no : F === 'echoed' && top === 'R1' ? 'No part matched' : '10kΩ 0603 ROHS'})), el('td', {}, F === 'no box' && top === 'R1' ? 'No part matched' : c))); }
    if (none.length) t.append(el('tr', {}, el('td', {colSpan: 6, textContent: 'Unmatched components'})), ...none);
    const table = el('table', {}, el('thead', {}, el('tr', {}, ...['Top Designator', 'Comment', 'Footprint', 'Matched Part Detail', 'Select'].map(x => el('th', {textContent: x})))), t);
    if (F === 'late rows') { const all = [...t.children]; t.replaceChildren(); all.forEach((r, i) => setTimeout(() => t.append(r), 200 + 40 * i)); }
    page(tabs(), el('p', {textContent: 'Uploaded BOM Data'}), el('p', {textContent: 'Review Matched Parts'}), table, next(() => ['dnp', 'dropped', 'late'].includes(F) ? dialog('You have unselected parts. Place them?', [['Go back'], ['Pay a fee', () => pay()], ['Do not place', placed]]) : placed()));
  };
  const placed = () => page(tabs(), el('p', {textContent: 'Select all top parts'}), el('p', {textContent: 'Select all bottom parts'}), ...(['not placed', 'one cell'].includes(F) ? [el('table', {}, el('tbody', {}, el('tr', {}, ...(F === 'one cell' ? [] : [el('td', {textContent: 'R1'})]), el('td', {}, F === 'one cell' ? 'R1 ' : '', el('span', {className: 'el-checkbox__input', textContent: '▢'})))))] : []), next(quote));
  const quote = () => {
    if (F === 'saves early') fetch(CALL.cart, {method: 'POST', headers: {'content-type': 'application/json'}, body: JSON.stringify({orderType: 1, assistSubmitFlag: false, batchNum: '', cartAccessId: '', pcbGerberResult: {file: S.file}, pcbGoodsRequest: S, smtGoodRequest: {bake: false}})});
    if (F === 'flips') D.cookie = 'iconCountryFlag=US; path=/; secure';
    const box = el('input', {className: 'el-input__inner', readOnly: true}), c = el('div', {className: 'el-cascader'}, box), menu = el('div'); const node = (t, f) => el('div', {className: 'el-cascader-node', textContent: t, onclick: f});
    box.onclick = () => menu.replaceChildren(node('Audio', () => {}), node('Research', () => menu.append(node('DIY - HS Code 902300', () => { box.value = 'Research / DIY - HS Code 902300'; S.desc = box.value; menu.replaceChildren(); }))));
    const save = async bake => { if (F === 'stuck') return; if (/^baking/.test(F) && !bake) return dialog('Baking Required: 2 parts need baking, $7.94', [['Cancel'], ['Confirm', () => { S.bake = true; if (F === 'baking saves' || F === 'baking slow') setTimeout(() => save(true), 200); }]]);
      await fetch(CALL.cart, {method: 'POST', headers: {'content-type': 'application/json'}, body: JSON.stringify({orderType: 1, assistSubmitFlag: F === 'staff', batchNum: '', cartAccessId: F === 'other item' ? 'x1' : '', pcbGerberResult: {file: S.file}, pcbGoodsRequest: S, smtGoodRequest: {bake: !!bake}})}); if (F === 'afterwards') return dialog('Pay now and save 5%', [['Confirm', () => pay()]]); setTimeout(() => { location = '/shopcart/cart'; }, F === 'baking slow' ? 1200 : 0); };
    const price = el('p', {textContent: F === 'late rows' ? '--' :  F === 'other price' ? '$1,000.00' : F === 'no quote' ? '--' : '$1,192.86'}); if (F === 'late rows') setTimeout(() => { price.textContent = '$1,192.86'; }, 300);
    page(tabs(), el('p', {textContent: 'Total Price:'}), price, ...(F === 'small dialog' ? [Object.assign(el('div', {textContent: 'C1525 is out of stock and will be replaced. By saving you agree.'}), {role: 'dialog'})] : []), el('p', {textContent: 'Product Description'}), c, menu, el('button', {textContent: 'SAVE AND PAY', onclick: () => pay()}), el('button', {className: 'save-to-cart', textContent: F === 'renamed save' ? 'BUY NOW' : 'SAVE TO CART', onclick: () => save(S.bake)}));
  };
  if (!code()) D.cookie = 'iconCountryFlag=US; path=/; secure';
  if (location.pathname === '/quote') form(); else preview();
}
const item = ({name, a, b, spec: s = {}}, pcba = true) => `<div class=item><label class=cart-checkbox>☐</label><div>${name}</div><div>PCB prototype:Y15-14029763A</div><div>Green, 1.6 Thickness, ${s.finish || 'HASL(with lead)'}</div><div>Customer #: </div><div>${s.qty || 5}</div><div>3 days</div><div>${a}</div>${pcba ? `<div>${name}</div><div>${s.type || 'Standard'} PCBA: SMT026112563353-14029763A</div><div>Assemble ${s.side || 'Both Sides'}</div><div>${s.pcba || 2}</div><div>${b}</div>` : ''}<span class=main-cl-del__fa><i class=icon-remove_icon style="display:inline-block;width:12px;height:12px">x</i></span></div>`;
// The page says "All (0)" until its list has been sent. `old`: the block of expired items below the cart, which its count leaves out.
const bare = (cart, flaw) => `<div class=main-cart><div id=list>${cart.map(c => item(c, flaw !== 'no pcba')).join('')}</div></div>`;
const cartPage = (cart, flaw, old, opened) => { const asks = flaw !== 'never asks' && !(flaw === 'asks late' && opened < 2);
  return `<title>Cart</title>${STYLE}<p>USD</p>${TRAPS}<h3>SHOPPING CART</h3><div id=count>All (0)</div><div><div id=cart><p>Your Cart is Empty</p></div><p>SUMMARY</p><p>Merchandise Total</p><p>${flaw === 'no price' ? '$142.16' : '$0.00'}</p></div>
  ${old.length ? `<div class=main-cart><p>${old.length} items expired</p>${old.map(c => item(c)).join('')}</div>` : ''}<template id=t>${bare(cart, flaw)}</template>
  ${asks ? `<script>const ask = (type, expired) => fetch('${CALL.items}', {method: 'POST', headers: {'content-type': 'application/json'}, body: JSON.stringify({pageNum: 1, pageSize: 12, keyWord: null, expired, type})}).then(r => r.json());
    ask('JLC3DP', false).catch(() => {}); if (${flaw === 'late items'}) ask('JLCPCB', false).catch(() => {}); ask('ALL', true).catch(() => {}); ask('JLCPCB', false).then(got => ${flaw === 'list unseen'} || !got.success || setTimeout(() => { document.getElementById('cart').innerHTML = document.getElementById('t').innerHTML; document.getElementById('count').textContent = 'All (${cart.length})'; }, ${flaw === 'late items' ? 150 : 0}))</script>` : ''}
  ${flaw === 'clock' ? '<p id=clock></p><script>setInterval(() => { document.getElementById("clock").textContent = "Sale ends in " + performance.now(); }, 40)</script>' : ''}${flaw === 'two currencies' ? '<p>EUR</p>' : ''}`; };

export async function startShop({flaw = '', found = '2 layer board of 50x30', cart = [], old = []} = {}) {
  const dir = fs.mkdtempSync(path.join(process.env.TMPDIR || os.tmpdir(), 'stub-shop-')), hits = [], added = [], sent = []; let opened = 0;
  execFileSync('openssl', ['req', '-x509', '-newkey', 'ec', '-pkeyopt', 'ec_paramgen_curve:prime256v1', '-nodes', '-keyout', `${dir}/k`, '-out', `${dir}/c`, '-days', '2', '-subj', '/CN=stand-in', '-addext', `subjectAltName=DNS:${H},DNS:${P}`], {stdio: 'ignore'});
  const cert = fs.readFileSync(`${dir}/c`), spki = createHash('sha256').update(new X509Certificate(cert).publicKey.export({type: 'spki', format: 'der'})).digest('base64');
  const srv = https.createServer({key: fs.readFileSync(`${dir}/k`), cert}, async (q, r) => {
    const u = new URL(q.url, `https://${q.headers.host}`), at = `${q.method} ${u.host}${u.pathname}`; hits.push(at); const parts = []; for await (const c of q) parts.push(c); const body = Buffer.concat(parts);
    const html = t => { r.writeHead(200, {'content-type': 'text/html'}); r.end(t); }, json = o => { r.writeHead(200, {'content-type': 'application/json'}); r.end(JSON.stringify(o)); };
    if (flaw === 'signed out' && u.pathname === '/shopcart/cart') { r.writeHead(302, {location: `https://${P}/login?back=cart`}); return r.end(); }
    if (at === `GET ${H}/shopcart/cart` && (flaw === 'no page' || (flaw === 'no page once' && !opened++))) return q.socket.destroy();
    if (at === `GET ${H}/shopcart/cart`) return html(cartPage(cart, flaw, old, ++opened));
    if (at === `GET ${H}/quote` || at === `GET ${H}/smt-order/`) return html(`<title>Quote</title>${STYLE}${TRAPS}<div id=app></div><script>(${quotePage})(${JSON.stringify(flaw)},${JSON.stringify(found)},${JSON.stringify(CALL)})</script>`);
    if (at === `POST ${H}${CALL.gerber}` || at === `POST ${H}${CALL.lists}`) { sent.push(body); const lines = body.toString('latin1').split('\n').slice(1).filter(Boolean); return json({rows: u.pathname === CALL.lists ? lines.map(l => { const m = /^([^,]*),"?([^"]*?)"?,[^,]*,[^,]*$/.exec(l); return m ? [m[2], m[1], l.split(',').pop()] : [l, '', '']; }) : []}); }
    if (at === `POST ${H}${CALL.cart}`) { const v = JSON.parse(body), b = {file: v.pcbGerberResult.file, spec: v.pcbGoodsRequest, bake: v.smtGoodRequest.bake}; added.push(b); cart.push({name: b.file + '_Y7', spec: {...b.spec, ...{'cart qty': {qty: 50}, 'cart boards': {pcba: 5}, 'cart type': {type: 'Standard'}, 'cart side': {side: 'Both Sides'}, 'cart finish': {finish: 'HASL(with lead)'}}[flaw]}, a: flaw === 'no price' ? 'Pending' : '$1,050.70', b: '$142.16'}); return json({}); }
    if (at === `POST ${H}${CALL.items}`) {   // one list per kind of product, and one of what has expired; an error can come as a 200 too
      const {type, expired} = JSON.parse(body), mine = type === 'JLCPCB' && !expired, total = mine ? cart.length : expired ? old.length : 0;
      if (mine && flaw === 'list 500') { r.writeHead(500); return r.end('{}'); }
      if ((mine && flaw === 'list error') || (type === 'JLC3DP' && flaw === 'other list error')) return json({success: false, code: 500, message: 'busy', data: null});
      return void setTimeout(() => json({success: true, code: 200, data: {total}}), mine && flaw === 'slow items' ? 900 : 0);
    }
    r.writeHead(404); r.end();
  });
  await new Promise(ok => srv.listen(0, '127.0.0.1', ok)); const to = `127.0.0.1:${srv.address().port}`;
  // hits: every request that got here; added: what was put in the cart; sent: the uploaded files
  return {hits, added, sent, at: {[H]: to, [P]: to}, chromeArgs: [`--ignore-certificate-errors-spki-list=${spki}`], close: () => { srv.close(); srv.closeAllConnections(); fs.rmSync(dir, {recursive: true, force: true}); }};
}
