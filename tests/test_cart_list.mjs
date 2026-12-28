// The real shop's list: cart_rules.mjs takes it, nothing on it pays, and it holds addresses and names of fields only.
import assert from 'node:assert'; import {allowed, checkRules, dropped} from '../cart_rules.mjs'; import {SHOP_RULES} from '../cart_list.mjs'; import {LISTING} from '../cart_fill.mjs';
const H = 'cart.jlcpcb.com', rules = checkRules(SHOP_RULES), open = rules.filter(r => !r.drop), at = p => rules.find(r => r.host === H && r.path === p && !r.drop);
const names = r => [r.query, r.body?.json, r.body?.form].flatMap(o => Object.entries(o || {}));
// By word, so that "display" and "payload" are none of it.
const PAY = /(^|[^a-z])(pay|pays|paid|payment|paypal|payorder|checkout|settle(ment)?|submit|place|confirm|recharge|wallet|balance|refund|card|stripe|adyen)([^a-z]|$)/, words = p => p.replace(/([a-z0-9])([A-Z])/g, '$1 $2').toLowerCase();
for (const p of ['/checkout', '/api/x/createPayOrder', '/api/x/order/submitOrder', '/pay/', '/shopcart/checkout?step=2', '/api/x/toPay', '/api/x/walletBalance']) assert.match(words(p), PAY);
// Four questions the pages ask about the shop's settings have such a word in their name; they only read, and are named here in full.
const ASKS = ['bomMatchRecordController/checkWhiteList/assist_order_submit', 'order/getAutoConfirmFileOverTimeSteel', 'order/getSmtConfirmFileOpenCustomer', 'shoppingCart/checkSteelConfirmFileFlag'].map(p => '/api/overseas-core-platform/' + p);
for (const r of open) if (!(r.method === 'GET' && r.host === H && ASKS.includes(r.path))) assert.doesNotMatch(words(r.host + r.path), PAY, r.host + r.path);
// A save puts in a new item: it can't change one that is there, add to an earlier order, or hand the order to the shop's staff.
const HELD = {addCart: {assistSubmitFlag: [false], batchNum: [''], cartAccessId: ['']}, calculation: {batchNum: [''], cartAccessId: ['']}};
for (const [p, f] of Object.entries(HELD)) for (const [k, v] of Object.entries(f)) assert.deepEqual(at('/api/overseas-core-platform/newShoppingCart/' + p).body.json[k], v, p + ' ' + k);
// Nothing of a recording is left in it: no number, code or address of ours in a path, and the names of fields are names.
for (const r of open) { assert.doesNotMatch(r.path, /\d{6,}|[0-9a-f]{16,}|[A-Za-z0-9_-]{45,}|@|=|%/, r.path); for (const [k, v] of names(r)) { assert.match(k, /^[A-Za-z_][A-Za-z0-9_]{0,40}$/, `${r.path} ${k}`); assert.deepEqual(v, (HELD[r.path.split('/').pop()] || {})[k] ?? true, `${r.path} ${k}`); } }
// What changes something in the shop by another method than GET and POST isn't on it, and pages are the three the fill opens.
assert.ok(open.every(r => r.files || ['GET', 'POST'].includes(r.method))); assert.deepEqual(open.filter(r => r.as === 'page').map(r => r.host + r.path).sort(), [H + '/quote', H + '/shopcart/cart', H + '/smt-order/']);
// Everything that can change something in the shop, and every folder, by name: one more or one less is looked at by a person or a second agent before it goes in here.
const POSTS = [
  'activityCoupons/selectCouponsModuleList', 'advertisementContent/queryAdvertisementContentByCategory', 'bomCpl/analyze/file', 'bomCpl/analyze/result', 'bomCpl/createJsonMergeFile',
  'bomCpl/updateJsonMergeFile', 'bomCpl/upload/file', 'bomCpl/valid/component/stock', 'cart.jlcpcb.com/api/overseas-basic-data/v1/config/getConfigValueList',
  'cart.jlcpcb.com/api/overseas-shop-cart/v1/secret/update', 'cart.jlcpcb.com/api/overseas-shop-cart/v1/secret/update', 'clientAuth/checkWhiteByCodeList', 'cmsNoticeRecord/selectNoticeRecordClientList', 'coupons/getCoupons',
  'coupons/queryPossibleCoupons', 'easyeda.com/api/components/searchByNumbers', 'easyeda.com/api/components/searchByUuids', 'edaToken/getInternalToken', 'file/uploadGerber',
  'gerberView/generateGerberView3d', 'newShoppingCart/addCart', 'newShoppingCart/calculation', 'newShoppingCart/generatePatchMapV2', 'newShoppingCart/temp/pcbGoods/add',
  'order/analysisGerber', 'order/checkPcbOrderSizeLimit', 'recommend/recommendItems', 'secret/update', 'secret/update', 'shoppingCart/calculateGoodsFreight', 'shoppingCart/calculationGoodsCostsNew',
  'shoppingCart/checkOrderPlateBrand', 'shoppingCart/getEdaFileDiscounts', 'shoppingCart/getImpedanceTemplateSettings', 'shoppingCart/orderPlateBrand', 'shoppingCart/page',
  'shoppingCart/quereyOrderService', 'shoppingCart/selectOrderDiscountMoneyByCosts', 'shoppingCart/smtGood/downloadDfmResultFileByAccessId', 'shoppingCart/smtGood/getDfmResultFile/V2',
  'shoppingCart/smtGood/uploadPatchImgFile', 'shoppingCart/smtGood/uploadSmtPersonalFile', 'shoppingCart/smtOrderLimitCheck',
], FOLDERS = [
  'assets.jlcpcb.com/web-resources/shop-cart-static/', 'assets.jlcpcb.com/web-resources/smt-static/', 'cart.jlcpcb.com/shop-cart-static/ fetched', 'cart.jlcpcb.com/smt-static/ fetched',
  'jlc-prod-pcb.s3.eu-central-1.amazonaws.com/pcbBom/pcbImageFile/', 'modules.easyeda.com/3dmodel/ fetched', 'modules.lceda.cn/smt-gl-engine/ fetched', 'modules.lceda.cn/smt-ui/ fetched',
  'rs.jlcpcb.com/static/email/', 'rs.jlcpcb.com/static/file/static/ fetched', 'rs.jlcpcb.com/webResource/', 'static.jlcpcb.com/assets/language/ fetched', 'static.jlcpcb.com/js/public/',
];
const short = r => (r.host === H && r.path.startsWith('/api/overseas-core-platform/') ? r.path.slice(28) : r.host + r.path);
assert.deepEqual(open.filter(r => !r.files && r.method !== 'GET').map(short).sort(), POSTS); assert.deepEqual(open.filter(r => r.files).map(r => r.host + r.path + (r.fetched ? ' fetched' : '')).sort(), FOLDERS);
assert.ok(at(LISTING) && at('/api/overseas-core-platform/newShoppingCart/addCart') && at('/api/overseas-core-platform/file/uploadGerber'));
const get = (url, resourceType) => allowed(rules, {resourceType, request: {method: 'GET', url, headers: {}}});
assert.ok(get(`https://${H}/quote`, 'Document')); assert.ok(!get(`https://${H}/checkout`, 'Document')); assert.ok(!get('https://passport.jlcpcb.com/login', 'Document')); assert.ok(!get('https://jlcpcb.com/', 'Document')); assert.ok(dropped(rules, {request: {url: 'https://www.googletagmanager.com/gtm.js'}}));
// The page asks for its key without a body the first time, and names the old key later.
const post = (path, text) => allowed(rules, {resourceType: 'XHR', request: {method: 'POST', url: `https://${H}${path}`, headers: text ? {'Content-Type': 'application/json'} : {}, ...(text ? {hasPostData: true, postData: text, postDataEntries: [{bytes: Buffer.from(text).toString('base64')}]} : {})}});
for (const p of ['overseas-core-platform/secret/update', 'overseas-shop-cart/v1/secret/update']) { assert.ok(post(`/api/${p}`), p); assert.ok(post(`/api/${p}`, '{"keyId":"k"}'), p); assert.ok(!post(`/api/${p}`, '{"key":"k"}'), p); }
assert.ok(!post('/api/overseas-core-platform/newShoppingCart/addCart'));
console.log('ok');
