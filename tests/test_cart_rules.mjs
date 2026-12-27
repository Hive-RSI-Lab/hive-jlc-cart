// The cart run's list of requests: only a request a rule names exactly may leave.
import assert from 'node:assert'; import {allowed, checkRules, dropped} from '../cart_rules.mjs';
const H = 'cart.jlcpcb.com', add = {host: H, path: '/api/cart', method: 'POST', as: 'call', body: {json: {action: ['add'], file: true, opts: true}}};
const rules = checkRules([{host: H, path: '/quote', method: 'GET', as: 'page', query: {spm: true, step: ['1', '2']}}, {host: H, path: '/api/list', method: 'GET', as: 'call'}, add,
  {host: H, path: '/api/form', method: 'POST', as: 'call', body: {form: {action: ['add']}}}, {host: H, path: '/api/upload', method: 'POST', as: 'call', body: 'unread'},
  {host: H, path: '/api/touch', method: 'POST', as: 'call', body: 'none'}, {host: H, path: '/static/', files: true}, {host: H, path: '/favicon.ico', drop: true}, {host: 'count.example.com', drop: true}]);
const J = {'Content-Type': 'application/json;charset=UTF-8'}, F = {'Content-Type': 'application/x-www-form-urlencoded'};
const raw = b => [{bytes: Buffer.from(b).toString('base64')}];
const ask = (method, url, resourceType, more = {}) => allowed(rules, {resourceType, request: {method, url: url[0] === '/' ? `https://${H}${url}` : url, headers: {}, ...more}});
const post = (body, headers = J, path = '/api/cart', type = 'XHR') => ask('POST', path, type, {headers, postDataEntries: body === undefined ? undefined : raw(body), hasPostData: true});
const yes = (v, m) => assert.equal(v, true, m), no = (v, m) => assert.equal(v, false, m);

yes(ask('GET', '/quote?step=1', 'Document')); no(ask('GET', '/quote', 'Document'), 'a held name left out'); yes(ask('GET', '/quote?spm=a&step=2', 'Document')); yes(ask('GET', '/api/list', 'Fetch')); yes(ask('GET', '/static/a/b.js?v=3', 'Script'));
yes(post('{"action":"add","file":"x","opts":{"a":1,"b":[{"a":2}]}}')); yes(post('action=add', F, '/api/form')); yes(ask('POST', '/api/upload', 'XHR', {hasPostData: true})); yes(ask('POST', '/api/touch', 'XHR'));
yes(ask('OPTIONS', '/api/cart', 'XHR', {headers: {'Access-Control-Request-Method': 'POST'}}));

for (const u of ['/checkout', '/quote/', '/Quote', '/quote/../checkout', '/quote%2f..%2fcheckout', `http://${H}/quote`, `https://${H}:8443/quote`, `https://a:b@${H}/quote`, `https://${H}.evil.test/quote`, `https://evil.test/quote`].map(x => `${x}?step=1`).concat([
  '/quote?step=3', '/quote?step=1&step=2', '/quote?pay=1', 'not an address', 'javascript:1'])) no(ask('GET', u, 'Document'), u);
no(ask('GET', '/api/list', 'Document'), 'a call loaded as a page'); no(ask('GET', '/quote?step=1', 'XHR'), 'a page sent as a call'); no(ask('POST', '/api/list', 'XHR'), 'another method'); no(ask('DELETE', '/api/cart', 'XHR'));
no(ask('GET', '/static/x', 'XHR')); no(ask('GET', '/static/x', 'Document')); no(ask('GET', '/static/x', 'Other'), 'a worker script'); no(ask('GET', '/static//x', 'Script')); no(ask('GET', '/static/%2e%2e/api', 'Script')); no(ask('POST', '/static/x', 'Image'));
no(ask('OPTIONS', '/api/cart', 'XHR', {headers: {'Access-Control-Request-Method': 'DELETE'}})); no(ask('OPTIONS', '/pay', 'XHR', {headers: {'Access-Control-Request-Method': 'POST'}}));
for (const b of ['{"action":"pay","file":1}', '{"file":1}', '{"action":"add","pay":true}', '{"action":"pay","action":"add"}', '{"action":"pay","\\u0061ction":"add"}', '{"action":"add","opts":{"a":1,"a":2}}', '{"action":["add"]}',
  '{"action":"add","__proto__":1}', '[{"action":"add"}]', 'null', '"add"', '{"action":"add"', '', 'action=add']) no(post(b), b);
no(post('{"action":"add"}', {}), 'no type'); no(post('{"action":"add"}', F), 'another type'); no(post(undefined), 'an unreadable body'); no(ask('POST', '/api/cart', 'XHR', {headers: J}), 'no body');
no(post('{"action":"add"}', {...J, 'X-HTTP-Method-Override': 'DELETE'})); no(post('{"action":"add"}', J, '/api/cart', 'Document')); no(post('{"action":"add"}', J, '/api/cart', 'Ping'));
no(post('action=pay', F, '/api/form')); no(post('action=add&action=pay', F, '/api/form')); no(post('action=add&x=1', F, '/api/form')); no(post('x', J, '/api/touch'), 'a body where none is listed');

// a header that names an address or an action, unless the rule lists it
for (const h of ['X-Original-URL', 'X-Rewrite-URL', 'X-Action', 'X-Forwarded-Host']) no(post('{"action":"add"}', {...J, [h]: 'pay'}), h);
yes(allowed([{...add, headers: ['secretkey']}], {resourceType: 'XHR', request: {method: 'POST', url: `https://${H}/api/cart`, headers: {...J, secretkey: 'x', 'sec-ch-ua': 'y'}, hasPostData: true, postDataEntries: raw('{"action":"add"}')}}));
// the bytes count, not Chrome's own reading of them
no(post(Buffer.concat([Buffer.from('{"action":"add","file":"'), Buffer.from([0xc0, 0xa2]), Buffer.from('"}')])), 'bytes that are not UTF-8'); no(post('\uFEFF{"action":"add"}'), 'a mark in front');
no(ask('POST', '/api/cart', 'XHR', {headers: J, hasPostData: true, postData: '{"action":"add"}'}), 'text with no bytes'); no(ask('POST', '/api/cart', 'XHR', {headers: J, hasPostData: true, postData: '{"action":"add"}', postDataEntries: [...raw('{"action":"add"}'), {}]}), 'a part Chrome does not show');
no(post('{"action":"add"}', {'Content-Type': 'application/json;charset=utf-7'})); no(post('file=1;action=pay&action=add', F, '/api/form')); no(post('action=add;x', F, '/api/form'));
no(ask('OPTIONS', '/api/cart?go=pay', 'XHR', {headers: {'Access-Control-Request-Method': 'POST'}})); no(ask('GET', '/static/%252e%252e/api/pay', 'Script'));

no(ask('GET', '/quote?spm=1;pay=1&step=1', 'Document')); no(ask('GET', '/quote?spm=%c0%a6&step=1', 'Document')); no(ask('GET', '/static/a.js?x=1;y', 'Script')); yes(ask('GET', '/static/a.js?x=1', 'Script'));
no(post('{"action":"add"}', {...J, 'X-Requested-With': 'pay'})); yes(post('{"action":"add"}', {...J, 'X-Requested-With': 'XMLHttpRequest'})); no(post('{"action":"add"}', {...J, Purpose: 'pay'}));

const drop = url => dropped(rules, {request: {url}});
yes(drop(`https://${H}/favicon.ico`)); yes(drop('https://count.example.com/any')); no(drop(`https://${H}/checkout`)); no(ask('GET', '/favicon.ico', 'Image')); no(ask('POST', 'https://count.example.com/any', 'XHR'));

const g = {host: H, path: '/x', method: 'GET', as: 'call'};
for (const r of [[], null, [{...g, host: '*.jlcpcb.com'}], [{...g, host: '127.0.0.1'}], [{...g, path: 'x'}], [{...g, path: '/a/../b'}], [{...g, as: 'files'}], [{...g, as: undefined}], [{...g, method: 'any'}], [{...g, querry: {}}],
  [{...g, query: true}], [{...g, query: {a: []}}], [{...g, method: 'POST'}], [{...g, method: 'POST', body: {}}], [{...g, method: 'POST', body: {json: {a: 'add'}}}], [{...g, body: 'none'}], [{...g, headers: ['X-A']}], [{...g, headers: ['x-original-url']}], [{...g, headers: 'a'}], [{host: H, path: '/static', files: true}],
  [{host: H, path: '/', files: true}, g], [g, {host: H, drop: true}], [g, {host: H, path: '/x', drop: true}]]) assert.throws(() => checkRules(r), undefined, JSON.stringify(r));
// `fetched`: a script may read a file from that folder too, without a query and never from a folder of calls
{ const R = checkRules([g, {host: H, path: '/kit/', files: true, fetched: true}, {host: H, path: '/static/', files: true}, {host: H, path: '/im/%7Bx', drop: true}]), one = (method, path, resourceType) => allowed(R, {resourceType, request: {method, url: `https://${H}${path}`, headers: {}}});
  yes(one('GET', '/kit/a.wasm', 'Fetch')); yes(one('GET', '/kit/a.json', 'XHR')); yes(one('GET', '/kit/a.js?v=1', 'Script')); no(one('GET', '/kit/a.json?go=pay', 'XHR')); no(one('POST', '/kit/a.json', 'XHR')); no(one('GET', '/kit/', 'Document')); no(one('GET', '/kit/%2e%2e/api/pay', 'XHR')); no(one('GET', '/static/a.json', 'XHR'));
  yes(dropped(R, {request: {url: `https://${H}/im/%7Bx`}}));
  for (const p of ['/', '/api/', '/api/x/', '/API/x/', '/shop/api/x/', '/gateway/x/']) assert.throws(() => checkRules([g, {host: H, path: p, files: true, fetched: true}]), undefined, p);
  for (const as of ['call', 'page']) assert.throws(() => checkRules([g, {host: H, path: '/shop/', files: true, fetched: true}, {host: H, path: '/shop/go', method: 'GET', as}]), /folder/); checkRules([{host: 'b.example.com', path: '/shop/go', method: 'GET', as: 'call'}, {host: H, path: '/shop/', files: true, fetched: true}]); }
console.log('ok');
