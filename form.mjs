// form.mjs - how JLC's quote form is read, once for both tools: order.mjs (an agent watches) and cart_fill.mjs (nobody watches).
// It holds strings that run in the page, and one rule about what the shop asks back. It imports nothing and presses nothing.
const J = JSON.stringify;

// The board's half of the form. The price list beside it repeats a row's name ("Surface Finish $0.00"), for some rows only once the choice costs
// something, so a row is only ever looked for in here.
export const PCB = `(document.querySelector('.home-orderadd-pcb')||document.createElement('i'))`;

// ---- what runs in the page. Text is compared whole, with runs of spaces as one.
export const LIB = `const T=e=>(e.innerText??'').replace(/\\s+/g,' ').trim(), seen=e=>!!e&&e.getClientRects().length>0&&getComputedStyle(e).visibility!=='hidden',
  all=(s,r=document)=>[...r.querySelectorAll(s)].filter(seen), DLG='.el-dialog,.el-message-box,.el-drawer,[role=dialog],[role=alertdialog],[aria-modal=true]', dialogs=()=>all(DLG).filter((d,i,a)=>!a.some(o=>o!==d&&o.contains(d))),
  buttons=(name,dlg)=>(dlg===null?all('button,.el-button').filter(b=>!b.closest(DLG)):dialogs().filter(d=>T(d).includes(dlg)).flatMap(d=>all('button,.el-button',d))).filter((b,i,a)=>T(b)===name&&!a.some(o=>o!==b&&o.contains(b))),
  leaf=(name,r=document)=>all('*',r).filter(e=>T(e)===name&&![...e.children].some(c=>seen(c)&&T(c)===name)), lines=e=>(e.innerText||'').split(/[\\n\\t]+/).map(s=>s.trim()).filter(Boolean),
  row=(label,r=document)=>{const l=leaf(label,r); if(l.length!==1) return null; let e=l[0]; for(let i=0;i<6&&e.parentElement;i++){e=e.parentElement; if(T(e)!==label) return {l:l[0],e}} return null},
  dark=e=>{for(let i=0;i<4&&e;i++,e=e.parentElement){const s=getComputedStyle(e),n=(s.backgroundColor.match(/[\\d.]+/g)||[]).map(Number),solid=n.length>=3&&(n[3]??1)>.5;
    if(solid&&Math.max(n[0],n[1],n[2])<120) return true; if(/rgb\\(\\s*(0|[2-5]\\d)\\s*,\\s*\\d+\\s*,\\s*2\\d\\d/.test(s.color+s.borderColor)) return true; if(solid) return false} return false},
  off=e=>{for(let i=0;i<4&&e;i++,e=e.parentElement) if(e.disabled||e.getAttribute('aria-disabled')==='true'||/(^|\\s)(is-)?disabled(\\s|$)/.test(e.getAttribute('class')||'')) return true; return false};`;

// A choice in a row of the form: the row by its whole label, the choice by its whole name, or the next name in the list if that one isn't there.
// Gives the list of what matches; only a list of one is a choice. `loose`: when no whole name is there, whatever starts with it.
export const choice = (label, names, inside = PCB, loose = false) => `(()=>{const R=row(${J(label)},${inside}); if(!R) return [];
  for(const n of ${J(names)}) for(const a of [leaf(n,R.e)${loose ? `,all('*',R.e).filter(e=>T(e).startsWith(n)&&![...e.children].some(c=>seen(c)&&T(c).startsWith(n)))` : ''}]){const f=a.filter(e=>e!==R.l); if(f.length) return f} return []})()`;
// Whether that choice shows as taken: filled dark grey, or blue as the form drew it before 12-2026. A mouse over a choice can turn it blue too, so move it away first.
export const taken = js => `(()=>{const a=${js}; return a.length===1&&!off(a[0])&&dark(a[0])})()`;

// Where to press the one element `js` gives: its middle, once that element is what lies there. Null when there is none or several, when it is greyed out, or
// when something covers it; then it scrolls it into view, so ask again.
export const middle = js => `(()=>{const a=${js}; if(a.length!==1||off(a[0])) return null; const r=a[0].getBoundingClientRect(),x=r.x+r.width/2,y=r.y+r.height/2,t=document.elementFromPoint(x,y); return t&&(a[0].contains(t)||t.contains(a[0])&&!t.closest(DLG)&&T(t)===T(a[0]))?[x,y]:(a[0].scrollIntoView({block:'center',behavior:'instant'}),null)})()`;

// The dialog the shop offers the layups in, for a board of that many layers, and whatever is open besides it. The question about the thickness opens on top
// of that dialog, which stays open until the answer (28 Dec 2026); it may also come alone, for a layup taken from a row of the form.
export const layupDialog = layers => `dialogs().filter(d=>leaf('Layer Stackup',d).length===1&&lines(d).some(l=>/^Layers: ${layers}\\b/.test(l)))`;
export const besides = js => `(()=>{const own=${js}.flatMap(d=>leaf('Layer Stackup',d)), a=all(DLG).filter(d=>!own.some(h=>d.contains(h))); return a.filter(d=>!a.some(o=>o!==d&&o.contains(d)))})()`;

// The thickness the form is set to, in mm; null when the row isn't there or none or two of its choices show as taken.
export const THICKNESS = `(()=>{const R=row('PCB Thickness',${PCB}); if(!R) return null; const a=[...new Set(all('*',R.e).filter(e=>/^[\\d.]+ ?mm$/.test(T(e))&&!off(e)&&dark(e)).map(T))]; return a.length===1?parseFloat(a[0]):null})()`;
// Some layups come out a little thicker or thinner than the form says, and the shop asks: "... is 1.6542mm(tolerance ±10%), not 1.6mm. If you cannot
// accept this difference of 0.05mm ...". Yes is right while every thickness it names is within 10% of the form's, and the difference it names is too.
// It is right for that question alone: with any other number, a price or a delay in it, the shop asks for something else as well.
const MORE = /\d|[$€£¥₹]|\b(fees?|charg(e|es|ed)|costs?|pric(e|es|ed|ing)|pay(s|ing|ments?)?|paid|surcharges?|extra|additional|more|refund(s|ed)?|discount(s|ed)?|USD|EUR|GBP|CAD|AUD|CNY|RMB|days?|hours?|weeks?|delay(s|ed)?)\b/i;
export function smallDifference(text, mm) {
  if (MORE.test(text.replace(/\bJLC[0-9A-Z]+(-[0-9A-Z]+)*\b|±\s*10\s*%|(?<![\d.])\d+(\.\d+)?\s*mm\b/gi, ' '))) return false;
  const GAP = /difference(?: of| is|:)?\s*([\d.]+)\s*mm/gi, near = v => v <= mm * 0.1 + 1e-9;
  const said = [...text.replace(GAP, '').matchAll(/([\d.]+)\s*mm/gi)].map(m => +m[1]), gaps = [...text.matchAll(GAP)].map(m => +m[1]);
  return said.length > 0 && said.every(v => near(Math.abs(v - mm))) && gaps.every(near);
}

// An amount of money as the shop writes it, and the quote page's total: null until there is one ("--", "$0.00").
export const MONEY = /^(?:US|CA|AU|C|A)?[$€£]\s?((?:\d{1,3}(?:,\d{3})+|\d{1,7})\.\d\d)$/;
export const TOTAL = `(t=>${MONEY}.test(t)&&/[1-9]/.test(t)?t:null)((/(?:^|\\n)\\s*Total Price:?\\s*(\\S+)/.exec(document.body.innerText)||[])[1]||'')`;
