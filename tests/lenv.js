const {chromium}=require('playwright');const {gen}=require('../rt/gen.js');
const R={line_no:'4"-P-2001-A1A',nps:4,cls:150,runs:[{id:'R1',start:'origin',dir:'+X',nps:4,steps:[{t:'tee',d:2895,id:'T1',branch:'+Y',nps2:4},{t:'reducer',d:120,nps2:3},{t:'elbow',d:201,to:'+Y'},{t:'end',d:3114,end:'open'}]},{id:'B1',start:{tee:'T1'},dir:'+Y',nps:4,steps:[{t:'end',d:1500,end:'open'}]}]};
(async()=>{const b=await chromium.launch();const errs=[];
const out=process.env.OUT||'lenv';
for(const [nm,RR] of [['photo',R],['g6',gen(6,3)],['g37',gen(37,4)]]){const p=await b.newPage({viewport:{width:1400,height:900}});p.on('pageerror',e=>errs.push(e.message));
await p.goto((process.env.URL||'http://localhost:8766/'));await p.waitForTimeout(1200);await p.fill('#jnm','len'+nm);await p.click('#jgo');await p.waitForTimeout(400);
 const sv=await p.evaluate(R=>{P3D.loadModel(P3DX.buildRoute(R,'t'));const A=P3D._isoSVGs();window.__n=A.length;return A[A.length-1]},RR);console.log(nm,'sheets',await p.evaluate(()=>window.__n));
 const q=await b.newPage({viewport:{width:1190,height:842}});await q.setContent(`<html><body style="margin:0">${sv}</body></html>`);await q.screenshot({path:`${out}_${nm}.png`,clip:{x:0,y:40,width:800,height:620}});await q.close();await p.close()}
console.log('errs',errs);await b.close()})();
