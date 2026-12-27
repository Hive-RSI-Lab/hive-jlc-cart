// Which requests a cart run may send: a list of what is allowed, everything else is refused. Pure functions, no browser; cart_guard.mjs holds Chrome to them.
//
// A rule is one of
//   {host, path, method: 'GET'|'POST'|..., as: 'page'|'call', query, body, headers}   one exact address
//   {host, path: '/dir/', files: true}                                       scripts, styles, images, fonts and media under a folder, GET only
//   {host, path: '/dir/', files: true, fetched: true}                        and what a script reads from there by itself (its other half, a 3D model): GET, without a query
//   {host, path, drop: true}                                                 never sent, but the run goes on (a visitor counter, an icon); no path: the whole host
// as      'page' is a page load (also inside a frame), 'call' is what a page's script sends. One never passes for the other.
// query   the names allowed after the "?", as {name: true} for any value or {name: ['a', 'b']} for only these, and then it must be there. Left out: no query at all.
// body    needed on every rule that isn't GET. 'none', or {json: FIELDS} or {form: FIELDS} with FIELDS like query's. Where one address does several
//         things, the field that names the action gets a list. 'unread' lets a body through unseen (a file upload): only for an address that does one thing.
// headers the names of headers the shop's own scripts add. One that is neither here nor a browser's usual one is refused: some servers take the address
//         or the method from a header. A files rule takes any query.
// A name that isn't listed, a name given twice, or a body that can't be read is refused.
const TYPES = {page: ['Document'], call: ['XHR', 'Fetch'], files: ['Script', 'Stylesheet', 'Image', 'Font', 'Media']};
const QUIRKS = u => u.search.includes(';') || [...u.searchParams].flat().some(x => x.includes('\uFFFD'));   // some servers split at ; too, and bytes that aren't text read differently there
const plainPath = p => p.startsWith('/') && !/%2e|%2f|%5c|%25|\\|\/\/|;|\/\.\.?(\/|$)/i.test(p);
const USUAL = new Set(['accept', 'accept-language', 'accept-encoding', 'cache-control', 'content-length', 'content-type', 'cookie', 'dnt', 'if-modified-since', 'if-none-match', 'origin', 'pragma', 'priority',
  'range', 'referer', 'upgrade-insecure-requests', 'user-agent', 'x-requested-with', 'access-control-request-method', 'access-control-request-headers']);
const ROUTING = /method|original|rewrite|forward|^x-http/;   // (sec-... names can't be set by a page)
const bad = (rule, why) => { throw Error(`cart rule ${rule?.method || ''} ${rule?.host}${rule?.path}: ${why}`); };

function checkFields(rule, fields, what) {
  if (!fields || typeof fields !== 'object' || Array.isArray(fields)) bad(rule, `${what} must be {name: true or a list}`);
  for (const [k, v] of Object.entries(fields)) if (v !== true && !(Array.isArray(v) && v.length && v.every(x => x === null || ['string', 'number', 'boolean'].includes(typeof x)))) bad(rule, `${what}.${k} must be true or a list of values`);
}
// Throws on a list that can't be held to, so a slip in it stops the run before Chrome starts.
export function checkRules(rules) {
  if (!Array.isArray(rules) || !rules.length) throw Error('cart rules: the list is empty');
  for (const r of rules) {
    const known = r.drop ? ['host', 'path', 'drop'] : r.files ? ['host', 'path', 'files', 'fetched'] : ['host', 'path', 'method', 'as', 'query', 'body', 'headers'];
    for (const k of Object.keys(r)) if (!known.includes(k)) bad(r, `unknown key ${k}`);
    if (!/^[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(r.host || '') || /^[\d.]+$/.test(r.host)) bad(r, 'host must be one plain name');
    if (r.drop) {
      if (r.drop !== true || (r.path !== undefined && (typeof r.path !== 'string' || !r.path.startsWith('/')))) bad(r, 'a drop rule is {host, drop: true} with or without a path');
      if (rules.some(o => o !== r && !o.drop && o.host === r.host && (!r.path || o.path === r.path))) bad(r, 'is both dropped and allowed');
      continue;
    }
    if (typeof r.path !== 'string' || !plainPath(r.path)) bad(r, 'path must be plain and start with /');
    if (r.files) {
      if (r.files !== true || !r.path.endsWith('/')) bad(r, 'a files rule names a folder, ending in /');
      if (r.fetched !== undefined && (r.fetched !== true || r.path === '/' || /\/(api|gateway)\//i.test(r.path) || rules.some(o => o !== r && !o.files && !o.drop && o.host === r.host && o.path?.startsWith?.(r.path)))) bad(r, 'fetched is true or left out, and never for a whole host, an /api/ or a folder with pages or calls in it');
      if (r.path === '/' && rules.some(o => o.host === r.host && !o.files && !o.drop)) bad(r, 'this host also has pages or calls: name the folder its files are in');
      continue;
    }
    if (!TYPES[r.as] || r.as === 'files') bad(r, "as must be 'page' or 'call'");
    if (!['GET', 'POST', 'PUT', 'PATCH', 'DELETE'].includes(r.method)) bad(r, 'method must be named');
    if (r.query !== undefined) checkFields(r, r.query, 'query');
    if (r.headers !== undefined && !(Array.isArray(r.headers) && r.headers.every(h => /^[a-z0-9-]+$/.test(h) && !ROUTING.test(h)))) bad(r, 'headers must be a list of small-letter names, none of them one that picks an address or a method');
    if (r.method === 'GET') { if (r.body !== undefined) bad(r, 'a GET has no body'); continue; }
    if (r.body === 'none' || r.body === 'unread') continue;
    const kinds = Object.keys(r.body || {});
    if (kinds.length !== 1 || !['json', 'form'].includes(kinds[0])) bad(r, "body must be 'none', 'unread', {json: ...} or {form: ...}");
    checkFields(r, r.body[kinds[0]], 'body');
  }
  return rules;
}

const own = (o, k) => Object.prototype.hasOwnProperty.call(o, k);
function fieldsOk(pairs, fields) {
  const seen = new Set();
  for (const [k, v] of pairs) {
    if (seen.has(k) || !own(fields, k)) return false;
    seen.add(k);
    if (fields[k] !== true && !fields[k].includes(v)) return false;
  }
  return Object.entries(fields).every(([k, v]) => v === true || seen.has(k));   // a field held to a list must be there
}
// A name twice in one object: JSON.parse keeps the last, the shop's server might keep the first.
function doubled(text) {
  const open = []; let i = 0;
  while (i < text.length) {
    const c = text[i];
    if (c === '"') {
      let j = i + 1; while (text[j] !== '"') j += text[j] === '\\' ? 2 : 1;
      const top = open.at(-1);
      if (top?.names && top.key) { const k = JSON.parse(text.slice(i, j + 1)); if (top.names.has(k)) return true; top.names.add(k); top.key = false; }
      i = j + 1; continue;
    }
    if (c === '{') open.push({names: new Set(), key: true}); else if (c === '[') open.push({}); else if (c === '}' || c === ']') open.pop();
    else if (c === ',' && open.at(-1)?.names) open.at(-1).key = true;
    i++;
  }
  return false;
}
function bodyOk(rule, req) {
  const {body = 'none'} = rule, {text, has, type} = req;
  if (body === 'unread') return true;
  if (body === 'none') return !has;
  if (typeof text !== 'string' || text.includes('\uFFFD')) return false;
  if (body.form) {
    const pairs = [...new URLSearchParams(text)];   // some servers split at ; too
    return type === 'application/x-www-form-urlencoded' && !text.includes(';') && !pairs.flat().some(x => x.includes('\uFFFD')) && fieldsOk(pairs, body.form);
  }
  if (type !== 'application/json') return false;
  let v; try { v = JSON.parse(text); } catch { return false; }
  return !!v && typeof v === 'object' && !Array.isArray(v) && !doubled(text) && fieldsOk(Object.entries(v), body.json);
}
// The bytes themselves: Chrome's own text of a body leaves out what isn't UTF-8, and the shop would still get it.
function bodyText(r) {
  try {
    const parts = r.postDataEntries; if (!parts?.length || parts.some(x => typeof x.bytes !== 'string')) return undefined;
    return new TextDecoder('utf-8', {fatal: true, ignoreBOM: true}).decode(Buffer.concat(parts.map(x => Buffer.from(x.bytes, 'base64'))));
  } catch { return undefined; }
}
// p is what Chrome's Fetch.requestPaused says. True only when a rule names this very request.
export function allowed(rules, p) {
  const r = p.request; let u; try { u = new URL(r.url); } catch { return false; }
  if (u.protocol !== 'https:' || u.port || u.username || u.password || !plainPath(u.pathname) || QUIRKS(u)) return false;
  const heads = Object.fromEntries(Object.entries(r.headers || {}).map(([k, v]) => [k.toLowerCase(), String(v)]));
  const here = rules.filter(x => !x.drop && x.host === u.hostname && (x.files ? u.pathname.startsWith(x.path) : x.path === u.pathname));
  const named = x => Object.keys(heads).every(k => (USUAL.has(k) && (k !== 'x-requested-with' || heads[k] === 'XMLHttpRequest')) || k.startsWith('sec-') || x.headers?.includes(k));
  const has = !!(r.hasPostData || r.postData || r.postDataEntries?.length);
  // a browser's own question before a call to another host; it carries no cookies and changes nothing
  if (r.method === 'OPTIONS') return !has && here.some(x => x.as === 'call' && x.method === heads['access-control-request-method'] && named(x) && fieldsOk(u.searchParams, x.query || {}));
  const req = {has, text: bodyText(r), type: (heads['content-type'] || '').toLowerCase().replace(/;\s*charset=utf-8$/, '')};
  return here.some(x => named(x) && (x.files
    ? r.method === 'GET' && !has && (TYPES.files.includes(p.resourceType) || (x.fetched === true && !u.search && TYPES.call.includes(p.resourceType)))
    : r.method === x.method && TYPES[x.as].includes(p.resourceType) && fieldsOk(u.searchParams, x.query || {}) && bodyOk(x, req)));
}
// Refused like any other, but no reason to end the run.
export function dropped(rules, p) {
  let u; try { u = new URL(p.request.url); } catch { return false; }
  return rules.some(x => x.drop && x.host === u.hostname && (x.path === undefined || x.path === u.pathname));
}
