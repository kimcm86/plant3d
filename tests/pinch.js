const {chromium,devices}=require('playwright');
(async()=>{const b=await chromium.launch();const ctx=await b.newContext({...devices['Pixel 7']});const p=await ctx.newPage();const errs=[];p.on('pageerror',e=>errs.push(e.message));
await p.goto((process.env.URL||'http://localhost:8766/'));await p.waitForTimeout(1500);await p.fill('#jnm','pin');await p.click('#jgo');await p.waitForTimeout(500);
await p.evaluate(()=>P3D.loadModel(P3DX.buildRoute({line_no:'4"-P-1',nps:4,runs:[{id:'R1',start:'origin',dir:'+X',nps:4,steps:[{t:'elbow',d:3000,to:'+Y'},{t:'end',d:1500,end:'open'}]}]},'t')));await p.waitForTimeout(800);
const box=await p.evaluate(()=>{const r=document.getElementById('cv').getBoundingClientRect();return [r.left,r.top,r.width,r.height]});
const cx=box[0]+box[2]/2,cy=box[1]+box[3]/2;
await p.screenshot({path:'pin0.png'});
const cdp=await ctx.newCDPSession(p);
const tp=(type,pts)=>cdp.send('Input.dispatchTouchEvent',{type,touchPoints:pts.map((q,i)=>({x:q[0],y:q[1],id:i}))});
// 벌리기
await tp('touchStart',[[cx-30,cy],[cx+30,cy]]);for(let i=1;i<=10;i++){await tp('touchMove',[[cx-30-i*12,cy],[cx+30+i*12,cy]]);await p.waitForTimeout(30)}await tp('touchEnd',[]);
await p.waitForTimeout(500);await p.screenshot({path:'pin1.png'});
// 두 손가락 끌기
await tp('touchStart',[[cx-40,cy],[cx+40,cy]]);for(let i=1;i<=10;i++){await tp('touchMove',[[cx-40+i*8,cy+i*5],[cx+40+i*8,cy+i*5]]);await p.waitForTimeout(30)}await tp('touchEnd',[]);
await p.waitForTimeout(500);await p.screenshot({path:'pin2.png'});
await p.click('#vzo');await p.click('#vzo');await p.waitForTimeout(400);await p.screenshot({path:'pin3.png'});
console.log('errs',errs);await b.close()})();
