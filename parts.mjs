// JLC's page of matched parts held against the BOM: what the BOM asks for, what the page shows, and what differs. Both tools use it, cart_fill.mjs and order.mjs.
const J = JSON.stringify;
// The page's rows, for a page that has form.mjs's LIB: {names, ticks, match}, match being the lines of the row's Matched Part Detail.
export const ROWS = `(()=>{const at=[...new Set(all('th').filter(h=>T(h)==='Matched Part Detail').map(h=>h.cellIndex))]; const who=[...new Set(all('th').filter(h=>/^((Top|Bottom) )?Designator$/.test(T(h))).map(h=>h.cellIndex))]; return all('tbody tr').filter(r=>r.children.length>1||all('.el-checkbox__input',r).length).map(r=>({names:who.map(i=>r.children[i]?T(r.children[i]):'').join(','),ticks:all('.el-checkbox__input',r).map(i=>i.classList.contains('is-checked')),match:at.length===1&&r.children[at[0]]?lines(r.children[at[0]]):[]}))})()`;

// Designator -> the factory's part number the BOM asks for: '' when it gives none, '?' when it can't be told: two numbers, a number not written like the
// factory's in a place for them, two rows for one part, or a part the BOM itself marks as not fitted. '?' never equals a match, so such a part goes on only
// when it is left out and the card says so. In doubt it is '?': a needless stop costs the owner a look, a wrong part costs the board.
const PART = /^C[1-9]\d*$/, NONE = /^(|[-–—~.?/0]+|n\.?\/?a\.?|none|tbd)$/i, NUM = /part|\bno\b|num|#|code|\bid\b|sku|pn\b|p\/n|\bref\b/i, TAG = /lcsc|jlc/i;
const ABOUT = /price|cost|stock(?! ?(code|no|num|#))|qty|quantity|link|url|footprint|package|desc|categ|type|class|rotation|status|name|manuf|mfr|mpn|library|basic|\balt/i, MPN = /mpn|mfr|manuf/i;
const OURS = h => TAG.test(h) && !ABOUT.test(h) && (NUM.test(h) || /^(lcsc|jlc(pcb)?)$/i.test(h)), ANY = h => !ABOUT.test(h) && /part|supplier|order|sku|code|vendor|distributor/i.test(h);   // a column for the factory's numbers; for any shop's
const SIZES = /^C(1005|1206|1210|1608|1808|1812|1825|2010|2012|2220|2225|2512|3216|3225|4520|4532|5750)$/;   // package names written like a number
const plain = t => t.replace(/_/g, ' ').replace(/[(（]([^)）]*)[)）]/g, (_, x) => TAG.test(x) ? ` ${x} ` : ' ').replace(/\s+/g, ' ').trim();   // "LCSC_PN", "LCSC Part # (Basic type)", "Part # (LCSC)"
// Not fitted: said in any cell, or by a column of its own ("DNP", "Exclude from board", "Fitted?", a quantity of 0).
const OFF = /(?<![a-z]{2})dn[pfilm](?![a-z])|\b(do not|don ?t|not) (be )?(populated?|placed?|fit(ted)?|stuff(ed)?|mount(ed)?|install(ed)?|assembled?|load(ed)?|used?)\b|\b(un(populated|fitted|mounted|stuffed)|no ?(pop|stuff|fit|load|mount)|omit(ted)?)\b|^(dns|n ?[fpcim])$/i, BESIDE = /(?<![A-Za-z0-9])([Dd][Nn][Ss]|[Nn] ?[Cc]|(?<!\d ?)N ?F)(?![A-Za-z0-9])/;   // "10k NC", in the value's column only; "2.2 nF" is a capacitor
const SEAT = /^(is )?(populated?|population|fit(ted)?|install(ed)?|assembl(y|ed?)|place(d|ment)?|mount(ed|ing)?|stuff(ed)?|load(ed)?|(include )?(in|on) (bom|board)|smt)$/i, NO = /^(0|no?|not|false|x|none|unfitted)$/i, YES = /^(0|no?|false|none|n ?\/? ?a|f|fit(ted)?|populated?|placed?|)$/i;
const words = t => t.replace(/\b([a-z])\.(?=[a-z]\b)/gi, '$1').replace(/[_\-.?'’~]+/g, ' ').replace(/\s+/g, ' ').trim();
const offCell = (h, c) => { h = words(h); c = words(c).replace(/[/|]+/g, ' ').trim(); return OFF.test(c) || /^(comment|value)\b/i.test(h) && BESIDE.test(c) || (OFF.test(h) || /exclude(?!.*sim)/i.test(h)) && !YES.test(c) || SEAT.test(h) && NO.test(c) || /^(qty|quantity)\b/i.test(h) && c === '0'; };
// The numbers in one cell, '?' for one that can't be read.
function cellParts(h, cell) {
  if (/datasheet/i.test(h)) return [];   // a maker's paper, often kept at the factory's shop under another number
  let t = cell.trim().toUpperCase().replace(/С/g, 'C'), out = []; const all = r => t.match(r) || [];   // a Cyrillic letter that looks like C
  if (OURS(h)) return NONE.test(t) ? [] : (out = all(/(?<![A-Z0-9])C[1-9]\d*(?![A-Z0-9])/g)).length ? out : ['?'];
  t = t.replace(/(HTTPS?:|WWW\.)[^\s;,]*/g, u => {   // the part's page at the factory's shop: its number comes last, after the maker's
    const find = s => s.match(/(?<![A-Z0-9])C[1-9]\d{2,}(?![A-Z0-9])/g) || []; if (TAG.test(h + u)) out.push(...([find(u.split(/[?#]/)[0]), find(u)].find(l => l.length)?.slice(-1) || (/\d{3}/.test(u) ? ['?'] : []))); return ' '; }).trim();
  if (TAG.test(t)) {
    t = t.replace(/LCSC|JLC(PCB)?/g, ' @ ').replace(/-/g, ' '); const l = [...all(/(?<![A-Z0-9])C[1-9]\d{2,}(?![A-Z0-9])/g), ...all(/(?<=@[^A-Z0-9]*)C[1-9]\d*(?![A-Z0-9])/g)];
    return out.concat(l.length ? l : /(?<![A-Z0-9.])[1-9]\d{3,}(?![A-Z0-9])/.test(t) ? '?' : []);
  }
  if (PART.test(t)) return !TAG.test(h) && /footprint|package/i.test(h) || SIZES.test(t) && /footprint|package|pattern|device|libref|library|symbol|case|size/i.test(h) ? out : out.concat(t);
  if (TAG.test(h)) { const l = all(/(?<![A-Z0-9-])C[1-9]\d{2,}(?![A-Z0-9-])/g); return out.concat(l.length || !NUM.test(h) || !/(?<![A-Z0-9.])[1-9]\d{2,}(?![A-Z0-9])/.test(t) ? l : '?'); }
  return ANY(h) || MPN.test(h) ? out.concat(all(/(?<![A-Z0-9-])C[1-9]\d{3,}(?![A-Z0-9-])/g), /(?<![A-Z0-9])C\s+[1-9]\d{3,}(?![A-Z0-9])/.test(t) ? '?' : []) : out;
}
export function bomParts(text) {
  const rows = []; let row = [''], q = false;   // the package's own copy: plain commas and quotes
  for (let i = 0; i < text.length; i++) { const c = text[i]; if (q) { if (c !== '"') row[row.length - 1] += c; else if (text[i + 1] === '"') { row[row.length - 1] += c; i++; } else q = false; }
    else if (c === '"') q = true; else if (c === ',') row.push(''); else if (c === '\n') { rows.push(row); row = ['']; } else if (c !== '\r') row[row.length - 1] += c; }
  if (row.length > 1 || row[0]) rows.push(row);
  const head = (rows.shift() || []).map(plain), out = new Map(), named = head.some(t => /designator/i.test(t)), first = head.findIndex(t => /^ref/i.test(t)), isAt = i => named ? /designator/i.test(head[i]) : i === first;
  if (!named && first < 0) return out;
  const seats = head.map((h, i) => SEAT.test(words(h)) && rows.some(r => (r[i] || '').trim()));   // a "Fitted" column that is used: blank says no
  for (const r of rows) {
    const names = [...new Set(r.flatMap((c, i) => isAt(i) ? c.split(/[,;\s]+/).filter(Boolean) : []))], cells = r.map((c, i) => [head[i] || '', c]).filter(([, c], i) => !isAt(i) && c.trim());
    const ours = cells.filter(([h]) => OURS(h)).flatMap(([h, c]) => cellParts(h, c));
    // Once the factory's own column gives a number, a maker's part or a footprint that happens to look like one (C1815, C1206) says nothing, nor does another part named in a note.
    const more = cells.filter(([h, c]) => !OURS(h) && (!ours.length || /link|url/i.test(h) || ANY(h) && !MPN.test(h) && !TAG.test(h))).flatMap(([h, c]) => cellParts(h, c)).filter((n, _, l) => n !== '?' || !ours.length && !l.some(m => m !== '?'));
    const no = [...new Set([...ours, ...more])];
    if (!no.length && cells.some(([, c]) => /^(lcsc|jlc(pcb)?)\b/i.test(c.trim())) && cells.some(([h, c]) => !/^(id|no|#|item.*)$/i.test(h) && (ANY(h) || NUM.test(h) || /stock|catalog/i.test(h)) && /^[1-9]\d{2,}$/.test(c.trim()))) no.push('?');   // "Supplier: LCSC" beside "25744"
    if (!names.length && (no.length || cells.some(([h]) => /comment|value|^part/i.test(h)) && cells.some(([h]) => /footprint|package/i.test(h)))) out.set('', '?');   // a part with no place on the board: nothing can stand for it, so the run stops
    for (const d of names) out.set(d, out.has(d) || no.length > 1 || cells.some(c => offCell(...c)) || seats.some((s, i) => s && !(r[i] || '').trim()) ? '?' : no[0] || '');
  }
  return out;
}
// The factory numbers in one Matched Part Detail; a package name written like one counts only when it is the number wanted.
const numbers = (match, want) => [...new Set(match.join(' ').match(/\bC[1-9]\d{2,}\b/g) || match.filter(t => PART.test(t)))].filter(t => t === want || !SIZES.test(t));
// The factory's table of parts held against the BOM. rows: ROWS, read from the page. `left` is what it leaves out, `wrong` what is not as the BOM and `dnp` have it,
// in words: a part missing, unknown, there twice, swapped, or placed though dnp says not to.
export const namesIn = t => t.split(/[,;\s]+/).filter(Boolean);
export function compare(rows, bom, dnp) {
  const placed = new Set(), not = new Set(), may = new Set(dnp.flatMap(namesIn)), wrong = []; if (!bom.size) return {left: [], wrong: ['the BOM has no column of designators this can read (it reads a CSV)']};
  for (const r of rows) {
    const names = namesIn(r.names), on = r.ticks[0], shows = r.match.join(' '); if (!names.length && !r.ticks.length) continue;
    if (!names.length || r.ticks.length > 1) wrong.push(`${names.join(',') || 'a row without a designator'}: ${r.ticks.length} boxes, ${shows || 'no part'}`);
    for (const d of names) {
      if (!bom.has(d)) { wrong.push(`${d} is not in the BOM`); continue; }
      if (placed.has(d) || not.has(d)) wrong.push(`${d} is there twice`);
      (on ? placed : not).add(d); if (!on) continue;
      const want = bom.get(d), no = numbers(r.match, want);
      if (!shows || /no part/i.test(shows)) wrong.push(`${d} has no part`);
      else if (want === '?') wrong.push(`${d}: which part the BOM asks for can't be told, and the page shows ${no.join(', ') || shows}`);
      else if (want && J(no) !== J([want])) wrong.push(`${d}: the BOM asks for ${want}, and the page shows ${no.join(', ') || shows}`);
    }
  }
  const left = [...bom.keys()].filter(d => !placed.has(d));
  return {left, wrong: [...wrong, ...left.filter(d => !may.has(d)).map(d => `${d} is ${not.has(d) ? 'not ticked' : 'missing'}`), ...[...may].filter(d => placed.has(d)).map(d => `${d} is placed, though it was to be left out`)]};
}
// The next page draws the board and lists what goes on it, one side at a time ("Top Designator", "JLCPCB Part #", Comment, Footprint; read on 28 Dec 2026).
// The side on show ('' while there is no such list) and its rows; `open`: an empty box beside a part.
export const PLACED = `(()=>{const at=re=>[...new Set(all('th').filter(h=>re.test(T(h))).map(h=>h.cellIndex))],who=at(/^(Top|Bottom) Designator$/),no=at(/^JLCPCB Part ?#$/),box=r=>all('.el-checkbox__input',r); return {side:(all('th').map(h=>/^(Top|Bottom) Designator$/.exec(T(h))).find(Boolean)||[])[1]||'',list:all('tbody tr').filter(r=>r.children.length>1||box(r).length).map(r=>({names:who.map(i=>r.children[i]?T(r.children[i]):'').join(','),part:no.length===1&&r.children[no[0]]?T(r.children[no[0]]):'',open:box(r).some(i=>!i.classList.contains('is-checked'))}))}})()`;
// The list of the whole board. `view(side)` shows that side and gives PLACED once it holds still; `view()` gives it as the page came. The other side is looked at too for a
// board with parts on both, and when a part is missing from the first: nobody has seen yet which side the page starts on for a board with parts on the back only.
export async function allPlaced(view, both, rows, may) {
  const {side, list} = await view(), whole = [...list]; if (!both && !misplaced(list, rows, may).some(w => w.endsWith(' is missing'))) return whole;
  for (const other of ['Top', 'Bottom']) if (other !== side) { const v = await view(other); if (v.side === other) whole.push(...v.list); }
  if (side) await view(side); return whole;
}
// That list held against the parts page before it, in words: every part ticked there is on it once, with the number it was matched with, and no other part is. `may`: the parts that may be on it or not.
export function misplaced(list, rows, may = new Set()) {
  const was = new Map(rows.flatMap(r => namesIn(r.names).map(d => [d, r]))), seen = new Set(), wrong = [];
  for (const {names, part, open} of list) {
    if (open) wrong.push(`${names || 'a row without a designator'} has an empty box beside it`);
    for (const d of namesIn(names)) {
      if (seen.has(d)) wrong.push(`${d} is there twice`); seen.add(d); const r = was.get(d), no = r ? numbers(r.match, part) : [];
      if (!r?.ticks[0] && !may.has(d)) wrong.push(`${d} was not ticked`);
      else if (part ? !no.includes(part) : no.length && r.ticks[0]) wrong.push(`${d} was matched with ${no.join(', ') || r?.match.join(' ') || 'nothing'}, and here it is ${part || 'without a number'}`);
    }
  }
  return [...wrong, ...[...was].filter(([d, r]) => r.ticks[0] && !seen.has(d) && !may.has(d)).map(([d]) => `${d} is missing`)];
}
// The parts it leaves out when those are exactly `dnp`; null when anything else differs.
export const leftOut = (rows, bom, dnp) => { const {left, wrong} = compare(rows, bom, dnp); return wrong.length ? null : left; };
// The placed parts that leftOut had no number to compare with, a row of the factory's table each. null when a name isn't written like a designator or the list is
// longer than cartrun.py takes: then the owner couldn't be told, so the run stops while nothing is in the cart.
const NAME = /^[A-Za-z0-9_$+.\/-]{1,24}$/;   // "U$1" is Eagle's own
export function uncompared(rows, bom) {
  const out = rows.filter(r => r.ticks[0]).flatMap(r => {
    const names = r.names.split(/[,;\s]+/).filter(d => d && bom.get(d) === ''), no = numbers(r.match, ''); return names.length ? [{names, match: no.length === 1 && /^C[1-9]\d{0,11}$/.test(no[0]) ? no[0] : null}] : [];
  });
  return out.some(u => u.names.some(d => !NAME.test(d))) || J(out).length > 40000 ? null : out;
}
