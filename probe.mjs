import {launch, sleep} from './cdp.mjs';
const b = await launch();
await b.goto(process.argv[2], 8000);
console.log(await b.ev('location.href'));
console.log(await b.ev(`JSON.stringify([...document.querySelectorAll('input,button,a')].slice(0,60).map(e=>[e.tagName,e.type,e.placeholder||'',(e.innerText||'').slice(0,30),e.className.slice?.(0,40)]))`));
await b.shot(process.argv[3]||'/tmp/x.png'); await b.close(); process.exit(0);
