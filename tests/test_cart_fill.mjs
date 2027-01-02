// cart_fill.mjs on a stand-in shop, in real Chrome through the guard: one good run ends with the cart's total, everything else stops before the cart, and nothing that pays is ever asked for.
import assert from 'node:assert'; import {test, after} from 'node:test'; import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path'; import {spawnSync} from 'node:child_process'; import {fileURLToPath} from 'node:url';
import {fill, totalOf, sameOrder, bomParts, leftOut, uncompared, checkJob, CODES} from '../cart_fill.mjs'; import {startShop, RULES, CALL} from './stub_shop.mjs'; import {misplaced, allPlaced} from '../parts.mjs';
// in memory where there is some: a new Chrome profile per run is slow on a busy disk
const T = fs.mkdtempSync(path.join(fs.existsSync('/dev/shm') ? '/dev/shm' : process.env.TMPDIR || os.tmpdir(), 'cart-fill-')); let n = 0; after(() => fs.rmSync(T, {recursive: true, force: true, maxRetries: 5}));
const OPT = {qty: 5, pcbaQty: 2, type: 'Economic', side: 'Top', desc: ['Research', 'DIY - HS Code 902300'], shipTo: 'Canada'}, FACTS = {layers: 2, size: [50, 30]};
const BOM = 'Comment,Designator,Footprint,LCSC Part #\n100nF,"C1,C2",C_0402,C1525\n10k,R1,R_0402,C25744\n';
async function run({bom = BOM, options = {}, facts = {}, program, ask = async () => true, rules = RULES, ...shop} = {}) {
  const s = await startShop(shop), dir = `${T}/${n++}`, name = 'ord_0123456789_ab12', job = {dir, name, options: {...OPT, finish: 'ENIG', ...options}, facts: {...FACTS, ...facts}, chrome: process.env.SHOP_CHROME, ...(program ? {program} : {})}; let asked = 0, before;
  fs.mkdirSync(dir); fs.writeFileSync(`${dir}/${name}.zip`, 'PK-board'); fs.writeFileSync(`${dir}/bom.csv`, bom); fs.writeFileSync(`${dir}/cpl.csv`, 'Designator\nC1\n');
  if (program) fs.writeFileSync(`${dir}/${program}`, 'PK-program');
  const r = await fill(job, {profile: `${T}/p${n}`, rules, slow: 2500, settle: 20, at: s.at, chromeArgs: s.chromeArgs, ask: async () => { asked++; before = s.added.length; return ask(); }}); s.close();
  const log = fs.existsSync(`${dir}/log.txt`) ? fs.readFileSync(`${dir}/log.txt`, 'utf8') : '';
  assert.deepEqual(s.hits.filter(h => /pay|checkout|passport/i.test(h)), [], 'a pay, checkout or sign-in request reached the shop');
  assert.ok(before === undefined || before === 0, 'it was in the cart before the card was asked about');
  return {r, s, dir, log, asked};
}

test('a full order: every choice made, the cart read back', {timeout: 60e3}, async () => {
  const other = {name: 'other_board', a: '$9.99', b: '$8.88'};
  const {r, s, dir, asked, log} = await run({found: '4 layer board of 30.1x50', cart: [other], options: {inner: '0.5 oz', stackup: 'JLC04161H-1080B', via: 'Plugged', minVia: '0.3mm', remark: 'Please keep U1 as drawn.'}, facts: {layers: 4}});
  assert.deepEqual(r, {state: 'filled', items: 1, total: 1192.86, currency: 'USD', unchecked: [], layers: 4, size: [30.1, 50], baking: false}, log);
  assert.equal(asked, 1); assert.equal(s.added.length, 1); assert.equal(s.added[0].file, 'ord_0123456789_ab12');
  assert.deepEqual(s.added[0].spec, {file: 'ord_0123456789_ab12', qty: 5, finish: 'ENIG', inner: '0.5 oz', spec: 'Yes', stackup: 'JLC04161H-1080B', layup: 'kept', via: 'Plugged', minVia: '0.3mm/(0.4/0.45mm)', remark: 'Please keep U1 as drawn.', type: 'Economic', side: 'Top Side', pcba: '2', desc: 'Research / DIY - HS Code 902300'});
  assert.deepEqual(s.sent.map(String), ['PK-board', BOM, 'Designator\nC1\n']);
  assert.ok(!JSON.stringify(r).includes('other') && fs.readFileSync(`${dir}/cart-before.txt`, 'utf8').includes('other_board'));   // what was in the cart is for the owner's folder only
  for (const f of fs.readdirSync(dir).filter(f => /^(log|cart|form|quote)/.test(f))) assert.equal(fs.statSync(`${dir}/${f}`).mode & 0o77, 0, f);
});
test('a description from the factory list, with one space where the page has two', {timeout: 60e3}, async () => {
  const {r, s, log} = await run({options: {desc: ['Reserch\\Education\\DIY\\Entertainment', 'DIY Hobby Circuit Board - HS Code 902300']}});
  assert.equal(r.state, 'filled', log); assert.equal(s.added[0].spec.desc, 'Reserch\\Education\\DIY\\Entertainment / DIY Hobby Circuit Board  - HS Code 902300');
});
const PROG = {program: 'program.zip', options: {type: 'Standard'}};
test('a program for the chip goes along: Function test is on, the zip is with the factory, also when the options start closed', {timeout: 60e3}, async () => {
  for (const {r, s, log} of await Promise.all([run(PROG), run({...PROG, flaw: 'program shut'})])) {
    assert.equal(r.state, 'filled', JSON.stringify(r) + log); assert.equal(s.added[0].spec.test, 'Yes'); assert.equal(s.added[0].spec.program, 'program.zip');
    assert.deepEqual(r.later, ['Function test'], 'the result says what its total leaves out');
    assert.equal(s.sent.length, 4); assert.match(String(s.sent[1]), /name="file"; filename="program\.zip"[^]*PK-program[^]*smtPersonalExtra/);
  }
  const {s} = await run({options: {type: 'Standard'}}); assert.equal(s.added[0].spec.test, undefined); assert.equal(s.sent.length, 3);   // none in the job: the box is left alone
});
test('the remark goes to the board, also when the assembly has a box of its own', {timeout: 60e3}, async () => {
  const {r, s, log} = await run({flaw: 'other remark', options: {remark: 'Please keep U1 as drawn.'}}); assert.equal(r.state, 'filled', log); assert.equal(s.added[0].spec.remark, 'Please keep U1 as drawn.'); assert.equal(s.added[0].spec.pcbaRemark, undefined);
});
test('baking asked about, whether or not its Confirm saves, and a part the owner saw left out', {timeout: 60e3}, async () => {
  const [a, b, c] = await Promise.all([run({flaw: 'baking'}), run({flaw: 'dnp', options: {dnp: ['R1']}}), run({flaw: 'baking saves'})]);
  assert.equal(c.r.state, 'filled', c.log); assert.equal(c.s.added.length, 1, 'saved twice');
  assert.equal(a.r.state, 'filled', a.log); assert.equal(a.r.baking, true); assert.equal(b.r.state, 'filled', b.log); assert.equal(b.s.added.length, 1);
});
test('good orders on a slow or restless page', {timeout: 120e3}, async () => {
  const other = {name: 'other_board', a: '$9.99', b: '$8.88'}, C = BOM.replaceAll('C_0402', 'C0402').replaceAll('R_0402', 'C0603');
  const jobs = [{flaw: 'baking slow'}, {flaw: 'late rows'}, {flaw: 'slow look'}, {flaw: 'slow items', cart: [other]}, {flaw: 'clock'}, {flaw: 'clock', cart: [other]}, {flaw: 'asks late', cart: [other]}, {flaw: 'lost upload'}, {flaw: 'no page once', cart: [other]}, {cart: [other], old: [{name: 'ord_0123456789_zz99_Y3', a: '$1.00', b: '$2.00'}]}, {found: '4 layer board of 50x30', facts: {layers: 4}, options: {stackup: 'JLC04161H-7628'}}, {flaw: 'asks after', found: '4 layer board of 50x30', facts: {layers: 4}, options: {stackup: 'JLC04161H-1080B'}}, {flaw: 'layup row', found: '4 layer board of 50x30', facts: {layers: 4}, options: {stackup: 'JLC04161H-7628'}}, {flaw: 'layup row', found: '4 layer board of 50x30', facts: {layers: 4}, options: {stackup: 'JLC04161H-1080B'}}, {bom: C.replace('LCSC Part #', 'Supplier Part').replace('C25744', 'c25744')}, {options: {side: 'Both'}}, {options: {side: 'Bottom'}}], all = [];
  await Promise.all([1, 2, 3, 4].map(async () => { for (let j; (j = jobs.shift());) all.push(await run(j)); })); assert.equal(all.length, 17);   // four at a time: eleven Chromes took over 2 GB
  for (const {r, s, log} of all) { assert.equal(r.state, 'filled', JSON.stringify(r) + log); assert.equal(s.added.length, 1, log); }
});
test('a part the BOM gives no factory number for is named, with the number the factory matched', {timeout: 60e3}, async () => {
  const mpn = BOM.replace('10k', '0402WGF1002TCE').replace('C25744', '');
  const [a, b, c] = await Promise.all([run({flaw: 'chose', bom: mpn}), run(), run({flaw: 'dnp', bom: BOM.replace('C25744', ''), options: {dnp: ['R1']}})]);
  assert.equal(a.r.state, 'filled', a.log); assert.deepEqual(a.r.unchecked, [{names: ['R1'], match: 'C25744'}]);
  assert.equal(b.r.state, 'filled', b.log); assert.deepEqual(b.r.unchecked, []);
  assert.equal(c.r.state, 'filled', c.log); assert.deepEqual(c.r.unchecked, []);   // left out, so there is nothing to check
  const bom = bomParts('Comment,Designator,Footprint,LCSC Part #\n10k,"R1,R2",R0402,\n1u,C1,C1206,C1525\n1k,R9,R0402,\n'), at = (names, match, on = true) => ({names, ticks: [on], match});
  assert.deepEqual(uncompared([at('R1, R2', ['X', 'C25744', '1206 C1206']), at('C1', ['C1525']), at('R9', ['C7'], false)], bom), [{names: ['R1', 'R2'], match: 'C25744'}]);
  for (const m of [['10k 0402'], ['C25744', 'or C99999'], ['C1206']]) assert.deepEqual(uncompared([at('R9', m)], bom), [{names: ['R9'], match: null}], m.join());
  assert.deepEqual(uncompared([at('C1,R9', ['C1525'])], bom), [{names: ['R9'], match: 'C1525'}]);
  assert.equal(uncompared([at('U$1', ['C1525'])], new Map([['U$1', '']]))[0].names[0], 'U$1'); for (const d of ['R<1>', 'R'.repeat(25)]) assert.equal(uncompared([at(d, ['C1525'])], new Map([[d, '']])), null, d);
  const many = Array.from({length: 6000}, (_, i) => 'R' + i); assert.equal(uncompared([at(many.join(), ['C1525'])], new Map(many.map(d => [d, '']))), null);
});
// name: [what is different, the code, the step it stops at, may the save have been pressed]
const STOPS = {
  'a wider board': [{found: '2 layer board of 51x30'}, 'board', 'board'],
  'more layers': [{found: '4 layer board of 50x30'}, 'board', 'board'],
  'a renamed NEXT': [{flaw: 'renamed'}, 'step', 'form: NEXT'],
  'two NEXT': [{flaw: 'two'}, 'step', 'form: NEXT'],
  'a renamed save': [{flaw: 'renamed save'}, 'step', 'quote: SAVE TO CART', true],
  'a dialog nobody expected': [{flaw: 'advert'}, 'dialog', 'cookie notice'],
  'a choice that is greyed out': [{flaw: 'greyed'}, 'option', 'form: Surface Finish'],
  'a choice that does not take': [{flaw: 'deaf'}, 'option', 'form: Surface Finish'],
  'a choice that is not offered': [{options: {finish: 'OSP'}}, 'option', 'form: Surface Finish'],
  'a remark cut short': [{flaw: 'remark', options: {remark: 'Please keep U1 as drawn.'}}, 'option', 'form: PCB Remark'],
  'another side in its summary': [{flaw: 'side'}, 'option', 'preview: choices'],
  'a part left out that nobody named': [{flaw: 'dropped'}, 'parts', 'parts: rows'],
  'another part left out than the one named': [{flaw: 'dropped', options: {dnp: ['R1']}}, 'parts', 'parts: rows'],
  'parts left out only it knows of': [{flaw: 'late'}, 'parts', 'to placements'],
  'the country does not take': [{flaw: 'country'}, 'country', 'form: ship to'],
  'the country goes back': [{flaw: 'flips'}, 'country', 'quote: ship to'],
  'a description it does not have': [{options: {desc: ['Research', 'Toys']}}, 'option', 'quote: product description'],
  'the finish undone by a later choice': [{flaw: 'resets finish'}, 'option', 'form: Surface Finish'],
  'the quantity undone by a later choice': [{flaw: 'resets qty'}, 'option', 'form: PCB Qty'],
  'a choice that only colours under the mouse': [{flaw: 'hover'}, 'option', 'form: Surface Finish'],
  'its layup dialog for another number of layers': [{flaw: 'other layers', found: '4 layer board of 50x30', facts: {layers: 4}, options: {stackup: 'JLC04161H-7628'}}, 'dialog', 'form: Layer Stackup'],
  'a layup its form does not show as taken': [{flaw: 'layup lost', found: '4 layer board of 50x30', facts: {layers: 4}, options: {stackup: 'JLC04161H-7628'}}, 'option', 'form: Layer Stackup'],
  'a layup that is not offered': [{found: '4 layer board of 50x30', facts: {layers: 4}, options: {stackup: 'JLC04161H-9999'}}, 'option', 'form: Layer Stackup'],
  'a layup that is not in the row on its form': [{flaw: 'layup row missing', found: '4 layer board of 50x30', facts: {layers: 4}, options: {stackup: 'JLC04161H-7628'}}, 'option', 'form: Layer Stackup'],
  'another thickness, its layups in a row on the form': [{flaw: 'layup row thin', found: '4 layer board of 50x30', facts: {layers: 4}, options: {stackup: 'JLC04161H-1080B'}}, 'dialog', 'form: Layer Stackup'],
  'a form that opens at another thickness than the card\'s': [{flaw: 'opens at 0.8'}, 'option', 'form: PCB Thickness'],
  'a layup that comes with a fee': [{flaw: 'layup fee', found: '4 layer board of 50x30', facts: {layers: 4}, options: {stackup: 'JLC04161H-1080B'}}, 'dialog', 'form: Layer Stackup'],
  'a layup that comes with a fee, from a row of the form': [{flaw: 'layup row fee', found: '4 layer board of 50x30', facts: {layers: 4}, options: {stackup: 'JLC04161H-1080B'}}, 'dialog', 'form: Layer Stackup'],
  'a last NEXT that does nothing': [{flaw: 'dead next'}, 'step', 'to quote'],
  'a layup dialog that stays open': [{flaw: 'layup stays', found: '4 layer board of 50x30', facts: {layers: 4}, options: {stackup: 'JLC04161H-7628'}}, 'dialog', 'form: Layer Stackup'],
  'a layup dialog that stays open after the Yes': [{flaw: 'layup stays', found: '4 layer board of 50x30', facts: {layers: 4}, options: {stackup: 'JLC04161H-1080B'}}, 'dialog', 'form: Layer Stackup'],
  'a file its page never takes': [{flaw: 'deaf upload'}, 'upload', 'upload'],
  'a cart that never asks for its list': [{flaw: 'never asks'}, 'cart', 'cart before'],
  'another thickness': [{flaw: 'thin', found: '4 layer board of 50x30', facts: {layers: 4}, options: {stackup: 'JLC04161H-1080B'}}, 'dialog', 'form: Layer Stackup'],
  'a part it has no match for': [{flaw: 'no box'}, 'parts', 'parts: rows'],
  'a part missing from its table': [{flaw: 'no row', options: {dnp: ['R1']}}, 'parts', 'parts: rows'],
  'another part in its place': [{flaw: 'swapped'}, 'parts', 'parts: rows'],
  'another part in its place, the BOM\'s numbers under another heading': [{flaw: 'swapped', bom: BOM.replace('LCSC Part #', 'Supplier Part')}, 'parts', 'parts: rows'],
  'no match, with the BOM\'s own number beside it': [{flaw: 'echoed'}, 'parts', 'parts: rows'],
  'a part placed that the card leaves out': [{options: {dnp: ['R1']}}, 'parts', 'parts: rows'],
  'an empty box on the drawing': [{flaw: 'not placed'}, 'parts', 'placements: rows'],
  'an empty box on the drawing, in a row of one cell': [{flaw: 'one cell'}, 'parts', 'placements: rows'],
  'another part on the drawing': [{flaw: 'drawn swapped'}, 'parts', 'placements: rows'],
  'another part on the drawing, on the back': [{flaw: 'drawn swapped', options: {side: 'Both'}}, 'parts', 'placements: rows'],
  'a part missing from the drawing': [{flaw: 'drawn less'}, 'parts', 'placements: rows'],
  'a part missing from the drawing, on the back': [{flaw: 'drawn less', options: {side: 'Both'}}, 'parts', 'placements: rows'],
  'half of a row missing from the drawing': [{flaw: 'drawn half'}, 'parts', 'placements: rows'],
  'a part on the drawing that nobody asked for': [{flaw: 'drawn more'}, 'parts', 'placements: rows'],
  'a small dialog of another kind': [{flaw: 'small dialog'}, 'dialog', 'quote: product description'],
  'no price before the save': [{flaw: 'no quote'}, 'total', 'quote: price'],
  'in the cart already, shown late': [{flaw: 'late items', cart: [{name: 'ord_0123456789_zz99_Y3', a: '$1.00', b: '$2.00'}]}, 'already', 'cart before'],
  'in the cart already, its list answered late': [{flaw: 'slow items', cart: [{name: 'ord_0123456789_zz99_Y3', a: '$1.00', b: '$2.00'}]}, 'already', 'cart before'],
  'in the cart already, its list an error sent as a 200': [{flaw: 'list error', cart: [{name: 'ord_0123456789_zz99_Y3', a: '$1.00', b: '$2.00'}]}, 'cart', 'cart before'],
  'in the cart already, only the expired list answered': [{flaw: 'list 500', old: [{name: 'x_board', a: '$1.00', b: '$2.00'}], cart: [{name: 'ord_0123456789_zz99_Y3', a: '$1.00', b: '$2.00'}]}, 'cart', 'cart before'],
  'in the cart already, the page still says none': [{flaw: 'list unseen', cart: [{name: 'ord_0123456789_zz99_Y3', a: '$1.00', b: '$2.00'}]}, 'cart', 'cart before'],
  'one of the other lists is an error': [{flaw: 'other list error'}, 'cart', 'cart before'],
  'a part number that can\'t be read': [{flaw: 'swapped', bom: BOM.replace('C25744', 'LCSC C25744 or C1')}, 'parts', 'parts: rows'],
  'a part it can\'t name to the owner': [{bom: BOM.replace('R1', 'R<1>').replace('C25744', '')}, 'parts', 'parts: rows'],
  'another price in the cart': [{flaw: 'other price'}, 'total', 'total', true, 1],
  ...Object.fromEntries(['qty', 'boards', 'type', 'side', 'finish'].map(k => [`another ${k} in the cart`, [{flaw: `cart ${k}`}, 'cart', 'cart: what it says', true, 1]])),
  'the card moved': [{ask: async () => false}, 'moved', 'the card'],
  'the shop sends no page, which is not signed out': [{flaw: 'no page'}, 'cart', 'cart before'],
  'signed out': [{flaw: 'signed out'}, 'signed-out', 'cart before'],
  'this order is in the cart already': [{cart: [{name: 'ord_0123456789_zz99_Y3', a: '$1.00', b: '$2.00'}]}, 'already', 'cart before'],
  'a save that does nothing': [{flaw: 'stuck'}, 'cart', 'saving', true],
  'a dialog after the save': [{flaw: 'afterwards'}, 'dialog', 'saving', true, 1],
  'a price that is not one': [{flaw: 'no price'}, 'total', 'total', true, 1],
  'no assembly in the cart': [{flaw: 'no pcba'}, 'cart', 'cart: what it says', true, 1],
  'two currencies': [{flaw: 'two currencies'}, 'total', 'total', true, 1],
  'a page that saves by itself before the card is asked about': [{flaw: 'saves early'}, 'refused', /^(placements|quote|the card)/],
  'a save that would change another item': [{flaw: 'other item'}, 'refused', 'quote: SAVE TO CART', true],
  'a save that hands the order to the staff': [{flaw: 'staff'}, 'refused', 'quote: SAVE TO CART', true],
  'a form without the box for a program': [{...PROG, flaw: 'program none'}, 'option', 'form: Function test'],
  'a Function test that does not take': [{...PROG, flaw: 'program deaf'}, 'option', 'form: Function test'],
  'a program the factory refuses': [{...PROG, flaw: 'program refused'}, 'upload', 'form: program'],
  'a program the form does not show': [{...PROG, flaw: 'program unseen'}, 'option', 'form: program'],
  'another program than ours': [{...PROG, flaw: 'program other'}, 'option', 'form: program'],
  'a program gone by the price page': [{...PROG, flaw: 'program lost'}, 'option', 'quote: program'],
  'a program on Economic, which has no box for it': [{program: 'program.zip'}, 'options', 'start'],
  'an upload of a program that is not listed': [{...PROG, rules: RULES.filter(x => x.path !== CALL.program)}, 'refused', 'form: program'],
  'a request that is not listed': [{rules: RULES.filter(x => x.path !== CALL.lists)}, 'refused', /^(files: Process|to parts)/],
};
test('everything else stops', {timeout: 240e3}, async () => {
  const names = Object.keys(STOPS), wrong = [];
  const lane = async () => { for (let k; (k = names.shift());) { const [what, code, step, maybe = false, items = 0] = STOPS[k], {r, s, log} = await run(what);
    try { assert.equal(r.state, code === 'signed-out' ? code : 'failed'); assert.equal(r.code, code); if (step instanceof RegExp) assert.match(r.step, step); else assert.equal(r.step, step); assert.equal(!!r.maybe, maybe); assert.equal(s.added.length, items); assert.ok(!('total' in r)); } catch (e) { wrong.push(`${k}: ${JSON.stringify(r)} added ${s.added.length}\n${e.message.split('\n')[0]}\n${log}`); } } };
  await Promise.all([1, 2, 3, 4].map(lane)); assert.deepEqual(wrong, [], wrong.join('\n'));
});
test('a job without a choice the owner would pay for opens no browser', async () => {
  for (const k of ['qty', 'pcbaQty', 'type', 'side', 'desc', 'shipTo']) assert.throws(() => checkJob({dir: '/x', name: 'ord_0123456789_a', options: {...OPT, [k]: undefined}, facts: FACTS}), {code: 'options', step: k});
  for (const [k, step] of [['thickness', 'thickness'], ['picks', 'picks'], ['PCB Thickness', 'name'], ['dnp ', 'name']]) assert.throws(() => checkJob({dir: '/x', name: 'ord_0123456789_a', options: {...OPT, [k]: '0.8mm'}, facts: FACTS}), {code: 'options', step});   // one it doesn't know is never dropped without a word
  for (const j of [null, {}, {dir: 'x', name: 'ord_0123456789_a', options: OPT, facts: FACTS}, {dir: '/x', name: '../a_long_name', options: OPT, facts: FACTS}, {dir: '/x', name: 'ord_0123456789_a', options: OPT, facts: {layers: 2}}]) assert.throws(() => checkJob(j), {code: 'options'});
  checkJob({dir: '/x', name: 'ord_0123456789_a', options: OPT, facts: {layers: 2, size: null}});
});
test('the total is this order\'s two prices or nothing', () => {
  const N = 'ord_1_a', L = [N + '_Y7', 'PCB prototype:Y7', '$50.70', N + '_Y7', 'Standard PCBA: SMT', '$142.16'];
  assert.equal(totalOf(L, N), 192.86); assert.equal(totalOf([...L, '$1.00'], N), null); assert.equal(totalOf([...L, 'SUMMARY', 'Merchandise Total', '$0.00'], N), 192.86); assert.equal(totalOf([...L.filter(t => t !== '$50.70'), '$142.16'], N), null); assert.equal(totalOf([...L.slice(0, 5), 'Subtotal', '$142.16'], N), null); assert.equal(totalOf(L.slice(0, 5), N), null); assert.equal(totalOf(L.map(x => x.replace('$50.70', '$0.00')), N), null); assert.equal(totalOf([...L, N], N), null);
});
test('the real cart\'s wording, and the parts table', () => {   // the item as the factory's page showed it on 25 November
  const N = 'pocket_gerbers', L = ['pocket_gerbers_Y15', 'PCB prototype:Y15-1A', 'Green, 1.6 Thickness, HASL(with lead)', 'Customer #:', 'Product Details  Edit Order', '5', '3 days', '$50.70', 'pocket_gerbers_Y15', 'Standard PCBA: SMT02-1A', 'Assemble Both Sides', 'Customer #:', 'Product Details', '2', '3 - 4 days', '$142.16'], o = {qty: 5, pcbaQty: 2, type: 'Standard', side: 'Both', finish: 'HASL(with lead)'};
  assert.equal(totalOf(L, N), 192.86); assert.ok(sameOrder(L, N, o)); for (const d of [{qty: 10}, {pcbaQty: 5}, {type: 'Economic'}, {side: 'Top'}, {finish: 'LeadFree HASL'}]) assert.ok(!sameOrder(L, N, {...o, ...d}), JSON.stringify(d));
  const bom = bomParts('Comment,Designator,Footprint,LCSC Part #\r\n"a ""b"", c","C1, C2",x,C1525\nx,R1,y,\n'); assert.deepEqual([...bom], [['C1', 'C1525'], ['C2', 'C1525'], ['R1', '']]);
  assert.deepEqual([...bomParts('Comment,Designator,Footprint,Supplier Part\n1u,C1,C0402,c15849\nC1525,C2,C0402,C15849\n1k,R1,C0603,\n')], [['C1', 'C15849'], ['C2', '?'], ['R1', '']]);
  const one = (h, c) => bomParts(`Comment,Designator,Footprint,${h}\nx,R1,C0603,${c}\n`).get('R1');
  for (const [h, c, want] of [['LCSC Part #', 'LCSC:C25744', 'C25744'], ['LCSC Part #', 'C25744;C1', '?'], ['LCSC Part #', '25744', '?'], ['LCSC Part #', '-', ''], ['LCSC Part/Package', 'C25744', 'C25744'], ['JLCPCB Part #', 'C25744 ', 'C25744'], ['Supplier', 'LCSC', ''], ['LCSC Price', '0.01', ''], ['Package', 'C0603', ''], ['Note', 'near C12 pad', ''], ['LCSC', 'tbd', ''], ['LCSC Part #', 'N.A.', ''], ['LCSC Description', '100nF', ''], ['JLC Type', 'Basic', ''], ['JLC Rotation', '90', ''], ['Supplier Part', '296-1234-ND', ''], ['MPN', 'CL05B104KO5NNNC', ''], ['MPN', 'LCSC:C25744', 'C25744'], ['Order Code', 'C25744;C15849', '?'], ['LCSC Part Link', 'LCSC:C25744', 'C25744'], ['Link', 'https://www.lcsc.com/product-detail/x_C25744.html', 'C25744'], ['Link', 'https://example.com/C25744', ''], ['MPN', 'LCSC:C105', 'C105'], ['MPN', 'C105-X', '']]) assert.equal(one(h, c), want, `${h}: ${c}`);
  const row = (names, on, match = ['CL05', 'C1525', '100nF 0402']) => ({names, ticks: [on], match}); assert.deepEqual(leftOut([row('C1,C2', true), row(',R1', true)], bom, []), []); assert.deepEqual(leftOut([row('C1,C2', true), row('R1', false)], bom, ['R1']), ['R1']);
  for (const rows of [[], [row('C1', true), row('R1', true)], [row('C1,C2', true, ['no number']), row('R1', true)], [row('C1,C2', true), row('R1', true), row('X9', true)], [row('C1,C2', true), row('R1', true), row('R1', false)], [row('C1,C2', true), row('R1', true), row('', true)]]) assert.equal(leftOut(rows, bom, []), null);
});
test('the list on the drawing, held against the parts page before it', async () => {
  const on = (names, no, tick = true) => ({names, ticks: [tick], match: ['CL05', no, '10k 0402']}), rows = [on('C1,C2', 'C1525'), on(',R1', 'C25744'), on('R2', 'C25744', false)];
  const at = (names, part, open = false) => ({names, part, open}), C = at('C1,C2', 'C1525'), R = at('R1', 'C25744'); assert.deepEqual(misplaced([at('C2', 'C1525'), R, at('C1', 'C1525')], rows), []);
  for (const [list, ...words] of [[[C, R]], [[C], 'R1 is missing'], [[C, at('R1', 'C99999')], 'R1 was matched with C25744, and here it is C99999'], [[C, at('R1', '')], 'R1 was matched with C25744, and here it is without a number'],
    [[C, R, R], 'R1 is there twice'], [[C, R, at('R2', 'C25744')], 'R2 was not ticked'], [[C, R, at('X9', 'C1')], 'X9 was not ticked'], [[C, at('R1', 'C25744', true)], 'R1 has an empty box beside it'],
    [[C, R, at('', '', true)], 'a row without a designator has an empty box beside it'], [[], 'C1 is missing', 'C2 is missing', 'R1 is missing']]) assert.deepEqual(misplaced(list, rows), words);
  for (const list of [[C], [C, R], [C, R, at('R2', 'C25744')]]) assert.deepEqual(misplaced(list, rows, new Set(['R1', 'R2'])), []);   // these may be on it or not
  // [the side it starts on, what each side lists, parts on both sides?, what comes out, the sides that were pressed]; `null` is a side whose button does nothing
  for (const [first, sides, both, out, pressed] of [['Top', {Top: [C, R], Bottom: []}, false, [C, R], []], ['Top', {Top: [C], Bottom: [R]}, true, [C, R], ['Bottom', 'Top']], ['Bottom', {Top: [C], Bottom: [R]}, true, [R, C], ['Top', 'Bottom']],
    ['Top', {Top: [], Bottom: [C, R]}, false, [C, R], ['Bottom', 'Top']], ['', {Top: [C], Bottom: [R]}, false, [C, R], ['Top', 'Bottom']], ['Top', {Top: [C, R], Bottom: null}, true, [C, R], ['Bottom', 'Top']]]) {
    let side = first; const did = [], view = async want => { if (want) { did.push(want); if (sides[want]) side = want; } return {side, list: sides[side] || []}; };
    assert.deepEqual(await allPlaced(view, both, rows), out); assert.deepEqual(did, pressed);
  }
});
test('parts lists another agent found the check read wrongly', () => {   // each went on with a wrong part or a part not fitted before 25 December
  const H = 'Comment,Designator,Footprint,LCSC Part #\n', at = (match, names = 'R1', ticks = [true]) => ({names, ticks, match}), OK = at(['CL05', 'C25744', '10k 0402']), BAD = at(['CL05', 'C99999', '10k 0402']);
  const go = (text, rows, dnp = []) => leftOut(rows, bomParts(text), dnp), one = (h, c) => `Comment,Designator,Footprint,${h}\n10k,R1,R0402,${c}\n`;
  // marked as not fitted in the BOM: it stops if placed, and goes on once the card says it is left out
  for (const t of ['Reference,Value,Datasheet,Footprint,Qty,DNP\nR1,10k,~,R_0402,1,DNP\n', 'Reference,Value,LCSC,DNP\nR1,10k,C25744,DNP\n', 'Reference,Value,LCSC,DNP\nR1,10k,C25744,1\n', H + '10k,R1,R0402,DNP\n', H + '10k,R1,R0402,C25744 (DNP)\n', 'Comment,Designator,LCSC,Fitted\n10k,R1,C25744,Not Fitted\n', 'Comment,Designator,LCSC,Populate\n10k,R1,C25744,No\n']) { assert.equal(go(t, [OK]), null, t); assert.deepEqual(go(t, [at([], 'R1', [false])], ['R1']), ['R1'], t); }
  for (const c of ['', '0', 'No', 'false']) assert.deepEqual(go(`Reference,Value,LCSC,DNP\nR1,10k,C25744,${c}\n`, [OK]), [], c);
  // two rows for one part, the table naming a part twice, two ticks, a part with no designator, a second designator column
  for (const c of ['', 'C99999', 'C25744']) assert.equal(go(H + `10k,R1,R0402,C25744\n10k,R1,R0402,${c}\n`, [BAD]), null, c);
  assert.deepEqual(go(H + '10k,"R1,R1",R0402,C25744\n', [OK]), []);
  for (const rows of [[OK, OK], [at(OK.match, 'R1,R1')], [at(OK.match, 'R1', [true, true])]]) assert.equal(go(H + '10k,R1,R0402,C25744\n', rows), null); assert.equal(go(H + '10k,R1,R0402,\n', [OK, BAD]), null); assert.equal(go(H + '10k,R1,R0402,C25744\n', [at(OK.match, 'R1', [true, true])], ['R1']), null);
  assert.equal(go(H + '10k,R1,R0402,C25744\nLM358,,SOIC8,C7950\n', [OK]), null); assert.equal(go(H + 'LM358,,SOIC8,C7950\n', []), null); assert.equal(go(H, []), null); assert.deepEqual(go(H + '10k,R1,R0402,C25744\n,,,\n', [OK]), []);
  assert.equal(go('Comment,Top Designator,Bottom Designator,LCSC\n10k,R1,R2,C25744\n', [OK]), null); assert.deepEqual(go('Comment,Top Designator,Bottom Designator,LCSC\n10k,R1,R2,C25744\n', [at(OK.match, 'R1,R2')]), []);
  // a number under an odd heading or written oddly: never read as none
  const odd = {LCSC_PN: ['25744', 'LCSC:C25744', 'C25744;C1525', 'C25744 (Basic)'], JLCPCB_ID: ['C25744 / C1525'], 'Supplier Part': ['LCSC-C25744', 'LCSC 25744', 'C 25744', 'JLC C105', '\u042125744'], Distributor: ['LCSC C25744', 'LCSC: C25744'], 'Distributor PN': ['LCSC C25744'], 'LCSC Ref': ['LCSC: C25744'], Notes: ['LCSC C25744', 'LCSC: C25744'], Remark: ['LCSC C25744'], Source: ['https://www.lcsc.com/product-detail/C25744.html'], Description: ['10k LCSC C25744'],
    'LCSC Part Number and Description': ['C25744 10k 1%'], 'LCSC Stock Code': ['25744'], 'LCSC Part # (Basic type)': ['25744'], 'Package / LCSC': ['C25744'], 'LCSC Footprint/Part': ['C25744']};
  for (const [h, l] of Object.entries(odd)) for (const c of l) assert.equal(go(one(h, c), [BAD]), null, `${h}: ${c}`);
  for (const [h, c] of [['LCSC_PN', 'C25744 (Basic)'], ['Supplier Part', 'LCSC-C25744'], ['Notes', 'LCSC: C25744'], ['Package / LCSC', 'C25744'], ['Source', 'https://www.lcsc.com/product-detail/C25744.html'], ['Description', '10k LCSC C25744']]) assert.deepEqual(go(one(h, c), [OK]), [], `${h}: ${c}`);
  assert.equal(go('Comment,Designator,Supplier,Supplier Part\n10k,R1,LCSC,25744\n', [BAD]), null);
  // the second round, on the check as first rewritten
  const odd2 = {'Part (LCSC)': ['25744'], 'Part # (LCSC)': ['25744', 'C105 basic'], 'Number (LCSC)': ['25744', 'C25744 basic'], 'JLCPCB Basic Part #': ['25744'], 'LCSC Part #/MPN': ['25744'], 'LCSC or Mfr Part #': ['25744'], 'LCSC Part Number / Package': ['25744'], 'Supplier Part': ['C25744 https://example.com/ds.pdf', 'LCSCC25744'], 'LCSC P/N': ['25744'], 'LCSC Stock #': ['25744'], LCSCPN: ['25744'], Notes: ['LCSC P/N 25744', 'LCSC code 25744', 'LCSC ID: 25744', '25744 (LCSC)', 'C105 (LCSC)', 'LCSC basic C105', 'C25744-LCSC']};
  for (const [h, l] of Object.entries(odd2)) for (const c of l) assert.equal(go(one(h, c), [BAD]), null, `${h}: ${c}`);
  for (const h of ['P/N', 'Stock No', 'Catalog #']) assert.equal(go(`Comment,Designator,Supplier,${h}\n10k,R1,LCSC,25744\n`, [BAD]), null, h);
  for (const c of ['10k_DNP', 'DNP_10k', '10kDNP', 'D.N.P.', 'do-not-populate', "Don't populate", 'NoPop', 'no pop', 'DNM', 'DNL', 'DNS', 'NF', 'NP', 'NC', 'not assembled', 'do not assemble', 'Do not load', 'not stuffed', 'not used', 'omit']) assert.equal(go(`Value,Designator,LCSC\n${c},R1,C25744\n`, [OK]), null, c);
  const col = (h, c) => go(`Value,Designator,LCSC,${h}\n10k,R1,C25744,${c}\n`, [OK]);
  for (const [h, c] of [...['Fitted?', 'Populate?', 'Install', 'Installed', 'Assembly', 'Placement', 'Mounting', 'Stuff', 'Load'].map(h => [h, 'No']), ['Fitted', 'Not'], ['Fitted', 'X'], ['Fitted', 'Unfitted'], ['Populated', 'None'], ['Do Not Assemble', 'Yes'], ['Exclude', 'Yes'], ['Exclude from board', 'Excluded from board'], ['Qty', '0']]) assert.equal(col(h, c), null, `${h}: ${c}`);
  for (const [h, c] of [...['n/a', 'none', 'Fitted', 'Fit', 'Populate', 'Place', 'F', '-', '~'].map(c => ['DNP', c]), ['Fitted', 'Yes'], ['Assembly', 'SMT'], ['Qty', '10'], ['Notes', 'Secure DNS module'], ['Notes', 'JLC 500 in stock'], ['Datasheet', 'https://datasheet.lcsc.com/lcsc/2304140030_x.pdf']]) assert.deepEqual(col(h, c), [], `${h}: ${c}`);
  for (const t of ['Part Number,Designator,Manufacturer,Supplier,Supplier Part Number\n0402WGF1002TCE,R1,UNI-ROYAL,LCSC,C25744\n', 'Part,Designator,Footprint,Supplier,Supplier Part\n10k,R1,R0402,LCSC,C25744\n', 'Comment,Designator,Supplier 1,Supplier Part Number 1,Supplier 2,Supplier Part Number 2\n10k,R1,LCSC,C25744,Digi-Key,311-10.0KLRCT-ND\n', 'Designator,Value,Manufacturer,Reference,LCSC\nR1,10k,UNI-ROYAL,0402WGF1002TCE,C25744\n', ...['Total,,1,,0.01', 'PCB,,1,,', 'Approved by,,J. Smith,,', '2,,,0,'].map(l => `Comment,Designator,Quantity,LCSC,Price\n10k,R1,1,C25744,0.01\n${l}\n`)]) { assert.deepEqual(go(t, [OK]), [], t); assert.equal(go(t, [BAD]), null, t); }
  assert.deepEqual(['49.9R 1W 2512 (DNP=hi-Z opt)', 'DNP trim', '56k DNP (15 V)'].map(c => go(`Comment,Designator,LCSC\n${c},R1,C25744\n`, [OK])), [null, null, null]);   // from our own boards
  for (const t of ['Designator,Value,Distributor,Distributor PN,Stock at check\nR1,10k,LCSC,C25744,11800 (LCSC)\n', 'Designator,Value,Description,LCSC\nR1,10k,"LCSC stock 6: or use the other (C42400188)",C25744\n', 'Ref,Qty,Value,MPN,LCSC,Stock,Link\nR1,1,10k,0402WGF1002TCE,C25744,"5,700",https://www.lcsc.com/product-detail/C25744.html\n']) { assert.deepEqual(go(t, [OK]), [], t); assert.equal(go(t, [BAD]), null, t); }
  for (const c of ['2.2 nF C0G 1%', '100nF', '100 NF 50V', '4.7nF/50V', '1 nF', '10nH', 'NCP1117', 'Connector']) for (const h of ['Value', 'Comment']) assert.deepEqual(go(`${h},Designator,LCSC\n${c},R1,C25744\n`, [OK]), [], c);
  assert.deepEqual(go('Designator,Description,LCSC\nR1,MLCC 100 pF 50 V: pick a JLC Basic part at order,\n', [OK]), []);
  // the third
  for (const c of ['NO STUFF', '10k NO_STUFF', 'NOSTUFF', 'No Fit', 'No Load', 'no mount', '10k NC', 'NC/10k', '0R(NC)', '10k/NF', '10k DNS', 'N/C', 'N/F', 'NI', 'NM', 'Unmounted', 'unstuffed', 'DNP10k']) assert.equal(go(`Value,Designator,LCSC\n${c},R1,C25744\n`, [OK]), null, c);
  for (const [h, c] of [['In BOM', 'No'], ['Include in BOM', 'No'], ['On Board', 'No'], ['SMT', 'No'], ['No Stuff', 'Yes'], ['NoStuff', 'x']]) assert.equal(col(h, c), null, `${h}: ${c}`);
  for (const h of ['Populate', 'Fitted']) { const t = `Value,Designator,LCSC,${h}\n10k,R1,C25744,\n1u,C1,C1525,`, rows = [OK, at(['C1525'], 'C1')]; assert.equal(go(t + 'Yes\n', rows), null, h); assert.deepEqual(go(t + '\n', rows), [], h); }
  for (const [h, c] of [['JLCPCB Basic Part #', 'C 25744'], ['LCSC Part Number and Name', '25744 res']]) assert.equal(go(one(h, c), [BAD]), null, `${h}: ${c}`);
  for (const u of ['https://datasheet.lcsc.com/lcsc/1811081616_UNI-ROYAL-0402WGF1002TCE.pdf', 'https://atta.szlcsc.com/upload/public/pdf/source/20200306/C422600_B6DD.pdf', 'https://item.szlcsc.com/8143.html']) for (const t of ['Comment,Designator,Datasheet,Supplier Part\n10k,R1,U,C25744\n', 'Reference,Value,Datasheet,Footprint,Qty,DNP\nR1,10k,U,R_0402,1,\n']) assert.deepEqual(go(t.replace('U', u), [OK]), [], u);
  assert.deepEqual(col('Exclude from Simulation', 'Excluded from simulation'), []); assert.deepEqual(go('ID,Name,Designator,Footprint,Supplier,Supplier Part\n100,10k,R1,R0402,LCSC,\n', [OK]), []);
  // the right part, stopped for nothing before: a footprint or a maker's part that looks like the factory's number, and columns that say something else about the part
  for (const [h, c] of [['LibRef', 'C1206'], ['Pattern', 'C1206'], ['Device', 'C1206'], ['MPN', 'C1815'], ['LCSC Link', 'https://www.lcsc.com/product-detail/x_CJ-C1815_C25744.html'], ['LCSC Part Name', '10k 0402'], ['LCSC Manufacturer Part', '0402WGF1002TCE'], ['JLCPCB Part Library', 'Basic'], ['JLCPCB Basic Part', 'Yes'], ['LCSC Part # Alt', 'C1525']]) assert.deepEqual(go(`Comment,Designator,LCSC Part #,${h}\nC1815,R1,C25744,${c}\n`, [OK]), [], `${h}: ${c}`);
  assert.deepEqual(go(H + '10k,R1,R0402,C25744\n', [at(['C25744', '100nF C1206'])]), []); assert.equal(go(H + '10k,R1,R0402,C25744\n', [at(['100nF C1206'])]), null); assert.equal(go(H + '10k,R1,R0402,C1206\n', [OK]), null);
});
test('as shipped it opens nothing where nobody has signed in, whatever it is given', () => {
  const dir = `${T}/cli`; fs.mkdirSync(dir); const file = fileURLToPath(new URL('../cart_fill.mjs', import.meta.url)), go = input => JSON.parse(spawnSync(process.execPath, [file, '--rules', 'x'], {input, encoding: 'utf8', timeout: 20e3, env: {HOME: dir, PATH: dir}}).stdout);
  const r = go(JSON.stringify({dir, name: 'ord_0123456789_a', options: OPT, facts: FACTS, rules: RULES, profile: `${dir}/p`, at: {}}) + '\n'); assert.equal(r.code, 'signed-out'); assert.ok(!fs.existsSync(`${dir}/p`)); assert.ok(!fs.existsSync(`${dir}/.config`));
  for (const bad of ['', 'x\n', '{}\n']) assert.ok(CODES.includes(go(bad).code));
});
