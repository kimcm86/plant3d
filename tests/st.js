const {chromium}=require('playwright');
(async()=>{const b=await chromium.launch();const p=await b.newPage();p.on('console',m=>{if(/EFL/.test(m.text()))console.log(m.text())});await p.goto((process.env.URL||'http://localhost:8766/'));await p.waitForTimeout(1500);
const r=await p.evaluate(async(f)=>{const L=await P3D.pdfLib();const bin=new Uint8Array(await (await fetch(f)).arrayBuffer());const res=await P3DVEC.extract(L,bin);const pg=res._pg;
 const lens={};pg.segs.forEach(s=>{const l=Math.round(Math.hypot(s[1][0]-s[0][0],s[1][1]-s[0][1]));const k=l<5?'<5':l<20?'<20':l<100?'<100':'100+';lens[k]=(lens[k]||0)+1});
 return {rtN:window.__rtN,fl:pg.fills.map(f=>[+(f.x1-f.x0).toFixed(1),+(f.y1-f.y0).toFixed(1),f.curves,f.n]),stats:res.stats,page:res.page,lens,fills:pg.fills.length,txt:(res.txt||[]).slice(0,8).map(t=>t.t+'@'+Math.round(t.ang)),route:res.route&&res.route.runs.map(r=>r.steps.map(s=>s.t+"@"+(s._p||[]).map(Math.round)).join(" ")),pp:res.pipes.map(l=>[l.a,l.b].map(p=>p.map(Math.round)).join(" ")+" "+(l.feats||[]).map(f=>f.t+"@"+f.p.map(Math.round)).join(","))}},process.env.F||'t/rt1.pdf');
console.log(JSON.stringify(r,null,1));await b.close()})();
