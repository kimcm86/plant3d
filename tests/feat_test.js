const {chromium}=require('playwright');
(async()=>{const b=await chromium.launch();const p=await b.newPage({viewport:{width:1400,height:900}});const errs=[];p.on('pageerror',e=>errs.push(e.message));
await p.goto((process.env.URL||'http://localhost:8766/'));await p.waitForTimeout(1500);await p.fill('#jnm','기능 시험');await p.click('#jgo');await p.waitForTimeout(300);
const add=async t=>{await p.click('#pal button[data-t="'+t+'"]');await p.waitForTimeout(200);return p.evaluate(()=>P3D.getObjs().slice(-1)[0])};
const set=(id,o)=>p.evaluate(([id,o])=>{const x=P3D.getObjs().find(q=>q.id===id);Object.assign(x,o);P3D._rb(x)},[id,o]);
const desel=async()=>{await p.keyboard.press('Escape');await p.mouse.click(700,870);await p.waitForTimeout(100)};
// line 1: pipe along X
let a=await add('pipe');await set(a.id,{pos:[0,1000,0],axis:'+X',len:3000,nps:4,ln:'4"-P-001'});
let e=await add('elbow');let a2=await add('pipe');await set(a2.id,{len:1500});await p.evaluate(id=>{const x=P3D.getObjs().find(q=>q.id===id);x.ln='4"-P-001'},a2.id);
await desel();
// line 2: crossing pipe along Z through (1500,1000,0)
let c=await add('pipe');await set(c.id,{pos:[1500,1000,-1500],axis:'+Z',len:3000,nps:3,ln:'3"-P-002'});await desel();
// clash
await p.evaluate(()=>document.getElementById('bclash').click());await p.waitForTimeout(300);console.log('CLASH:',(await p.textContent('#isot')),'|',(await p.locator('#isob tr[data-cl]').allTextContents()).join(' / '));await p.screenshot({path:'f_clash.png'});
await p.click('#isob tr[data-cl] >> nth=0');await p.waitForTimeout(300);console.log('focus sel',JSON.stringify(await p.evaluate(()=>P3D._sel())));
// support on pipe a
await desel();let xy=await p.evaluate(id=>P3D._scr(id),a.id);await p.mouse.click(xy[0],xy[1]);await p.waitForTimeout(150);
let sp=await add('support');console.log('support',sp.tag,sp.sk,sp.pos,sp.host===a.id);await p.click('[data-spm="-500"]');await p.waitForTimeout(100);console.log('sp props',(await p.textContent('#props')).match(/배관 끝에서 \d+ mm/)?.[0]);
for(const k of ['guide','hanger','ubolt']){await desel();await p.mouse.click(xy[0],xy[1]);await p.waitForTimeout(100);const s2=await add('support');await p.selectOption('#props select[data-k=sk]',k);await p.waitForTimeout(100);await p.click('[data-spm="'+(k==='guide'?500:k==='hanger'?-100:100)+'"]')}
// photo on pipe a
await desel();await p.mouse.click(xy[0],xy[1]);await p.waitForTimeout(150);await p.setInputFiles('#phin',['photo.jpg']);await p.waitForTimeout(800);console.log('photos',await p.locator('#props .ph img').count());await p.screenshot({path:'f_photo.png'});
await p.click('#props .ph img');await p.waitForTimeout(300);console.log('photo view',await p.textContent('#isot'));await p.click('#isoc');
// ISO of line with supports
await p.keyboard.press('a');await p.waitForTimeout(100);await p.evaluate(()=>{});await p.click('#props button:has-text("연결 라인 전체 ISO")').catch(async()=>{await p.click('#biso')});await p.waitForTimeout(500);
console.log('ISO has SP tags',(await p.locator('#isob svg text').allTextContents()).filter(t=>/^SP-/.test(t)).join(','),'| BOM support rows',(await p.locator('#isob svg text').allTextContents()).filter(t=>/SHOE|GUIDE|HANGER|U-BOLT|SUPPORT/.test(t)).join(','));
await p.screenshot({path:'f_iso.png'});
// all-lines PDF
await p.evaluate(()=>{window.print=()=>{}});await p.click('#isoall');await p.waitForTimeout(800);console.log('pdf pages',await p.evaluate(()=>window.__isoPages));
// focus supports for 3D shot
await p.click('#isoc').catch(()=>{});await p.evaluate(()=>P3D.focus(P3D.getObjs().filter(x=>x.type==='support').map(x=>x.id)));await p.waitForTimeout(400);await p.screenshot({path:'f_sup.png',clip:{x:150,y:50,width:970,height:820}});
// photos survive reload
await p.reload();await p.waitForTimeout(1500);await p.click('#jobmb .jl [data-j]');await p.waitForTimeout(500);xy=await p.evaluate(()=>P3D._scr(P3D.getObjs().find(x=>x.type==='pipe').id));await p.mouse.click(xy[0],xy[1]);await p.waitForTimeout(400);console.log('photos after reload',await p.locator('#props .ph img').count());
console.log('errs',errs);await b.close();})();
