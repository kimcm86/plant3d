const {chromium}=require('playwright');
(async()=>{const b=await chromium.launch();const p=await b.newPage();await p.goto((process.env.URL||'http://localhost:8766/'));await p.waitForTimeout(1500);
const r=await p.evaluate(async([f,x,y,R])=>{const L=await P3D.pdfLib();const bin=new Uint8Array(await (await fetch(f)).arrayBuffer());const res=await P3DVEC.extract(L,bin);const pg=res._pg;
 return pg.segs.filter(s=>Math.min(Math.hypot(s[0][0]-x,s[0][1]-y),Math.hypot(s[1][0]-x,s[1][1]-y))<R).map(s=>[s[0].map(v=>+v.toFixed(1)),s[1].map(v=>+v.toFixed(1)),+Math.hypot(s[1][0]-s[0][0],s[1][1]-s[0][1]).toFixed(1),Math.round(Math.atan2(s[1][1]-s[0][1],s[1][0]-s[0][0])*180/Math.PI),s.isFill?'F':''].join(' '))},[process.env.F,+process.env.X,+process.env.Y,+(process.env.R||15)]);
console.log(r.join('\n'));await b.close()})();
