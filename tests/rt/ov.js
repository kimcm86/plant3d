const {chromium}=require('playwright');const {gen}=require('./gen.js');const fs=require('fs');
const ns=process.env.NS.split(',').map(Number);
(async()=>{const b=await chromium.launch();const p=await b.newPage({viewport:{width:1400,height:900}});const errs=[];p.on('pageerror',e=>errs.push(e.message));
await p.goto((process.env.URL||'http://localhost:8766/'));await p.waitForTimeout(1200);await p.fill('#jnm','ov');await p.click('#jgo');await p.waitForTimeout(400);
const out={};for(const n of ns){const level=(n%10<2?1:n%10<4?2:n%10<7?3:4);const R=gen(n,level);
 const t=await p.evaluate(R=>{P3D.loadModel(P3DX.buildRoute(R,'t'));P3D._isoSVGs();const m=(document.getElementById('isob').textContent.match(/선 겹침 (\d+)곳/)||[0,0])[1];return m+'|'+((document.querySelector('#isob .isosh')||{}).textContent||'').slice(0,120)},R);out[n]=t}
console.log(JSON.stringify(out));console.log('errs',errs.slice(0,3));await b.close()})();
