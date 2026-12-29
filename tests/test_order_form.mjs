// order.mjs on the stand-in shop, in real Chrome: every choice the config names is in the order that reaches the cart, and a form that does anything else stops the run with nothing in the cart.
// order.mjs runs from a throwaway folder beside a lib.mjs of its own. That one's browser goes through the guard and only knows the stand-in's address, so no run here can reach JLC or a signed-in profile.
import assert from 'node:assert'; import {test, after} from 'node:test'; import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path'; import {spawn} from 'node:child_process'; import {fileURLToPath} from 'node:url';
import {startShop} from './stub_shop.mjs';
const MOD = path.dirname(path.dirname(fileURLToPath(import.meta.url))), T = fs.mkdtempSync(path.join(fs.existsSync('/dev/shm') ? '/dev/shm' : process.env.TMPDIR || os.tmpdir(), 'order-form-')), CODE = `${T}/code`; let n = 0;
after(() => fs.rmSync(T, {recursive: true, force: true, maxRetries: 5}));
fs.mkdirSync(CODE); for (const f of ['order.mjs', 'form.mjs', 'parts.mjs', 'shipto.mjs', 'signed.mjs', 'jlc-countries.json']) fs.copyFileSync(`${MOD}/${f}`, `${CODE}/${f}`);   // copies: node follows a link back to the real lib.mjs
// Waits are a twentieth of the real ones. realClick scrolls at once, because the stand-in's smooth scroll takes longer than that.
fs.writeFileSync(`${CODE}/lib.mjs`, `import {openGuarded} from ${JSON.stringify(MOD + '/cart_guard.mjs')}; import {RULES} from ${JSON.stringify(MOD + '/tests/stub_shop.mjs')};
const {at, chromeArgs, profile} = JSON.parse(process.env.STAND_IN); for (const h of ['cart.jlcpcb.com', 'passport.jlcpcb.com']) if (!/^127\\.0\\.0\\.1:\\d+$/.test(at?.[h])) throw Error('no stand-in for ' + h + ', and the real one is not for tests');
export const sleep = ms => new Promise(r => setTimeout(r, ms / 20)), record = () => null;
export async function signedIn() { const b = await openGuarded({profile, rules: RULES, at, chromeArgs, chrome: process.env.SHOP_CHROME});
  return {...b, goto: async (u, ms = 6000) => { await b.goto(u, ms / 20); for (let i = 0; i < 100 && await b.ev('document.readyState') !== 'complete'; i++) await sleep(1000); }}; }
export async function upload(b, selector, file, nth = 0) { const doc = await b.cdp('DOM.getDocument', {depth: -1}), found = await b.cdp('DOM.querySelectorAll', {nodeId: doc.root.nodeId, selector}); await b.cdp('DOM.setFileInputFiles', {nodeId: found.nodeIds[nth], files: [file]}); }
export async function realClick(b, expr) { const r = await b.ev('(()=>{const e=' + expr + '; if(!e) return null; e.scrollIntoView({block:"center",behavior:"instant"}); const r=e.getBoundingClientRect(); return [r.x+r.width/2, r.y+r.height/2]})()'); if (!r) return false;
  await sleep(400); for (const type of ['mouseMoved', 'mousePressed', 'mouseReleased']) await b.cdp('Input.dispatchMouseEvent', {type, x: r[0], y: r[1], button: 'left', clickCount: 1}); return true; }
`);
const BOM = 'Comment,Designator,Footprint,LCSC Part #\n100nF,"C1,C2",C_0402,C1525\n10k,R1,R_0402,C25744\n', CPL = 'Designator\nC1\n', FOUR = {found: '4 layer board of 50x30'};
async function run({config = {}, args = [], bom = BOM, ...shop} = {}) {
  const s = await startShop(shop), dir = `${T}/${n++}`; fs.mkdirSync(dir); fs.writeFileSync(`${dir}/board.zip`, 'PK-board'); fs.writeFileSync(`${dir}/bom.csv`, bom); fs.writeFileSync(`${dir}/cpl.csv`, CPL);
  fs.writeFileSync(`${dir}/c.json`, JSON.stringify({dir, gerber: 'board.zip', bom: 'bom.csv', cpl: 'cpl.csv', shipTo: 'Canada', qty: 5, pcbaQty: 2, type: 'Economic', side: 'Top', finish: 'ENIG', desc: ['Research', 'DIY - HS Code 902300'], ...config}));
  const ch = spawn(process.execPath, [`${CODE}/order.mjs`, `${dir}/c.json`, ...args], {stdio: ['ignore', 'pipe', 'pipe'], env: {HOME: dir, PATH: process.env.PATH, TMPDIR: dir, ...(process.env.SHOP_CHROME ? {SHOP_CHROME: process.env.SHOP_CHROME} : {}),
    STAND_IN: JSON.stringify({at: s.at, chromeArgs: s.chromeArgs, profile: `${dir}/profile`})}});
  let out = ''; for (const from of [ch.stdout, ch.stderr]) from.on('data', d => { out += d; }); const status = await new Promise(r => ch.once('close', r)); s.close();
  assert.deepEqual(s.hits.filter(h => /pay|checkout|passport/i.test(h)), [], 'a pay, checkout or sign-in request reached the shop');
  return {status, out, s, stop: /^STOP (.*)$/m.exec(out)?.[1]};
}
const lanes = (jobs, one) => { const todo = [...jobs]; return Promise.all([1, 2, 3].map(async () => { for (let j; (j = todo.shift());) await one(j); })); };   // three Chromes at a time

// name: [what the run is given, what the order must hold beside the choices every run here makes]
const USUAL = {file: 'board', qty: 5, finish: 'ENIG', type: 'Economic', side: 'Top Side', pcba: '2', desc: 'Research / DIY - HS Code 902300'}, LAYUP = {spec: 'Yes', stackup: 'JLC04161H-7628'}, KEPT = {spec: 'Yes', stackup: 'JLC04161H-1080B', layup: 'kept'};
const GOOD = {
  'every choice, the layup from the dialog': [{...FOUR, config: {inner: '0.5 oz', stackup: 'JLC04161H-1080B', via: 'Plugged', minVia: '0.3mm', remark: 'Please keep U1 as drawn.'}}, {...KEPT, inner: '0.5 oz', via: 'Plugged', minVia: '0.3mm/(0.4/0.45mm)', remark: 'Please keep U1 as drawn.'}],
  'the layup from the dialog, asked about only once it has closed': [{...FOUR, flaw: 'asks after', config: {stackup: 'JLC04161H-1080B'}}, KEPT],
  'the layup from a row of the form': [{...FOUR, flaw: 'layup row', config: {stackup: 'JLC04161H-7628'}}, LAYUP],
  'the layup from a row of the form, a little thicker': [{...FOUR, flaw: 'layup row', config: {stackup: 'JLC04161H-1080B'}}, KEPT],
  'no type named, so Standard': [{config: {type: undefined}}, {type: 'Standard'}],
  'both sides': [{config: {side: 'Both'}}, {side: 'Both Sides'}],
  'parts on the back only': [{config: {side: 'Bottom'}}, {side: 'Bottom Side'}],
  'picks: what clears the layup goes before it, and a row the price list repeats': [{...FOUR, config: {stackup: 'JLC04161H-7628', picks: [['Press-Fit Hole', 'Yes'], ['Outer Copper Weight', '2 oz'], ['PCB Thickness', '1.2mm']]}}, {...LAYUP, pressFit: 'Yes', outer: '2 oz', thickness: '1.2mm'}],
  'the remark goes to the board, not to the assembly\'s own box': [{flaw: 'other remark', config: {remark: 'Please keep U1 as drawn.'}}, {remark: 'Please keep U1 as drawn.'}],
  'parts that need baking': [{flaw: 'baking'}, {bake: true}],
  'parts that need baking, and its Confirm saves by itself': [{flaw: 'baking saves'}, {bake: true}],
  'parts that need baking, its Confirm saves, and the page takes its time to move on': [{flaw: 'baking slow'}, {bake: true}],
  'a part with a special fee, ticked': [{flaw: 'difficult', config: {tick: ['R1']}}, {}],
  'a part with a special fee on the back, ticked': [{flaw: 'difficult', config: {tick: ['R1'], side: 'Both'}}, {side: 'Both Sides'}],
  'a part to tick that is ticked already': [{config: {tick: ['C2']}}, {}],
  'a part it can not supply, named in dnp': [{flaw: 'dnp', config: {dnp: ['R1']}}, {}],
  'a part on the back it can not supply, named in dnp': [{flaw: 'dnp', config: {dnp: ['R1'], side: 'Both'}}, {side: 'Both Sides'}],
  'a row of two it can not supply, named in dnp': [{flaw: 'dropped', config: {dnp: ['C1,C2']}}, {}],
  'a part dnp names that it can supply after all': [{config: {dnp: ['R1']}}, {}, /^named in dnp, but JLC has them and places them: R1$/m],
  'a table of parts that fills in late': [{flaw: 'slow rows'}, {}],
  'a part the BOM gives no number for': [{bom: BOM.replace('C25744', '')}, {}],
  'a note that asks nothing, laid over the drawing': [{flaw: 'note'}, {}],
  'a form that opens at another thickness, and the config names the usual one': [{flaw: 'opens at 0.8', config: {picks: [['PCB Thickness', '1.6mm']]}}, {thickness: '1.6mm'}],
  'a total that comes late': [{flaw: 'late rows'}, {}, /^total \$1,192\.86$/m],
};
test('the order in the cart holds every choice', {timeout: 240e3}, async () => {
  const wrong = []; await lanes(Object.entries(GOOD), async ([name, [what, more, says = /^/]]) => { const {status, out, s} = await run(what);
    try { assert.equal(status, 0); assert.match(out, says); assert.equal(s.added.length, 1); assert.deepEqual(s.added[0].spec, {...USUAL, ...more}); assert.deepEqual(s.sent.map(String), ['PK-board', what.bom || BOM, CPL]); } catch (e) { wrong.push(`${name}: ${e.message}\n${out}`); } });
  assert.deepEqual(wrong, [], wrong.join('\n'));
});
test('--nosave ends at the quote with nothing in the cart', {timeout: 60e3}, async () => {
  const {status, out, s} = await run({args: ['--nosave']}); assert.equal(status, 0, out); assert.match(out, /quote ship-to CA Canada/); assert.match(out, /^total \$1,192\.86$/m); assert.equal(s.added.length, 0);
});
test('--nosave needs no description, and prints what the shop asks at the quote', {timeout: 60e3}, async () => {
  const {status, out, s} = await run({flaw: 'small dialog', args: ['--nosave'], config: {desc: undefined}}); assert.equal(status, 0, out); assert.equal(s.added.length, 0);
  assert.match(out, /^total \$1,192\.86$/m, out); assert.match(out, /^the shop also says: C1525 is out of stock and will be replaced\. By saving you agree\.$/m, out);
});
test('a name or a flag it does not know, or a save with no description, stops before anything is opened', {timeout: 60e3}, async () => {
  for (const [what, says] of [[{config: {thickness: '0.8mm'}}, /^config: no such name here: thickness\. The names it knows: dir, shipTo, /], [{args: ['--no-save']}, /^no such option here: --no-save\. The ones it knows: --nosave --ship-to /],
    [{config: {desc: undefined}}, /^desc: a run that saves needs what the product is/], [{config: {desc: []}}, /^desc: a run that saves needs what the product is/]]) {
    const {status, out, stop, s} = await run(what); assert.equal(status, 1, out); assert.match(stop || '', says, out); assert.deepEqual(s.hits, []); }
});
// The question about a chip: [words of it, the whole sentence at its box].
const GUIDE = [['RP2350', 'I have read the design guide.']], LOOK = ['--nosave'];
test('the question about a chip is answered when the config names it and nothing is saved', {timeout: 120e3}, async () => {
  const wrong = [], jobs = {guide: {}, 'guide stays': {}, 'guide after': {dnp: ['R1']}};   // asked first; asked, then the page stays and wants NEXT again; asked after the parts it leaves out
  await lanes(Object.entries(jobs), async ([flaw, more]) => { const {status, out, s} = await run({flaw, args: LOOK, config: {agree: GUIDE, ...more}});
    try { assert.equal(status, 0); assert.match(out, /^agreed RP2350 \| I have read the design guide\.$/m); assert.match(out, /quote ship-to CA Canada/); assert.equal(/^next3 again true$/m.test(out), flaw === 'guide stays'); assert.equal(s.added.length, 0); } catch (e) { wrong.push(`${flaw}: ${e.message}\n${out}`); } });
  assert.deepEqual(wrong, [], wrong.join('\n'));
});
test('a note that asks nothing is printed and closed, one after another', {timeout: 120e3}, async () => {
  const {status, out, s} = await run({flaw: 'note twice', args: LOOK}); assert.equal(status, 0, out); assert.equal(s.added.length, 0);
  assert.match(out, /^note Footprints and models of C1525 will be completed after the order paid\./m, out); assert.match(out, /^note Footprints and models of C25744, C25803 will be completed after the order paid\./m, out); assert.match(out, /quote ship-to CA Canada/, out);
});
test('an agree that is not in pairs stops before anything is opened', {timeout: 60e3}, async () => {
  for (const agree of [['I have read the design guide.'], [['', 'I have read the design guide.']], 'RP2350']) { const {status, stop, s} = await run({config: {agree}}); assert.equal(status, 1); assert.match(stop || '', /^agree: write it as pairs/); assert.deepEqual(s.hits, []); }
});
test('a remark longer than the shop\'s box stops before anything is opened, and one that just fits goes in whole', {timeout: 90e3}, async () => {
  const long = await run({config: {remark: 'x'.repeat(201)}}); assert.equal(long.status, 1, long.out); assert.match(long.stop || '', /^PCB Remark: .*200 characters.* 201/, long.out); assert.deepEqual(long.s.hits, []);
  const fits = await run({config: {remark: 'x'.repeat(200)}}); assert.equal(fits.status, 0, fits.out); assert.equal(fits.s.added[0].spec.remark, 'x'.repeat(200));
});
// name: [what is different, what the run says when it stops]
const STOPS = {
  'a renamed NEXT': [{flaw: 'renamed'}, /^NEXT: not on the page/],
  'two NEXT': [{flaw: 'two'}, /^2 NEXT buttons/],
  'a dialog nobody expected': [{flaw: 'advert'}, /^PCB Qty = 5: something covers it: Members get free/],
  'a choice that is greyed out': [{flaw: 'greyed'}, /^Surface Finish = ENIG: greyed out/],
  'a choice that does not take': [{flaw: 'deaf'}, /^Surface Finish = ENIG: pressed, but/],
  'a choice that only colours under the mouse': [{flaw: 'hover'}, /^Surface Finish = ENIG: pressed, but/],
  'a choice that is not offered': [{config: {finish: 'OSP'}}, /^Surface Finish = OSP: not on the page/],
  'a pick whose row is not there': [{config: {picks: [['Gold Fingers', 'Yes']]}}, /^Gold Fingers = Yes: not on the page/],
  'the finish undone by a later choice': [{flaw: 'resets finish'}, /^no longer taken at the end of the form: Surface Finish = ENIG$/],
  'the quantity undone by a later choice': [{flaw: 'resets qty'}, /^no longer taken at the end of the form: PCB Qty = 5$/],
  'a remark cut short': [{flaw: 'remark', config: {remark: 'Please keep U1 as drawn.'}}, /^PCB Remark: pressed, but/],
  'its layup dialog for another number of layers': [{...FOUR, flaw: 'other layers', config: {stackup: 'JLC04161H-7628'}}, /^Layer Stackup = JLC04161H-7628: the form offers no layups/],
  'a layup its form does not show as taken': [{...FOUR, flaw: 'layup lost', config: {stackup: 'JLC04161H-7628'}}, /^Layer Stackup = JLC04161H-7628: pressed, but/],
  'a layup that is not in its dialog': [{...FOUR, config: {stackup: 'JLC04161H-9999'}}, /^Layer Stackup = JLC04161H-9999: not on the page/],
  'a layup that is not in its row': [{...FOUR, flaw: 'layup row missing', config: {stackup: 'JLC04161H-7628'}}, /^Layer Stackup = JLC04161H-7628: not on the page/],
  'a layup of another thickness': [{...FOUR, flaw: 'thin', config: {stackup: 'JLC04161H-1080B'}}, /^Layer Stackup = JLC04161H-1080B: the form is set to 1\.6 mm and the shop asks/],
  'a layup that fits the usual thickness and not the one that was picked': [{...FOUR, config: {stackup: 'JLC04161H-1080B', picks: [['PCB Thickness', '1.2mm']]}}, /^Layer Stackup = JLC04161H-1080B: the form is set to 1\.2 mm and the shop asks/],
  'a form that opens at another thickness than the usual': [{flaw: 'opens at 0.8'}, /^PCB Thickness: the form is set to 0\.8 mm, not 1\.6 mm\. Another thickness goes in picks: /],
  'a layup that comes with a fee': [{...FOUR, flaw: 'layup fee', config: {stackup: 'JLC04161H-1080B'}}, /^Layer Stackup = JLC04161H-1080B: the form is set to 1\.6 mm and the shop asks: .*fee of \$24\.00/],
  'a layup that comes with a fee, from a row of the form': [{...FOUR, flaw: 'layup row fee', config: {stackup: 'JLC04161H-1080B'}}, /^Layer Stackup = JLC04161H-1080B: the form is set to 1\.6 mm and the shop asks: .*fee of \$24\.00/],
  'a layup dialog that stays open': [{...FOUR, flaw: 'layup stays', config: {stackup: 'JLC04161H-7628'}}, /^Layer Stackup = JLC04161H-7628: its dialog did not close$/],
  'a layup dialog that stays open after the Yes': [{...FOUR, flaw: 'layup stays', config: {stackup: 'JLC04161H-1080B'}}, /^Layer Stackup = JLC04161H-1080B: answered Yes, but a dialog is still open: Layer Stackup/],
  'a file its page never takes': [{flaw: 'deaf upload'}, /^gerber upload did not finish/],
  'the country does not take': [{flaw: 'country'}, /^ship-to: /],
  'the country goes back': [{flaw: 'flips'}, /^the quote is for US, not the ship-to CA/],
  'a part left out that nobody named': [{flaw: 'dropped'}, /^parts JLC would drop, not named in dnp: C1,C2/],
  'half of a row left out that is named in dnp': [{flaw: 'dropped', config: {dnp: ['C1']}}, /^parts JLC would drop, not named in dnp: C1,C2$/],
  'a part left out on the back that nobody named': [{flaw: 'dnp', config: {side: 'Both'}}, /^parts JLC would drop, not named in dnp: R1$/],
  'another part in its place': [{flaw: 'swapped'}, /^not the parts the BOM asks for: R1: the BOM asks for C25744, and the page shows C99999, C25744$/],
  'a part it has no match for, with the BOM\'s own number beside it': [{flaw: 'echoed'}, /^not the parts the BOM asks for: R1 has no part$/],
  'a part it has no match for': [{flaw: 'no box'}, /^parts JLC would drop, not named in dnp: R1$/],
  'a row missing from its table': [{flaw: 'no row'}, /^not the parts the BOM asks for: C1 is missing; C2 is missing$/],
  'a row missing from its table, though dnp names another': [{flaw: 'no row', config: {dnp: ['R1']}}, /^not the parts the BOM asks for: C1 is missing; C2 is missing$/],
  'a part placed that the BOM marks as not fitted': [{bom: BOM.replace('10k,', '10k DNP,')}, /^bom: which part goes on R1 can't be told: .*marked as not fitted\./],
  'a BOM it can not read': [{bom: BOM.replace('Designator', 'Where')}, /^bom: it has no column of designators this can read \(it reads a CSV\)$/],
  'an empty box on the drawing': [{flaw: 'not placed'}, /^the drawing does not list the parts as they were matched: R1 has an empty box beside it$/],
  'an empty box on the drawing, on the back': [{flaw: 'not placed', config: {side: 'Both'}}, /^the drawing does not list the parts as they were matched: R1 has an empty box beside it$/],
  'an empty box on the drawing, in a row of one cell': [{flaw: 'one cell'}, /^the drawing does not list the parts as they were matched: R1▢ has an empty box beside it; R1▢ was not ticked; R1 is missing$/],
  'another part on the drawing': [{flaw: 'drawn swapped'}, /^the drawing does not list the parts as they were matched: R1 was matched with C25744, and here it is C99999$/],
  'another part on the drawing, on the back': [{flaw: 'drawn swapped', config: {side: 'Both'}}, /^the drawing does not list the parts as they were matched: R1 was matched with C25744, and here it is C99999$/],
  'a part missing from the drawing': [{flaw: 'drawn less'}, /^the drawing does not list the parts as they were matched: R1 is missing$/],
  'a part missing from the drawing, on the back': [{flaw: 'drawn less', config: {side: 'Both'}}, /^the drawing does not list the parts as they were matched: R1 is missing$/],
  'half of a row missing from the drawing': [{flaw: 'drawn half'}, /^the drawing does not list the parts as they were matched: C2 is missing$/],
  'a part on the drawing that nobody asked for': [{flaw: 'drawn more'}, /^the drawing does not list the parts as they were matched: R9 was not ticked$/],
  'a special fee nobody accepted': [{flaw: 'difficult'}, /^parts JLC would drop, not named in dnp: R1$/],
  'a ticked part that stays at 0': [{flaw: 'difficult stays', config: {tick: ['R1']}}, /^could not tick R1: ticked qty 0$/],
  'a ticked part on the back that stays at 0': [{flaw: 'difficult stays', config: {tick: ['R1'], side: 'Both'}}, /^could not tick R1: ticked qty 0$/],
  'a part to tick that is not in the table': [{config: {tick: ['U9']}}, /^could not tick U9: no row$/],
  'a table of parts with no quantity': [{flaw: 'no qty', config: {tick: ['R1']}}, /^could not tick R1: ticked, but the table has no Qty column$/],
  'parts left out only it knows of': [{flaw: 'late'}, /^parts JLC would drop, not named in dnp: \(none listed\)/],
  'a question about a chip nobody named': [{flaw: 'guide', args: LOOK}, /^NEXT: something covers it: Reminder We have detected/],
  'a question about another chip than the one named': [{flaw: 'guide', args: LOOK, config: {agree: [['RP2040', GUIDE[0][1]]]}}, /^NEXT: something covers it: Reminder We have detected/],
  'a question about a chip in a run that saves': [{flaw: 'guide', config: {agree: GUIDE}}, /^the shop asks about RP2350, "I have read the design guide\.": only a --nosave run answers that$/],
  'a warning about the same chip': [{flaw: 'guide notice', args: LOOK, config: {agree: [...GUIDE, ['RP2350', 'I have read the guide and understand the potential risks of using other designs.']]}}, /^NEXT: something covers it: Notice Your current design does not use/],
  'a box that does not tick': [{flaw: 'guide deaf', args: LOOK, config: {agree: GUIDE}}, /: pressed, but the box does not show as ticked$/],
  'a question that stays open': [{flaw: 'guide stuck', args: LOOK, config: {agree: GUIDE}}, /: confirmed, but the question is still open$/],
  'a note over the drawing that does not close': [{flaw: 'note stuck'}, /^the shop's note "Footprints and models of C1525 .*": closed, but it is still open$/],
  'a note over the drawing that swaps a part': [{flaw: 'note swap'}, /^the shop says something new over the drawing: "C1525 is out of stock\. It has been replaced by C99999, which adds \$4\.10 to your order\./],
  'the note it knows, with a swapped part at its end': [{flaw: 'note and more'}, /^the shop says something new over the drawing: "Footprints and models of C1525 .* C99999, which adds \$4\.10 to your order\./],
  'a note over the drawing that asks for something': [{flaw: 'note asks'}, /^NEXT: something covers it: Footprints and models of C1525/],
  'a note over the drawing with a box to tick': [{flaw: 'note box'}, /^NEXT: something covers it: Footprints and models of C1525/],
  'a note over the drawing with a box to tick, on both sides': [{flaw: 'note box', config: {side: 'Both'}}, /^NEXT: something covers it: Footprints and models of C1525/],
  'a note over the drawing with a link': [{flaw: 'note link'}, /^NEXT: something covers it: Footprints and models of C1525/],
  'an offer to pay on top of the question about baking': [{flaw: 'baking pay'}, /^SAVE TO CART: the shop says something new: "Baking Required.* ## Pay now and save 5% Confirm"\. Nothing was sent to the cart\.$/],
  'the question about baking, asked again': [{flaw: 'baking twice'}, /^SAVE TO CART: the shop says something new: "Baking Required.*"\. Nothing was sent to the cart\.$/],
  'a NEXT that stays on the matched parts': [{flaw: 'dead parts'}, /^NEXT: pressed, but the shop still shows its page of matched parts$/],
  'a last NEXT that does nothing': [{flaw: 'dead next'}, /^no quote: the page did not get to it$/],
  'a quote with no total': [{flaw: 'no quote'}, /^no quote: the page shows no total$/],
  'a quote with no total, in a run that saves nothing': [{flaw: 'no quote', args: LOOK}, /^no quote: the page shows no total$/],
  'a save that does nothing': [{flaw: 'stuck'}, /^SAVE TO CART: pressed, but the page did not move on\. Nothing was sent to the cart\.$/],
  'a small dialog beside the save': [{flaw: 'small dialog'}, /^SAVE TO CART: the shop says something new: "C1525 is out of stock and will be replaced\. By saving you agree\."\. Nothing was sent to the cart\.$/],
  'a description it does not have': [{config: {desc: ['Research', 'Toys']}}, /^no description option Toys/],
};
test('everything else stops with nothing in the cart', {timeout: 420e3}, async () => {
  const wrong = []; await lanes(Object.entries(STOPS), async ([name, [what, says]]) => { const {status, out, s, stop} = await run(what);
    try { assert.equal(status, 1); assert.match(stop || '', says); assert.equal(s.added.length, 0); } catch (e) { wrong.push(`${name}: ${e.message}\n${out}`); } });
  assert.deepEqual(wrong, [], wrong.join('\n'));
});
test('an offer to pay after the save is not answered, and the run says the order is in the cart', {timeout: 60e3}, async () => {
  const {status, out, s, stop} = await run({flaw: 'afterwards'}); assert.equal(status, 1, out); assert.equal(s.added.length, 1);
  assert.match(stop || '', /^SAVE TO CART: the shop says something new: "Pay now and save 5% Confirm"\. The order was sent to the cart: look there before you run this again\.$/, out);
});
test('without a stand-in it opens no browser', async () => {
  const ch = spawn(process.execPath, [`${CODE}/order.mjs`, `${T}/none.json`], {stdio: ['ignore', 'pipe', 'pipe'], env: {HOME: T, PATH: process.env.PATH, STAND_IN: '{}'}}); let out = ''; ch.stderr.on('data', d => { out += d; });
  assert.equal(await new Promise(r => ch.once('close', r)), 1); assert.match(out, /no stand-in for cart\.jlcpcb\.com/);
});
