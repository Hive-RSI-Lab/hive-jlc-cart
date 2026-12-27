import fs from 'node:fs'; import os from 'node:os'; import {execFileSync} from 'node:child_process';
import {launch, sleep} from './cdp.mjs';
import {signedInUrl} from './signed.mjs';
// Opens the profile the person signed in from the dashboard (Settings > Purchases > JLCPCB). Signed out, it says so and goes on: each tool stops at
// the page that needs the sign-in. There is no other way in: no pasted cookies.
export async function signedIn() { const b = await launch(); if (!await isSignedIn(b)) console.error('signed out: sign in to JLCPCB from the dashboard (Settings > Purchases)'); return b; }
// Signed in means the cart page stays on cart.jlcpcb.com (signed out, it bounces to passport.jlcpcb.com).
export async function isSignedIn(b) {
  await b.goto('https://cart.jlcpcb.com/shopcart/cart', 9000);
  const at = await b.ev('location.href') || '';
  return signedInUrl(at, 'cart.jlcpcb.com');
}
export async function upload(b, selector, file, nth = 0) {
  const doc = await b.cdp('DOM.getDocument', {depth: -1});
  const n = await b.cdp('DOM.querySelectorAll', {nodeId: doc.root.nodeId, selector});
  await b.cdp('DOM.setFileInputFiles', {nodeId: n.nodeIds[nth], files: [file]});
}
export {sleep};
// real mouse click at the centre of the element matched by JS expression (scrolls it into view first)
export async function realClick(b, expr) {
  const r = await b.ev(`(()=>{const e=${expr}; if(!e) return null; e.scrollIntoView({block:'center'}); const r=e.getBoundingClientRect(); return [r.x+r.width/2, r.y+r.height/2]})()`);
  if (!r) return false; await sleep(400);
  const [x, y] = r;
  for (const type of ['mouseMoved', 'mousePressed', 'mouseReleased']) await b.cdp('Input.dispatchMouseEvent', {type, x, y, button: 'left', clickCount: 1});
  return true;
}
// Record the page with Page.startScreencast. Frames go to a scratch dir; stop() writes an mp4 with wall-clock pacing,
// each still frame capped at maxHold seconds so long server waits don't make the video long.
export function record(b, out, {maxHold = 2.5, every = 2} = {}) {
  const dir = fs.mkdtempSync((process.env.TMPDIR || os.tmpdir()) + '/jlcrec-'); const frames = [];
  b.on(m => { if (m.method !== 'Page.screencastFrame') return; const {data, sessionId, metadata} = m.params;
    const f = `${dir}/${String(frames.length).padStart(6, '0')}.jpg`; fs.writeFileSync(f, Buffer.from(data, 'base64'));
    frames.push({f, t: metadata.timestamp || Date.now() / 1000}); b.cdp('Page.screencastFrameAck', {sessionId}); });
  const start = () => b.cdp('Page.startScreencast', {format: 'jpeg', quality: 70, maxWidth: 1400, maxHeight: 1000, everyNthFrame: every});
  const stop = async () => { await b.cdp('Page.stopScreencast'); if (!frames.length) return null;
    let list = ''; frames.forEach((fr, i) => { const d = Math.min(maxHold, Math.max(0.04, (frames[i + 1]?.t ?? fr.t + maxHold) - fr.t)); list += `file '${fr.f}'\nduration ${d.toFixed(3)}\n`; });
    list += `file '${frames.at(-1).f}'\n`; fs.writeFileSync(dir + '/list.txt', list);
    execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-f', 'concat', '-safe', '0', '-i', dir + '/list.txt', '-vf', 'scale=trunc(iw/2)*2:trunc(ih/2)*2,fps=15', '-c:v', 'libx264', '-crf', '30', '-pix_fmt', 'yuv420p', out]);
    fs.rmSync(dir, {recursive: true}); return {out, frames: frames.length}; };
  return {start, stop};
}
