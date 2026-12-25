// order.mjs - any board into the JLC cart, driven by a JSON config. Never opens checkout, never pays.
// Usage: node order.mjs CONFIG.json [--ship-to 'Germany (Bavaria)'] [--nosave] [--record out.mp4] [--probe DESIGNATOR] [--probe-all WORD,WORD]
// Config: {dir, shipTo, gerber, bom, cpl, qty, pcbaQty, type, side, finish, inner, via, minVia, stackup, remark, dnp:[row designators JLC may drop], desc:[l1,l2]}. All paths relative to dir.
// shipTo (or --ship-to) is the intake's ship-to line; only its country goes into the quote. With none the run stops before Chrome and exits 2 with ASK.
import fs from 'node:fs';
import {signedIn, upload, sleep, realClick, record} from './lib.mjs';
import {resolveShipTo, setCountry, pageCountry} from './shipto.mjs'; import {signedInUrl} from './signed.mjs';
const c = JSON.parse(fs.readFileSync(process.argv[2], 'utf8'));
const nosave = process.argv.includes('--nosave');
const si = process.argv.indexOf('--ship-to');
let shipTo; try { shipTo = resolveShipTo(si > 0 ? process.argv[si + 1] : c.shipTo); } catch (e) { if (!e.ask) throw e; console.log('ASK', e.message); process.exit(2); }
const ri = process.argv.indexOf('--record'); const recOut = ri > 0 ? process.argv[ri + 1] : null;
const outDir = c.dir + '/run'; fs.mkdirSync(outDir, {recursive: true});
const b = await signedIn();
const die = async msg => { console.log('STOP', msg); await b.shot(outDir + '/stop.png'); if (rec) console.log(await rec.stop()); await b.close(); process.exit(1); };
const rec = recOut ? record(b, recOut) : null;
const dump = async n => { fs.writeFileSync(`${outDir}/${n}.txt`, (await b.ev('document.body.innerText')).replace(/[\t\n]+/g, ' | ')); await b.shot(`${outDir}/${n}.png`); };
const pause = ms => sleep(rec ? ms + 600 : ms);   // a beat so each choice shows in the video
await b.goto('https://cart.jlcpcb.com/quote', 10000);
if (!signedInUrl(await b.ev('location.href'), 'cart.jlcpcb.com', '/quote')) await die('not signed in: redirected to ' + await b.ev('location.href'));
try { await setCountry(b, shipTo, {sleep}); } catch (e) { await die('ship-to: ' + e.message); }
if (rec) await rec.start();
await upload(b, 'input[type=file]', `${c.dir}/${c.gerber}`);
let up = false;
for (let i = 0; i < 60 && !up; i++) { await sleep(3000); up = await b.ev(`!/Uploading your files/.test(document.body.innerText) && /Detected \\d+ layer/.test(document.body.innerText)`); }
if (!up) await die('gerber upload did not finish');
console.log(await b.ev(`document.body.innerText.match(/Detected[^\\n]*/)[0]`));
await sleep(8000);
// pick(rowLabel, optionPrefix): click the option in the form row whose label is exactly rowLabel; returns the option's class so the choice can be checked
const pick = async (label, opt) => { const row = `(()=>{const l=[...document.querySelectorAll('div,span,label')].filter(x=>x.offsetParent&&x.innerText&&x.innerText.trim()===${JSON.stringify(label)}).pop(); if(!l) return null; let r=l; for(let i=0;i<6&&r;i++){r=r.parentElement; const o=[...r.querySelectorAll('div,span,label,button')].filter(x=>x.offsetParent&&x!==l&&x.children.length<=2&&x.innerText&&x.innerText.trim().startsWith(${JSON.stringify(opt)})); if(o.length) return o.pop();} return null})()`;
  const ok = await realClick(b, row); await pause(2500);
  const cls = ok ? await b.ev(`(()=>{const e=${row}; if(!e) return ''; const blue=x=>/rgb\\(\\s*(0|2\\d|3\\d|4\\d|5\\d)\\s*,\\s*\\d+\\s*,\\s*2[0-9]{2}/.test(getComputedStyle(x).color+getComputedStyle(x).borderColor); return (blue(e)||blue(e.parentElement))?'selected':'NOT-BLUE '+e.className})()`) : 'NOT FOUND';
  console.log('pick', label, '=', opt, ':', cls); return ok; };
if (c.qty) { await b.ev(`document.querySelector('.qtySelect').click()`); await pause(1000);
  await b.ev(`(()=>{const e=[...document.querySelectorAll('.qty-select-list li, .qty-select-list li *')].filter(x=>x.innerText&&x.innerText.trim()===${JSON.stringify(String(c.qty))}).pop(); if(e) e.click()})()`); await pause(2500); }
if (c.finish) await pick('Surface Finish', c.finish);
if (c.inner) await pick('Inner Copper Weight', c.inner);
if (c.stackup) { await pick('Specify Stackup', 'Yes'); await sleep(3000); await dump('stackup');   // Yes opens a modal; it blocks the page until Confirm
  const inDlg = sel => `[...document.querySelectorAll('.el-dialog')].filter(d=>d.offsetParent).flatMap(d=>[...d.querySelectorAll('${sel}')]).filter(x=>x.offsetParent&&x.innerText&&x.innerText.trim()===${JSON.stringify(c.stackup)}).pop()`;
  if (!await realClick(b, inDlg('*'))) await die('stackup not offered: ' + c.stackup); await pause(2000);
  await realClick(b, `[...document.querySelectorAll('.el-dialog button')].filter(x=>x.offsetParent&&x.innerText.trim()==='Confirm').pop()`); await pause(2500);
  // after Confirm some layups raise a Reminder (actual thickness differs, e.g. 1.654 mm vs 1.6) with No/Yes; Yes keeps the named layup
  const remind = `[...document.querySelectorAll('.el-dialog,.el-message-box')].filter(d=>d.offsetParent&&/Reminder/.test(d.innerText)&&/thickness/i.test(d.innerText)).flatMap(d=>[...d.querySelectorAll('button')]).filter(x=>x.offsetParent&&x.innerText.trim()==='Yes').pop()`;
  if (await b.ev(`!!(${remind})`)) { console.log('stackup reminder:', (await b.ev(`([...document.querySelectorAll('.el-dialog,.el-message-box')].filter(d=>d.offsetParent&&/Reminder/.test(d.innerText)).pop()||{}).innerText`)||'').replace(/\s+/g,' ').slice(0,160)); await realClick(b, remind); await pause(2000); }
  if (await b.ev(`[...document.querySelectorAll('.el-dialog')].some(d=>d.offsetParent&&/Layer Stackup/.test(d.innerText))`)) await die('stackup dialog did not close');
  if (!await b.ev(`document.body.innerText.includes(${JSON.stringify(c.stackup)})`)) await die('stackup not shown on the form: ' + c.stackup);
  console.log('stackup', c.stackup); }
if (c.via) await pick('Via Covering', c.via);
if (c.minVia) await pick('Min via hole size/diameter', c.minVia);
if (c.remark) {   // PCB Remark sits under Advanced Options, collapsed; its pencil image opens a box
  const remarkIcon = `[...document.querySelectorAll('span')].filter(x=>x.children.length==0&&x.offsetParent&&x.textContent.trim()==='PCB Remark').map(x=>x.parentElement.querySelector('img')).pop()`;
  if (!await b.ev(`!!(${remarkIcon})`)) { await realClick(b, `[...document.querySelectorAll('.collapse-options__title')].find(x=>/Advanced Options/i.test(x.textContent))`); await pause(2000); }
  if (!await realClick(b, remarkIcon)) await die('no PCB Remark pencil'); await pause(1500);
  const box = `[...document.querySelectorAll('textarea')].filter(x=>x.offsetParent).pop()`;
  if (!await b.ev(`!!(${box})`)) await die('no remark box');
  await b.ev(`(()=>{const t=${box}; t.focus(); t.select()})()`);
  await b.cdp('Input.insertText', {text: c.remark}); await pause(1500);
  const got = await b.ev(`(${box}).value`); console.log('remark text', got.slice(0, 60));
  if (got !== c.remark) await die('remark did not stick');
  console.log('remark dialog', await b.ev(`[...document.querySelectorAll('.el-dialog')].filter(d=>d.offsetParent).map(d=>d.innerText.replace(/\n+/g,' | ').slice(0,300)).join(' ## ')`));
  await realClick(b, `[...document.querySelectorAll('.el-dialog button,button.el-button')].filter(e=>e.offsetParent&&/^(OK|Confirm|Save)$/i.test(e.innerText.trim())).pop()`); await pause(1500); }
await dump('form');
for (let k = 0; k < 4; k++) { if (await b.ev(`/PCBA Type/.test(document.querySelector('#smtQuoteRef').innerText)`)) break;
  await b.ev(`document.querySelector('#smtQuoteRef .switch-btn').click()`); await sleep(6000); }
if (!await b.ev(`/PCBA Type/.test(document.querySelector('#smtQuoteRef').innerText)`)) await die('PCB Assembly did not open');
await realClick(b, `document.querySelector('#smtQuoteRef')`); await pause(1000);
const smt = (t) => realClick(b, `[...document.querySelectorAll('#smtQuoteRef label,#smtQuoteRef span,#smtQuoteRef div')].filter(x=>x.offsetParent&&x.children.length<=2&&x.innerText&&x.innerText.trim()===${JSON.stringify(t)}).pop()`);
console.log('type', await smt(c.type || 'Standard')); await pause(3500);
// a type JLC can't build for these board specs stays greyed out and the click does nothing; the quote would then come back as the other type
const typeState = await b.ev(`(()=>{const e=[...document.querySelectorAll('#smtQuoteRef label,#smtQuoteRef span,#smtQuoteRef div,#smtQuoteRef button')].filter(x=>x.offsetParent&&x.children.length<=2&&x.innerText&&x.innerText.trim()===${JSON.stringify(c.type || 'Standard')}).pop(); if(!e) return 'missing'; for(let r=e,i=0;i<4&&r;i++,r=r.parentElement){ if(r.disabled||r.getAttribute('aria-disabled')==='true'||/(^|[ -])(is-)?disabled/.test(r.className||'')) return 'disabled'; } return 'ok'})()`);
if (typeState !== 'ok') await die(`PCBA type ${c.type || 'Standard'} is ${typeState} for these board specs (try another Surface Finish or board option)`);
if (c.side) { const ok = await smt(c.side) || await smt(c.side + ' Side') || await smt(c.side + ' Sides'); console.log('side', ok); if (!ok) await die('assembly side not found: ' + c.side); await pause(3500); }   // Standard shows "Top", Economic "Top Side", both: "Both Sides"
if (c.pcbaQty) { // the box is either a dropdown or typed; check the page took the number
  const box = `(()=>{const l=[...document.querySelectorAll('#smtQuoteRef *')].filter(x=>x.offsetParent&&x.children.length===0&&x.innerText&&x.innerText.trim()==='PCBA Qty').pop(); let r=l; for(let i=0;i<6&&r;i++){const n=r.querySelector('input'); if(n&&n.offsetParent) return n; const s=r.nextElementSibling&&r.nextElementSibling.querySelector('input'); if(s&&s.offsetParent) return s; r=r.parentElement} return null})()`;
  console.log('pcbaQty box', await b.ev(`(()=>{const e=${box}; return e?e.className+' readonly='+e.readOnly+' value='+e.value:'none'})()`));
  if (!await b.ev(`!!${box}`)) {   // Economic offers the quantity as buttons (5, 2) instead of a box
    const btn = `[...document.querySelectorAll('#smtQuoteRef label,#smtQuoteRef span,#smtQuoteRef div,#smtQuoteRef button')].filter(x=>x.offsetParent&&x.children.length<=2&&x.innerText&&x.innerText.trim()===${JSON.stringify(String(c.pcbaQty))}).pop()`;
    if (!await realClick(b, btn)) await die(`no PCBA qty box or button for ${c.pcbaQty}`); await pause(3500);
    const sel = await b.ev(`(()=>{const e=${btn}; const blue=x=>/rgb\\(\\s*(0|2\\d|3\\d|4\\d|5\\d)\\s*,\\s*\\d+\\s*,\\s*2[0-9]{2}/.test(getComputedStyle(x).color+getComputedStyle(x).borderColor); return !!e&&(blue(e)||blue(e.parentElement))})()`);
    console.log('pcbaQty button', c.pcbaQty, sel ? 'selected' : 'NOT SELECTED');
    if (!sel) await die(`PCBA qty button ${c.pcbaQty} did not take`);
  } else {
  await realClick(b, box); await pause(1200);
  const want = JSON.stringify(String(c.pcbaQty));
  if (await b.ev(`${box}.readOnly`)) await realClick(b, `[...document.querySelectorAll('.el-select-dropdown__item,.el-select-dropdown li')].filter(x=>x.offsetParent&&x.innerText.trim()===${want}).pop()`);
  else { await b.ev(`${box}.select()`); await b.cdp('Input.insertText', {text: String(c.pcbaQty)}); await b.ev(`${box}.blur()`); }
  await pause(3500);
  const got = await b.ev(`${box}.value`); console.log('pcbaQty', got);
  if (String(got) !== String(c.pcbaQty)) await die(`PCBA qty stayed ${got}, wanted ${c.pcbaQty}`); } }
await dump('smt');
console.log('summary', await b.ev(`document.querySelector('#smtQuoteRef').innerText.replace(/\\n+/g,' | ').slice(0,500)`));
const next = () => realClick(b, `[...document.querySelectorAll('button')].filter(x=>x.offsetParent).find(x=>/^\\s*(NEXT|Next|Confirm)/.test(x.innerText))`);
console.log('next', await next()); await sleep(15000); await dump('afterNext1');
console.log('msg', await b.ev(`[...document.querySelectorAll('.el-message,.el-notification,.el-message-box,.el-dialog')].filter(e=>e.offsetParent).map(e=>e.innerText.replace(/\\n+/g,' | ').slice(0,500)).join(' ## ')`));
if (await b.ev(`document.querySelectorAll('input[type=file]').length`) < 2) { console.log('next2', await next()); await sleep(8000); }
if (await b.ev(`document.querySelectorAll('input[type=file]').length`) < 2) await die('no BOM/CPL inputs');
await upload(b, 'input[type=file]', `${c.dir}/${c.bom}`, 0); await pause(4000);
await upload(b, 'input[type=file]', `${c.dir}/${c.cpl}`, 1); await pause(4000);
console.log('process', await realClick(b, `[...document.querySelectorAll('button')].find(x=>/Process BOM/i.test(x.innerText))`));
await sleep(25000); await dump('bom');
console.log('msg', await b.ev(`[...document.querySelectorAll('.el-message,.el-notification,.el-message-box,.el-dialog')].filter(e=>e.offsetParent).map(e=>e.innerText.replace(/\\n+/g,' | ').slice(0,500)).join(' ## ')`));
console.log('buttons', await b.ev(`[...document.querySelectorAll('button,.el-button')].filter(e=>e.offsetParent).map(e=>e.innerText.trim()).join(' ## ')`));
if (rec) { await b.ev(`window.scrollTo(0,600)`); await sleep(1500); await b.ev(`window.scrollTo(0,1400)`); await sleep(1500); }
const pa = process.argv.indexOf('--probe-all');
if (pa > 0) { // one line per BOM row whose text holds any of these comma-separated words, then exit
  for (const w of process.argv[pa + 1].split(',')) console.log(w, await b.ev(`[...document.querySelectorAll('tr')].filter(r=>r.offsetParent&&r.innerText.includes(${JSON.stringify(w)})).map(r=>r.innerText.replace(/\\s*\\n+\\s*/g,' | ')+' CHECK='+[...r.querySelectorAll('input[type=checkbox],.el-checkbox__input')].map(i=>i.className+(i.disabled?' disabled':'')).join(';')).join(' ## ')`));
  await b.shot(`${outDir}/probe-all.png`); await b.close(); process.exit(0); }
const pi = process.argv.indexOf('--probe');
if (pi > 0) { const des = process.argv[pi + 1];   // show one BOM row and its part search, then stop
  const row = `[...document.querySelectorAll('tr')].filter(x=>x.offsetParent).find(x=>x.children[0]&&x.children[0].innerText.split(',').includes(${JSON.stringify(des)}))`;
  console.log('row', await b.ev(`${row}.innerText.replace(/\\n+/g,' | ')`));
  console.log('rowhtml', await b.ev(`${row}.outerHTML.replace(/<svg.*?<\\/svg>/g,'').slice(0,3000)`));
  await b.ev(`${row}.scrollIntoView({block:'center'})`); await sleep(1500); await b.shot(`${outDir}/probe-row.png`);
  console.log('search', await realClick(b, `${row}.querySelector('img,svg,i,[class*=search]')`)); await sleep(5000); await b.shot(`${outDir}/probe-search.png`);
  console.log('dialog', await b.ev(`[...document.querySelectorAll('.el-dialog,.el-drawer')].filter(e=>e.offsetParent).map(e=>e.innerText.replace(/\\n+/g,' | ').slice(0,1500)).join(' ## ')`));
  await b.close(); process.exit(0); }
console.log('next3', await next()); await sleep(6000);
// JLC asks before it drops parts it can't supply (a row it can't assemble shows qty 0 and an unticked, disabled Select box, with no word saying why). Only say "Do not place" for the rows the config names (c.dnp: ["U15,U16"]); any other shortfall stops the run.
if (await b.ev(`[...document.querySelectorAll('.el-dialog,.el-message-box')].some(d=>d.offsetParent&&/unselected parts/.test(d.innerText))`)) {
  const short = JSON.parse(await b.ev(`JSON.stringify([...document.querySelectorAll('tr')].filter(r=>r.offsetParent&&r.closest('tbody')&&(/shortfall|Unselected|No part/i.test(r.innerText)||[...r.querySelectorAll('.el-checkbox__input')].some(i=>!/is-checked/.test(i.className)))).map(r=>r.children[0].innerText.trim()+r.children[1].innerText.trim()))`));
  console.log('unselected rows', short.join(' ; '));
  const extra = short.filter(x => !(c.dnp || []).includes(x)); if (extra.length || !short.length) await die('parts JLC would drop, not named in dnp: ' + (extra.join(' ; ') || '(none listed)'));
  console.log('do not place', await realClick(b, `[...document.querySelectorAll('.el-dialog button,.el-message-box button')].filter(x=>x.offsetParent&&x.innerText.trim()==='Do not place').pop()`)); }
await sleep(14000); await b.ev('window.scrollTo(0,0)'); await sleep(500); await dump('place');
console.log('msg', await b.ev(`[...document.querySelectorAll('.el-message,.el-notification,.el-message-box,.el-dialog')].filter(e=>e.offsetParent).map(e=>e.innerText.replace(/\\n+/g,' | ').slice(0,500)).join(' ## ')`));
console.log('next4', await next()); await sleep(25000); await dump('quote');
if (await pageCountry(b) !== shipTo.code) await die(`the quote is for ${await pageCountry(b) || '?'}, not the ship-to ${shipTo.code}`);
console.log('quote ship-to', shipTo.code, shipTo.name);
console.log('url', await b.ev('location.href'));
if (nosave) { if (rec) console.log(await rec.stop()); await b.close(); process.exit(0); }
const descIn = `[...document.querySelectorAll('.el-cascader input.el-input__inner')].find(x=>x.offsetParent)`;
const desc = c.desc || ['Audio and Video Appliance', 'Audio Amplifiers'];
if (!await realClick(b, descIn)) await die('no product description box'); await pause(2000);
for (const l of desc) { const node = `[...document.querySelectorAll('.el-cascader-node')].find(x=>x.getBoundingClientRect().width>0&&x.innerText.trim().startsWith(${JSON.stringify(l)}))`;
  if (!await realClick(b, node)) { console.log('nodes', await b.ev(`[...document.querySelectorAll('.el-cascader-node')].map(x=>x.innerText.trim()).join(' | ')`)); await die('no description option ' + l); } await pause(1500); }
console.log('description', await b.ev(`${descIn}.value`));
const squash = t => t.replace(/\s+/g, ' ');   // JLC writes some entries with a double space ("DIY  - HS Code")
if (!squash(await b.ev(`${descIn}.value`)).includes(squash(desc[desc.length - 1]))) await die('product description did not stick');
// An open description list covers SAVE TO CART, and a click there picks a list entry instead of saving. Only click once the button itself is on top.
const saveBtn = `document.querySelector('button.save-to-cart')`;
const onTop = () => b.ev(`(()=>{const e=${saveBtn}; if(!e) return false; e.scrollIntoView({block:'center'}); const r=e.getBoundingClientRect(); const t=document.elementFromPoint(r.x+r.width/2,r.y+r.height/2); return !!t&&e.contains(t)})()`);
await sleep(1000); if (!await onTop()) { await b.ev(`document.body.click()`); await sleep(1500); }
if (!await onTop()) await die('something still covers SAVE TO CART');
const urlBefore = await b.ev('location.href');
console.log('save', await realClick(b, saveBtn));
// JLC stops the save for parts it must bake first (it names them and the cost); the only way forward is its Confirm, and the cost lands on the item.
for (let i = 0; i < 30 && (await b.ev('location.href')) === urlBefore; i++) { await sleep(1000);
  const bake = await b.ev(`[...document.querySelectorAll('.el-dialog,.el-message-box')].filter(d=>d.offsetParent&&/Baking Required/.test(d.innerText)).map(d=>d.innerText.replace(/\\s*\\n+\\s*/g,' | ')).join('')`);
  if (bake) { console.log('baking', bake.slice(0, 300)); await pause(1500); await realClick(b, `[...document.querySelectorAll('.el-dialog button,.el-message-box button')].filter(x=>x.offsetParent&&x.innerText.trim()==='Confirm').pop()`); await sleep(2500); if ((await b.ev('location.href')) === urlBefore) console.log('save again', await realClick(b, saveBtn)); } }
console.log('after save', await b.ev('location.href'));
await sleep(3000); await dump('afterSave');
console.log('msg', await b.ev(`[...document.querySelectorAll('.el-message,.el-notification,.el-message-box,.el-dialog')].filter(e=>e.offsetParent).map(e=>e.innerText.replace(/\\n+/g,' | ').slice(0,400)).join(' ## ')`));
await b.goto('https://cart.jlcpcb.com/shopcart/cart', 9000); await dump('cart'); await sleep(2000);
if (rec) console.log(await rec.stop());
await b.close(); process.exit(0);
