// 손상 위험도 지도 — 라인 고르기 시험 (URL= 앱 주소, 미리보기 파일이면 file:///경로)
const {chromium}=require('playwright');
(async()=>{const b=await chromium.launch();const p=await b.newPage({viewport:{width:1400,height:850}});const errs=[];p.on('pageerror',e=>errs.push(e.message));
const fs=require('fs'),path=require('path');await p.route(/cdnjs\.cloudflare\.com/,r=>{const u=r.request().url(),f=u.includes('three')?'three.min.js':u.includes('worker')?'pdf.worker.min.js':'pdf.min.js';r.fulfill({body:fs.readFileSync(path.join(__dirname,'..','vendor',f)),contentType:'application/javascript'})});
await p.goto(process.env.URL||'http://localhost:8766/');await p.waitForTimeout(1500);await p.fill('#jnm','rk');await p.click('#jgo');await p.waitForTimeout(500);
await p.evaluate(()=>{const A=P3DX.buildRoute({line_no:'4"-P-1001',nps:4,runs:[{id:'R1',start:'origin',dir:'+X',nps:4,steps:[{t:'elbow',d:3000,to:'+Y'},{t:'valve',d:800},{t:'elbow',d:800,to:'+Z'},{t:'end',d:1500,end:'open'}]}]},'t');P3D.loadModel(A)});await p.waitForTimeout(600);
// 뒤쪽 절반 부품에 다른 라인 번호 (여러 라인 모형)
const L=await p.evaluate(()=>{const {objs}=P3D._rk();const lin=objs.filter(o=>o.type!=='support');lin.forEach((o,i)=>{o.ln=i%3===0?'2"-CW-2002':i%3===1?'4"-P-1001':'6"-ST-3003'});return lin.length});
await p.evaluate(()=>P3D._rk().rkMode(true));await p.waitForTimeout(700);
const cnt=()=>p.evaluate(()=>({items:document.querySelectorAll('#rkPan [data-rkt]').length,lab:document.querySelector('.rklnb')&&document.querySelector('.rklnb').textContent.trim(),ghost:(()=>{let n=0;const {objs}=P3D._rk();return n})()}));
console.log('parts',L,'all',await cnt());
await p.click('.rklnb');await p.waitForTimeout(200);
console.log('list',await p.$$eval('.rklnl label',a=>a.map(x=>x.textContent.trim())));
await p.check('[data-rkln="6\\"-ST-3003"]');await p.waitForTimeout(500);console.log('one',await cnt());
await p.screenshot({path:process.env.SHOT||'rkln1.png'});
await p.fill('#rklnq','P-10');await p.waitForTimeout(200);console.log('search',await p.$$eval('.rklnl label',a=>a.map(x=>x.textContent.trim())));
await p.click('[data-rk="lnonly"]');await p.waitForTimeout(300);console.log('only',await cnt());
await p.click('[data-rk="lnall"]');await p.waitForTimeout(300);console.log('back',await cnt());
await p.evaluate(()=>P3D._rk().rkMode(false));
// 부품을 골라 둔 채 켜면 그 라인만
{await p.click('[data-v=fit]');await p.waitForTimeout(1200);await p.mouse.move(400,600);await p.mouse.down({button:'right'});await p.mouse.move(250,600,{steps:8});await p.mouse.up({button:'right'});await p.waitForTimeout(300);const C=await p.evaluate(()=>P3D._rk().objs.filter(o=>o.ln==='2"-CW-2002').map(o=>P3D._scr(o.id)).filter(Boolean).map(q=>[q[0]-0,q[1]]));await p.mouse.move(600,300);await p.keyboard.press('Escape');for(const xy of C){await p.mouse.click(xy[0],xy[1]);await p.waitForTimeout(250);const ln=await p.evaluate(()=>{const S=P3D._sel(),o=P3D._rk().objs.find(x=>x.id===S.sid);return o&&o.ln});if(ln){console.log('picked',ln);break}else console.log('try',xy,await p.evaluate(()=>P3D._sel()))}await p.evaluate(()=>P3D._rk().rkMode(true))}await p.waitForTimeout(500);console.log('pre',await cnt());await p.screenshot({path:(process.env.SHOT||'rkln1.png').replace('1.png','2.png')});
console.log('errs',errs);await b.close()})();
