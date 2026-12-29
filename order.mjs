// order.mjs - any board into the JLC cart, driven by a JSON config. Never opens checkout, never pays.
// Usage: node order.mjs CONFIG.json [--ship-to 'Germany (Bavaria)'] [--nosave] [--record out.mp4] [--probe DESIGNATOR] [--probe-all WORD,WORD]
// Config: {dir, shipTo, gerber, bom, cpl, qty, pcbaQty, type, side, finish, inner, via, minVia, picks:[[row label, option]], stackup, remark, dnp:[row designators JLC may drop], tick:[designators whose special fee is accepted], agree:[[words of a question the shop asks, the whole sentence at its box]], desc:[l1,l2]}. All paths relative to dir.
// shipTo (or --ship-to) is the intake's ship-to line; only its country goes into the quote. With none the run stops before Chrome and exits 2 with ASK.
import fs from 'node:fs';
import {signedIn, upload, sleep, realClick, record} from './lib.mjs';
import {resolveShipTo, setCountry, pageCountry} from './shipto.mjs'; import {signedInUrl} from './signed.mjs';
import {PCB, LIB, choice, taken, middle, layupDialog, besides, THICKNESS, smallDifference, TOTAL} from './form.mjs';
import {ROWS, PLACED, bomParts, namesIn, compare, allPlaced, misplaced} from './parts.mjs';
const c = JSON.parse(fs.readFileSync(process.argv[2], 'utf8'));
const nosave = process.argv.includes('--nosave');
// A name or a flag this script doesn't know would be dropped without a word: the board would be made another way than its config says, and "--no-save" would save.
const KNOWN = ['dir', 'shipTo', 'gerber', 'bom', 'cpl', 'qty', 'pcbaQty', 'type', 'side', 'finish', 'inner', 'via', 'minVia', 'picks', 'stackup', 'remark', 'dnp', 'tick', 'agree', 'desc'], WITH = ['--ship-to', '--record', '--probe', '--probe-all'];
const strange = Object.keys(c).filter(k => !KNOWN.includes(k)), flags = process.argv.slice(3).filter((a, i, l) => a !== '--nosave' && !WITH.includes(a) && !WITH.includes(l[i - 1]));
if (strange.length) { console.log(`STOP config: no such name here: ${strange.join(', ')}. The names it knows: ${KNOWN.join(', ')}. Any other row of the form goes in picks, by its label.`); process.exit(1); }
if (flags.length) { console.log(`STOP no such option here: ${flags.join(' ')}. The ones it knows: --nosave ${WITH.join(' ')}`); process.exit(1); }
const si = process.argv.indexOf('--ship-to');
let shipTo; try { shipTo = resolveShipTo(si > 0 ? process.argv[si + 1] : c.shipTo); } catch (e) { if (!e.ask) throw e; console.log('ASK', e.message); process.exit(2); }
if ((c.remark || '').length > 200) { console.log(`STOP PCB Remark: the shop's box holds 200 characters and this note has ${c.remark.length}. Shorten it.`); process.exit(1); }   // core/cartpack.py has the same limit for order cards
if (c.agree && !(Array.isArray(c.agree) && c.agree.every(a => Array.isArray(a) && a.length === 2 && a.every(x => typeof x === 'string' && x.trim())))) { console.log('STOP agree: write it as pairs, [["RP2350", "I have read the design guide."]]'); process.exit(1); }
if (!nosave && !(Array.isArray(c.desc) && c.desc.length)) { console.log('STOP desc: a run that saves needs what the product is, for customs, in the words of the shop\'s own list: ["Research", "DIY - HS Code 902300"]'); process.exit(1); }
// The parts that may be left out, and what the BOM asks for (parts.mjs). A BOM that can't be read, or a part it names no one number for, stops here: the shop's table could not be held against it.
const may = new Set((c.dnp || []).flatMap(namesIn)); let offered; try { offered = bomParts(fs.readFileSync(`${c.dir}/${c.bom}`, 'utf8')); } catch (e) { console.log('STOP bom:', e.message); process.exit(1); }
if (!offered.size) { console.log('STOP bom: it has no column of designators this can read (it reads a CSV)'); process.exit(1); }
const vague = [...offered].filter(([d, no]) => no === '?' && !may.has(d)).map(([d]) => d || 'a row without a designator');
if (vague.length) { console.log(`STOP bom: which part goes on ${vague.join(', ')} can't be told: more than one number or row, a number not written like C25744, or marked as not fitted. Correct the BOM, or name it in dnp.`); process.exit(1); }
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
const found = await b.ev(`document.body.innerText.match(/Detected \\d+ layer[^\\n]*/)[0]`), layers = found.match(/\d+/)[0]; console.log(found);
if (await realClick(b, `[...document.querySelectorAll('button,div,span')].filter(x=>x.offsetParent&&x.children.length===0&&x.innerText&&x.innerText.trim()==='Reject All').pop()`)) { console.log('cookie notice: Reject All'); await sleep(1500); }   // it covers option rows and takes their clicks
await sleep(8000);
// ---- the form. Each choice is pressed, then looked at, and all of them are looked at again at the end. One that isn't there, is greyed out or doesn't show as taken stops the run.
const q = JSON.stringify, ev = js => b.ev(`(()=>{${LIB} return (${js})})()`), SMT = `(document.querySelector('#smtQuoteRef')||document.createElement('i'))`;
const until = async (js, tries = 40) => { for (let i = 0; ; i++) { const v = await ev(js); if (v || i >= tries) return v; await sleep(250); } };
const still = async js => { for (let i = 0, n = 0, was; i < 80; i++) { const v = await ev(js); n = v && v === was ? n + 1 : 0; was = v; if (n >= 8) return v; await sleep(250); } };   // what `js` gives once it has been the same for 2 s
const mouse = (type, x, y) => b.cdp('Input.dispatchMouseEvent', {type, x, y, button: type === 'mouseMoved' ? 'none' : 'left', clickCount: type === 'mouseMoved' ? 0 : 1});
const away = async () => { await mouse('mouseMoved', 1, 1); await sleep(100); };   // a colour that is only there under the mouse is no choice
const made = []; let step = '';   // made: every choice so far, as [its name, what must be true in the page]
const press = async (js, must = true) => {
  for (let i = 0; i < 60; i++) { const p = await ev(middle(js)); if (!p) { await sleep(250); continue; }
    await mouse('mouseMoved', ...p); await sleep(120); const now = await ev(middle(js));
    if (now && Math.abs(now[0] - p[0]) < 1 && Math.abs(now[1] - p[1]) < 1) { await mouse('mousePressed', ...now); await mouse('mouseReleased', ...now); await pause(1500); return true; } }
  if (must) await die(`${step}: ${await ev(`(()=>{const a=${js}; return !a.length?'not on the page':a.length>1?a.length+' choices fit: '+a.map(T).join(' / '):off(a[0])?'greyed out for these board specs (try another Surface Finish or board option)':'something covers it: '+dialogs().map(T).join(' / ').slice(0,300)})()`)}`);
  return false; };
const holds = async js => { await away(); if (!await until(js)) await die(`${step}: pressed, but the form does not show it as taken`); made.push([step, js]); console.log('took', step); };
// The row by its whole label, the choice by its whole name; if no choice has that name, the one that starts with it.
const pick = async (label, names, inside = PCB, loose = true) => { step = `${label} = ${names[0]}`; const js = choice(label, names, inside, loose); await press(js); await holds(taken(js)); };
if (!await until(`!!document.querySelector('.home-orderadd-pcb')`)) await die('the board half of the form is not where form.mjs looks for it (.home-orderadd-pcb)');
if (c.qty) { step = `PCB Qty = ${c.qty}`; await press(`all('.qtySelect')`); await press(`all('.qty-select-list li').filter(e=>T(e)===${q(String(c.qty))})`);
  await holds(`all('.qtySelect').some(e=>[T(e),e.value,...all('input',e).map(i=>i.value)].includes(${q(String(c.qty))}))`); }
// picks: any other row of the form, by its label: [["Gold Fingers", "Yes"]]. The thickness and the outer copper go before the layup, because changing them clears it.
const first = ['PCB Thickness', 'Outer Copper Weight'], picks = c.picks || [];
for (const [label, opt] of picks) if (first.includes(label)) await pick(label, [opt]);
// The form usually opens at 1.6 mm. The config names any other thickness, so a form that opens at one nobody named stops the run.
const thick = parseFloat(picks.find(([label]) => label === 'PCB Thickness')?.[1] ?? 1.6); step = `PCB Thickness = ${thick}mm`;
await away(); if (!await until(`${THICKNESS}===${thick}`)) await die(`PCB Thickness: the form is set to ${await ev(THICKNESS) ?? '?'} mm, not ${thick} mm. Another thickness goes in picks: ["PCB Thickness", "0.8mm"]`);
made.push([step, `${THICKNESS}===${thick}`]);
if (c.finish) await pick('Surface Finish', [c.finish]);
if (c.inner) await pick('Inner Copper Weight', [c.inner]);
if (c.stackup) { await pick('Specify Stackup', ['Yes']); step = `Layer Stackup = ${c.stackup}`;
  // Yes offers the layups in a dialog for some boards and in a row of the form for others. After the dialog the form shows the layup's name.
  const LAY = layupDialog(layers), asks = besides(LAY), own = `${LAY}.flatMap(d=>leaf(${q(c.stackup)},d))`, inRow = choice('Layer Stackup', [c.stackup]), ROW = `row('Layer Stackup',${PCB})`;
  const at = await still(`${LAY}.length===1?'dialog':dialogs().length?'':${ROW}?'row':''`); await dump('stackup');
  if (!at) await die(`${step}: the form offers no layups (run/stackup.png)`);
  await press(at === 'dialog' ? own : inRow);
  if (at === 'dialog') { await away(); if (!await until(`${own}.length===1&&dark(${own}[0])`)) await die(`${step}: pressed, but the dialog does not show it as taken`);
    await press(`buttons('Confirm','Layer Stackup')`); }
  const shown = at === 'dialog' ? `(${ROW}?${taken(inRow)}:leaf(${q(c.stackup)},${PCB}).length===1)` : taken(inRow);
  await away(); const then = await still(`${asks}.length?'asks':!${LAY}.length&&${shown}?'taken':''`); if (then) await dump('stackup-' + then);
  if (then === 'asks') {   // the shop asks when a layup comes out thicker or thinner than the form says; Yes keeps it, and is right for a small difference only
    const text = await ev(`${asks}.map(T).join(' ')`), mm = await ev(THICKNESS); console.log('stackup reminder:', text.slice(0, 300));
    if (!mm || !smallDifference(text, mm)) await die(`${step}: the form is set to ${mm || '?'} mm and the shop asks: ${text.slice(0, 300)}`);
    await press(`buttons('Yes','thickness')`); if (!await until('!dialogs().length')) await die(`${step}: answered Yes, but a dialog is still open: ${await ev(`dialogs().map(T).join(' / ').slice(0,300)`)}`); }
  else if (await ev(`${LAY}.length`)) await die(`${step}: its dialog did not close`);
  await holds(shown); }
if (c.via) await pick('Via Covering', [c.via]);
if (c.minVia) await pick('Min via hole size/diameter', [c.minVia]);
for (const [label, opt] of picks) if (!first.includes(label)) await pick(label, [opt]);
await dump('form');
const open = `leaf('PCBA Type',${SMT}).length===1`; step = 'PCB Assembly';
for (let k = 0; k < 4 && !await ev(open); k++) { await press(`all('#smtQuoteRef .switch-btn').slice(0,1)`); await until(open, 24); }
if (!await ev(open)) await die('PCB Assembly did not open');
await pick('PCBA Type', [c.type || 'Standard'], SMT, false);   // the wrong type here would come back as another quote, so it has to show as taken
if (c.side) await pick('Assembly Side', [c.side, c.side + ' Side', c.side + ' Sides'], SMT, false);   // Standard shows "Top", Economic "Top Side", both: "Both Sides"
if (c.pcbaQty) { const n = String(c.pcbaQty); step = `PCBA Qty = ${n}`;
  const box = `(()=>{let e=leaf('PCBA Qty',${SMT})[0]; for(let i=0;i<6&&e;i++,e=e.parentElement){const a=all('input',e).filter(x=>!/radio|checkbox/.test(x.type)); if(a.length) return a.slice(0,1)} return []})()`;
  if (!await ev(`${box}.length`)) await pick('PCBA Qty', [n], SMT, false);   // Economic offers the numbers as buttons (5, 2) instead of a box
  else { await press(box);
    if (await ev(`${box}[0].readOnly`)) await press(`all('.el-select-dropdown__item').filter(e=>T(e)===${q(n)})`);
    else { await ev(`${box}[0].select()`); await b.cdp('Input.insertText', {text: n}); await ev(`${box}[0].blur()`); await pause(1500); }
    await holds(`${box}[0]?.value===${q(n)}`); } }
if (c.remark) { step = 'PCB Remark';   // last, so no other choice can undo it. It sits under Advanced Options, which starts closed; its pencil opens a box in the form
  const pen = `leaf('PCB Remark',${PCB}).flatMap(e=>all('img',e.parentElement))`, box = `all('textarea',${PCB}).filter(e=>!e.closest('#smtQuoteRef'))`;
  if (!await ev(`${pen}.length`)) await press(`all('.collapse-options__title',${PCB}).filter(e=>/^Advanced Options/.test(T(e))&&!e.closest('#smtQuoteRef')).slice(-1)`);
  if (!await ev(`${box}.length`)) await press(pen);
  await press(box); await ev(`${box}[0].select()`); await b.cdp('Input.insertText', {text: c.remark}); await ev(`${box}[0].blur()`); await pause(1500);
  await holds(`${box}[0]?.value===${q(c.remark)}`); }
await dump('smt'); console.log('summary', await b.ev(`document.querySelector('#smtQuoteRef').innerText.replace(/\\n+/g,' | ').slice(0,500)`));
await away(); const lost = []; for (const [what, js] of made) if (!await ev(js)) lost.push(what);   // a later choice can undo an earlier one
if (lost.length) await die(`no longer taken at the end of the form: ${lost.join('; ')}`);
console.log(`form: all ${made.length} choices hold`);
// The page's own NEXT: the one button with that whole name, outside any dialog. "NEXT WORKING DAY" and a dialog's Confirm are other buttons.
const NEXT = `buttons('NEXT',null)`, next = async (must = true) => { step = 'NEXT'; const n = await ev(`${NEXT}.length`); if (n > 1) await die(`${n} NEXT buttons on one page`); return (must || n > 0) && press(NEXT, must); };
console.log('next', await next()); await sleep(15000); await dump('afterNext1');
console.log('msg', await b.ev(`[...document.querySelectorAll('.el-message,.el-notification,.el-message-box,.el-dialog')].filter(e=>e.offsetParent).map(e=>e.innerText.replace(/\\n+/g,' | ').slice(0,500)).join(' ## ')`));
// a big board's preview page can still be loading when the second NEXT lands, so press it again until the BOM/CPL page is there (up to about 2 min)
for (let i = 0; i < 8 && await b.ev(`document.querySelectorAll('input[type=file]').length`) < 2; i++) { console.log('next2', await next(false)); await sleep(8000 + i * 2000); }
if (await b.ev(`document.querySelectorAll('input[type=file]').length`) < 2) await die('no BOM/CPL inputs');
await upload(b, 'input[type=file]', `${c.dir}/${c.bom}`, 0); await pause(4000);
await upload(b, 'input[type=file]', `${c.dir}/${c.cpl}`, 1); await pause(4000);
console.log('process', await realClick(b, `[...document.querySelectorAll('button')].find(x=>/Process BOM/i.test(x.innerText))`));
await sleep(25000); await dump('bom');
console.log('msg', await b.ev(`[...document.querySelectorAll('.el-message,.el-notification,.el-message-box,.el-dialog')].filter(e=>e.offsetParent).map(e=>e.innerText.replace(/\\n+/g,' | ').slice(0,500)).join(' ## ')`));
console.log('buttons', await b.ev(`[...document.querySelectorAll('button,.el-button')].filter(e=>e.offsetParent).map(e=>e.innerText.trim()).join(' ## ')`));
if (rec) { await b.ev(`window.scrollTo(0,600)`); await sleep(1500); await b.ev(`window.scrollTo(0,1400)`); await sleep(1500); }
// JLC's table of parts, read by its headings. A board with parts on both sides has a second designator column, so counting cells finds the wrong one on one kind of board or the other.
const TABLE = `const T=e=>e.innerText.replace(/\\s+/g,' ').trim(),col=re=>[...new Set([...document.querySelectorAll('th')].filter(h=>h.offsetParent&&re.test(T(h))).map(h=>h.cellIndex))],who=col(/^((Top|Bottom) )?Designator$/),qty=col(/^Qty$/),rows=[...document.querySelectorAll('tbody tr')].filter(r=>r.offsetParent),names=r=>who.flatMap(i=>(r.children[i]?.innerText||'').split(',')).map(s=>s.trim()).filter(Boolean);`;
const table = js => `(()=>{${TABLE} return (${js})})()`, partRow = des => table(`rows.find(r=>names(r).includes(${JSON.stringify(des)}))`);
const pa = process.argv.indexOf('--probe-all');
if (pa > 0) { // one line per BOM row whose text holds any of these comma-separated words, then exit
  for (const w of process.argv[pa + 1].split(',')) console.log(w, await b.ev(`[...document.querySelectorAll('tr')].filter(r=>r.offsetParent&&r.innerText.includes(${JSON.stringify(w)})).map(r=>r.innerText.replace(/\\s*\\n+\\s*/g,' | ')+' CHECK='+[...r.querySelectorAll('input[type=checkbox],.el-checkbox__input')].map(i=>i.className+(i.disabled?' disabled':'')).join(';')).join(' ## ')`));
  await b.shot(`${outDir}/probe-all.png`); await b.close(); process.exit(0); }
const pi = process.argv.indexOf('--probe');
if (pi > 0) { const des = process.argv[pi + 1];   // show one BOM row and its part search, then stop
  const row = partRow(des); if (!await b.ev(`!!${row}`)) await die(`no row for ${des}`);
  console.log('row', await b.ev(`${row}.innerText.replace(/\\n+/g,' | ')`));
  console.log('rowhtml', await b.ev(`${row}.outerHTML.replace(/<svg.*?<\\/svg>/g,'').slice(0,3000)`));
  await b.ev(`${row}.scrollIntoView({block:'center'})`); await sleep(1500); await b.shot(`${outDir}/probe-row.png`);
  console.log('search', await realClick(b, `${row}.querySelector('img,svg,i,[class*=search]')`)); await sleep(5000); await b.shot(`${outDir}/probe-search.png`);
  console.log('dialog', await b.ev(`[...document.querySelectorAll('.el-dialog,.el-drawer')].filter(e=>e.offsetParent).map(e=>e.innerText.replace(/\\n+/g,' | ').slice(0,1500)).join(' ## ')`));
  await b.close(); process.exit(0); }
// JLC leaves a part it calls difficult at qty 0 with an unticked box until someone accepts its special fee (a few cents each). Rows named in c.tick (["J1101"]) get ticked here; a tick that doesn't hold, or a qty still 0, stops the run.
for (const des of c.tick || []) {
  const row = partRow(des), on = `!!${row}?.querySelector('.is-checked')`;
  await b.ev(`${row}?.scrollIntoView({block:'center'})`); await sleep(1200);
  const note = await b.ev(`[...(${row}?.querySelectorAll('[role=tooltip]')||[])].map(e=>e.textContent.trim()).filter(x=>/fee|difficult/i.test(x)).join(' / ')`);
  if (!await b.ev(on)) await realClick(b, `${row}?.querySelector('.el-checkbox__inner,.el-checkbox,input[type=checkbox]')`); await sleep(3000);   // a press on a ticked box takes the tick away
  const now = await b.ev(table(`(r=>!r?'no row':(${on}?'ticked':'unticked')+(qty.length===1?' qty '+T(r.children[qty[0]]):', but the table has no Qty column'))(${row})`));
  console.log('tick', des, now, note || ''); if (!/^ticked qty [1-9]/.test(now)) await die(`could not tick ${des}: ${now}`);
}
// What the shop matched is held against the BOM before anything else is pressed (parts.mjs): a part swapped, missing, there twice or without a match stops the run. So does an unticked row, unless c.dnp names it:
// the shop would drop that part. c.dnp says which parts may be left out, so one of them that is ticked stays in. The rows can come in after their headings, so the table gets a while to fill.
const unnamed = l => l.filter(n => !n || namesIn(n).some(d => !may.has(d)));
const off = l => l.filter(r => r.ticks.includes(false) || !r.ticks.length && namesIn(r.names).length).map(r => namesIn(r.names).join(','));   // a row with neither a name nor a box is a heading
let rows, wrong, drops; for (let i = 0, was; i < 40; i++, was = rows) { rows = await ev(ROWS); const on = new Set(rows.filter(r => r.ticks[0]).flatMap(r => namesIn(r.names)));
  drops = off(rows); wrong = compare(rows, offered, [...may, ...drops].filter(d => !d.split(',').some(x => on.has(x)))).wrong; if (!wrong.length && JSON.stringify(rows) === JSON.stringify(was)) break; await sleep(1000); }
if (wrong.length) await die(`not the parts the BOM asks for: ${wrong.join('; ')}`);
if (unnamed(drops).length) await die(`parts JLC would drop, not named in dnp: ${unnamed(drops).map(n => n || '(a row without a designator)').join(' ; ')}`);
console.log('parts as in the BOM; without a number there, so nobody compared them:', rows.filter(r => r.ticks[0]).flatMap(r => { const l = namesIn(r.names).filter(d => offered.get(d) === ''); return l.length ? [`${l.join(',')} (${r.match.join(' ')})`] : []; }).join('; ') || 'none');
const stays = rows.filter(r => r.ticks[0]).flatMap(r => namesIn(r.names)).filter(d => may.has(d)); if (stays.length) console.log('named in dnp, but JLC has them and places them:', stays.join(' '));
// The parts page is left once it is gone or the shop asks something; either can take a while.
const PARTS = `leaf('Review Matched Parts').length===1`, leave = async name => { console.log(name, await next()); await until(`!${PARTS}||dialogs().length`, 80); await sleep(6000); };
await leave('next3');
// For some chips the shop asks about the design first, with one box to tick and a Confirm: "you are using the RP2350 chip ...", "I have read the design guide." c.agree names each question whose sentence
// is true of this board. Only a run that saves nothing answers it: a config outlives the board it was written for, and what is in the cart gets ordered. A question it doesn't name stays open, and the run stops on it below.
const agrees = async () => { for (const [about, words] of c.agree || []) {
  const own = `dialogs().filter((d,i,a)=>a.length===1&&T(d).includes(${q(about)})&&leaf(${q(words)},d).length===1&&buttons('Confirm',${q(words)}).length===1)`; if (!await ev(`${own}.length`)) continue;
  step = `the shop asks about ${about}, "${words}"`; if (!nosave) await die(`${step}: only a --nosave run answers that`);
  fs.writeFileSync(`${outDir}/asks.html`, await ev(`${own}[0].outerHTML`)); await b.shot(`${outDir}/asks.png`);
  const on = `${own}.some(d=>[...d.querySelectorAll('.is-checked,input[type=checkbox]')].some(e=>e.checked||e.matches('.is-checked')))`;
  if (!await ev(on)) await press(`${own}.flatMap(d=>(a=>a.length?a:all('input[type=checkbox]',d))(all('.el-checkbox__inner',d)))`);
  if (!await until(on)) await die(`${step}: pressed, but the box does not show as ticked`);
  await press(`buttons('Confirm',${q(words)})`); if (!await until(`!${own}.length`)) await die(`${step}: confirmed, but the question is still open`);
  console.log('agreed', about, '|', words); await until(`!${PARTS}||dialogs().length`, 80); if (await ev(`${PARTS}&&!dialogs().length`)) await leave('next3 again');
  return; } };
await agrees();
// JLC asks before it drops parts it can't supply (a row it can't assemble shows qty 0 and an unticked, disabled Select box, with no word saying why). Only say "Do not place" for the rows the config names (c.dnp: ["U15,U16"]); any other shortfall stops the run.
if (await b.ev(`[...document.querySelectorAll('.el-dialog,.el-message-box')].some(d=>d.offsetParent&&/unselected parts/.test(d.innerText))`)) {
  const short = JSON.parse(await b.ev(table(`JSON.stringify(rows.filter(r=>/shortfall|Unselected|No part/i.test(r.innerText)||[...r.querySelectorAll('.el-checkbox__input')].some(i=>!/is-checked/.test(i.className))).map(r=>names(r).join(',')))`)));
  console.log('unselected rows', short.join(' ; '));
  const extra = unnamed(short); if (extra.length || !short.length) await die('parts JLC would drop, not named in dnp: ' + (extra.join(' ; ') || '(none listed)'));
  console.log('do not place', await realClick(b, `[...document.querySelectorAll('.el-dialog button,.el-message-box button')].filter(x=>x.offsetParent&&x.innerText.trim()==='Do not place').pop()`)); await sleep(6000); await agrees(); }
await sleep(14000);
// Over the drawing the shop may lay a note whose only button is the X. One is known: it has yet to draw a part (28 Dec 2026). That one asks nothing and costs a day, so it is printed, kept as a
// picture and closed, because it lies on NEXT. Any other text stops the run: it can say that a part was swapped, or costs more. One with a box, a tick, a link or another button is a question, and the run stops on it below.
const DRAWN = /^Footprints and models of C\d+(?:[ ,;]+C\d+)* will be completed after the order paid\. Note: The preview shown by the placeholder, for reference only\. Note: The PCBA build time adds one more day to design the footprints and models\.$/;
for (let n = 1; n <= 5; n++) {
  const X = `.el-dialog__headerbtn,.el-message-box__headerbtn`, own = `dialogs().filter((d,i,a)=>a.length===1&&T(d)&&all(${q(X)},d).length===1&&!all('button,.el-button,[role=button],input,textarea,select,a,.el-checkbox,.el-radio',d).some(e=>!e.matches(${q(X)})))`;
  if (!await ev(`${own}.length`)) break;
  const said = await ev(`T(${own}[0])`), words = said.replace(/^× | ×$/g, ''); step = `the shop's note "${words.slice(0, 200)}"`; await b.shot(`${outDir}/note-${n}.png`);
  if (!DRAWN.test(words)) await die(`the shop says something new over the drawing: "${words.slice(0, 600)}"`);
  await press(`${own}.flatMap(d=>all(${q(X)},d))`); if (!await until(`!${own}.some(d=>T(d)===${q(said)})`)) await die(`${step}: closed, but it is still open`);
  console.log('note', words); await sleep(1000); }
// A question nobody answered is still open now, and the run stops here with its words. Behind it may still lie the parts page, whose table reads like the drawing's list, and on the drawing it keeps the other side out of reach.
const says = () => ev(`dialogs().map(T).join(' ## ')`); if (await says() && !await until(middle(NEXT))) await die(`NEXT: something covers it: ${(await says()).slice(0, 600)}`);
if (await ev(PARTS)) await die(`NEXT: pressed, but the shop still shows its page of matched parts${await says() ? `, and says: "${(await says()).slice(0, 600)}"` : ''}`);
await b.ev('window.scrollTo(0,0)'); await sleep(500); await dump('place');
// What the drawing lists is held against the parts page before it (parts.mjs), one side at a time; the back is also kept as two pictures. Looking changes nothing in the order.
const view = async side => { const none = {side: '', list: []};
  if (side) { step = `the ${side} view of the drawing`; if (!await ev(`leaf(${q(side)}).length===1`) || !await press(`leaf(${q(side)})`, false)) return none; }
  await until(`(p=>p.list.length&&${side ? `p.side===${q(side)}` : 'p.side'})(${PLACED})`); const v = JSON.parse(await still(`JSON.stringify(${PLACED})`) || JSON.stringify(none));
  if (side === 'Bottom') { await sleep(10000); await b.shot(`${outDir}/place-bottom.png`); await b.ev('window.scrollTo(0,400)'); await sleep(1500); await b.shot(`${outDir}/place-bottom2.png`); await b.ev('window.scrollTo(0,0)'); await sleep(500); console.log('back view: run/place-bottom.png'); }
  return v; };
const list = await allPlaced(view, /^Both/.test(c.side), rows, may), astray = misplaced(list, rows, may);
if (astray.length) await die(`the drawing does not list the parts as they were matched: ${astray.join('; ')}`);
console.log(`the drawing lists all ${list.flatMap(r => namesIn(r.names)).length} parts as they were matched`);
console.log('msg', await b.ev(`[...document.querySelectorAll('.el-message,.el-notification,.el-message-box,.el-dialog')].filter(e=>e.offsetParent).map(e=>e.innerText.replace(/\\n+/g,' | ').slice(0,500)).join(' ## ')`));
console.log('next4', await next()); await sleep(25000);
// The quote is there once the button that saves it is, with a total that stays the same. Without both nothing was quoted, whatever else the page shows.
let total; for (let i = 0; i < 4 && !total; i++) total = await still(`all('button.save-to-cart').length===1&&${TOTAL}`); await dump('quote');
if (!total) await die(`no quote: ${await ev(`all('button.save-to-cart').length`) ? 'the page shows no total' : 'the page did not get to it'}${await says() ? `, and the shop says: "${(await says()).slice(0, 600)}"` : ''}`);
if (await pageCountry(b) !== shipTo.code) await die(`the quote is for ${await pageCountry(b) || '?'}, not the ship-to ${shipTo.code}`);
console.log('quote ship-to', shipTo.code, shipTo.name);
console.log('total', total); console.log('url', await b.ev('location.href'));
if (nosave && await says()) console.log('the shop also says:', (await says()).slice(0, 600));   // a run that saves stops on it, below
if (nosave) { if (rec) console.log(await rec.stop()); await b.close(); process.exit(0); }
const descIn = `[...document.querySelectorAll('.el-cascader input.el-input__inner')].find(x=>x.offsetParent)`;
if (!await realClick(b, descIn)) await die('no product description box'); await pause(2000);
for (const l of c.desc) { const node = `[...document.querySelectorAll('.el-cascader-node')].find(x=>x.getBoundingClientRect().width>0&&x.innerText.trim().startsWith(${JSON.stringify(l)}))`;
  if (!await realClick(b, node)) { console.log('nodes', await b.ev(`[...document.querySelectorAll('.el-cascader-node')].map(x=>x.innerText.trim()).join(' | ')`)); await die('no description option ' + l); } await pause(1500); }
console.log('description', await b.ev(`${descIn}.value`));
const squash = t => t.replace(/\s+/g, ' ');   // JLC writes some entries with a double space ("DIY  - HS Code")
if (!squash(await b.ev(`${descIn}.value`)).includes(squash(c.desc[c.desc.length - 1]))) await die('product description did not stick');
// An open description list covers SAVE TO CART, and a click there picks a list entry instead of saving. Only click once the button itself is on top.
const saveBtn = `document.querySelector('button.save-to-cart')`;
const onTop = () => b.ev(`(()=>{const e=${saveBtn}; if(!e) return false; e.scrollIntoView({block:'center'}); const r=e.getBoundingClientRect(); const t=document.elementFromPoint(r.x+r.width/2,r.y+r.height/2); return !!t&&e.contains(t)})()`);
// From here the run can put something in the cart. `posts` counts what the page sent there, so that a stop can say whether to look in the cart first.
let posts = 0; b.on(({method, params: p}) => { if (method === 'Network.requestWillBeSent' && p.request.method === 'POST' && /\/addCart(\?|$)/.test(p.request.url)) posts++; }); await b.cdp('Network.enable', {});
const quoteUrl = await b.ev('location.href'), here = async () => await b.ev('location.href') === quoteUrl;
const unsaved = async why => die(`SAVE TO CART: ${why}. ${posts ? 'The order was sent to the cart: look there before you run this again.' : 'Nothing was sent to the cart.'}`);
const news = async () => unsaved(`the shop says something new: "${(await says()).slice(0, 600)}"`);
const save = async () => { await sleep(1000); if (await says()) await news(); if (!await onTop()) { await b.ev(`document.body.click()`); await sleep(1500); } if (!await onTop()) await unsaved('something still covers it'); console.log('save', await realClick(b, saveBtn)); };
await save();
// JLC stops the save for parts it must bake first (it names them and the cost); the only way forward is its Confirm, and the cost lands on the item. It asks that once. Whatever else it asks is not for this script to answer.
for (let i = 0, baked = false; i < 60 && await here(); i++) { await sleep(1000); if (!await says() || !await here()) continue;
  if (baked || !await ev(`dialogs().length===1&&T(dialogs()[0]).includes('Baking Required')`)) await news();
  baked = true; console.log('baking', (await says()).slice(0, 300)); await pause(1500); const sent = posts; step = 'Baking Required'; await press(`buttons('Confirm','Baking Required')`);
  // Its Confirm may save by itself, and the page moves on only once that is done: a second press would put the order in twice. So only when Confirm sent nothing.
  for (let k = 0; k < 10 && posts === sent && await here(); k++) await sleep(1000);
  if (posts === sent && await here()) await save(); }
if (await here()) await unsaved('pressed, but the page did not move on');
console.log('after save', await b.ev('location.href'));
await sleep(3000); await dump('afterSave');
console.log('msg', await b.ev(`[...document.querySelectorAll('.el-message,.el-notification,.el-message-box,.el-dialog')].filter(e=>e.offsetParent).map(e=>e.innerText.replace(/\\n+/g,' | ').slice(0,400)).join(' ## ')`));
await b.goto('https://cart.jlcpcb.com/shopcart/cart', 9000); await dump('cart'); await sleep(2000);
if (rec) console.log(await rec.stop());
await b.close(); process.exit(0);
