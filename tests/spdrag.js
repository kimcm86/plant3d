const {chromium}=require('playwright');
const R={line_no:'4"-P-3002-A1A',nps:4,cls:150,runs:[{id:'R1',start:'origin',dir:'+Y',nps:4,steps:[{t:'elbow',d:1500,to:'+X'},{t:'flange',d:2000},{t:'valve',d:1500,vt:'gate',conn:'flg'},{t:'elbow',d:2500,to:'+Y'},{t:'end',d:1000,end:'open'}]}]};
(async()=>{const b=await chromium.launch();const p=await b.newPage({viewport:{width:1400,height:900}});const errs=[];p.on('pageerror',e=>errs.push(e.message));
await p.goto((process.env.URL||'http://localhost:8766/'));await p.waitForTimeout(1200);await p.fill('#jnm','spd');await p.click('#jgo');await p.waitForTimeout(500);
await p.evaluate(R=>P3D.loadModel(P3DX.buildRoute(R,'t')),R);await p.waitForTimeout(800);
const pid=await p.evaluate(()=>P3D.getObjs().filter(o=>o.type==='pipe'&&o.axis==='+X')[0].id);
let sc=await p.evaluate(id=>P3D._scr(id),pid);await p.mouse.click(sc[0],sc[1]);await p.waitForTimeout(300);
await p.click('[data-t="support"]');await p.waitForTimeout(500);
const sid=await p.evaluate(()=>P3D.getObjs().find(o=>o.type==='support').id);
const s0=await p.evaluate(id=>P3D._scr(id),sid);
// 다른 배관(밸브 너머 +X 배관)의 화면 위치로 끌기
const p2=await p.evaluate(()=>{const ps=P3D.getObjs().filter(o=>o.type==='pipe'&&o.axis==='+X');return ps[ps.length-1].id});const t2=await p.evaluate(id=>P3D._scr(id),p2);
await p.mouse.move(s0[0],s0[1]);await p.mouse.down();for(let i=1;i<=12;i++){await p.mouse.move(s0[0]+(t2[0]-s0[0])*i/12,s0[1]+(t2[1]-s0[1])*i/12+30*Math.sin(i/2));await p.waitForTimeout(30)}
const tip=await p.evaluate(()=>{const t=document.getElementById('sptip');return t&&!t.hidden?t.textContent:null});await p.screenshot({path:'spdrag.png'});
await p.mouse.up();await p.waitForTimeout(300);
const r1=await p.evaluate(()=>{const o=P3D.getObjs().find(x=>x.type==='support'),h=P3D.getObjs().find(x=>x.id===o.host);return {host:h.tag,pos:o.pos,hpos:h.pos,hlen:h.len}});
console.log('tip:',tip);console.log('after drag',JSON.stringify(r1));
// 받치는 쪽: 북
const btns=await p.evaluate(()=>[...document.querySelectorAll('[data-spside]')].map(b=>b.textContent+(b.className?'*':'')).join(' '));console.log('side buttons',btns);
await p.click('[data-spside="-Z"]');await p.waitForTimeout(400);
console.log('side',await p.evaluate(()=>P3D.getObjs().find(x=>x.type==='support').side));await p.waitForTimeout(500);{const c=await p.evaluate(()=>P3D._scr(P3D.getObjs().find(x=>x.type==='support').id));await p.screenshot({path:'spside.png',clip:{x:c[0]-150,y:c[1]-120,width:300,height:240}})}
const sv=await p.evaluate(()=>P3D._isoSVGs()[0]);const q=await b.newPage({viewport:{width:1190,height:842}});await q.setContent(`<html><body style="margin:0">${sv}</body></html>`);await q.screenshot({path:'spiso.png',clip:{x:0,y:40,width:800,height:620}});
console.log('errs',errs);await b.close()})();
