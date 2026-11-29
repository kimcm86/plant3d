const {chromium}=require('playwright');const fs=require('fs'),cp=require('child_process');
(async()=>{const b=await chromium.launch();const p=await b.newPage({viewport:{width:1500,height:950},acceptDownloads:true});const errs=[];p.on('pageerror',e=>errs.push(e.message));
await p.goto((process.env.URL||'http://localhost:8766/'));await p.waitForTimeout(1500);await p.fill('#jnm','psi');await p.click('#jgo');await p.waitForTimeout(1200);
const M=process.env.M||'th';
if(M==='th')await p.evaluate(()=>{const R={line_no:'6"-HO-1001',nps:6,cls:300,runs:[{id:'R1',start:'origin',dir:'+X',nps:6,steps:[{t:'flange',d:200},{t:'elbow',d:6000,to:'+Z'},{t:'elbow',d:800,to:'+X'},{t:'flange',d:6000},{t:'end',d:300,end:'open'}]}]};P3D.loadModel(P3DX.buildRoute(R,'t'))});
else await p.evaluate(async()=>{const R=await (await fetch('t/mock_route.json')).json();P3D.loadModel(P3DX.buildRoute(R,'t'))});
await p.waitForTimeout(800);
await p.evaluate(()=>{const {dm,objs}=P3D._rk();const ln=objs.find(o=>o.ln).ln;dm[ln]={...(dm[ln]||{}),ot:'300',op:'20',pc:{fl:'hcl',Q:80}}});
await p.evaluate(()=>document.getElementById('brisk').click());await p.waitForTimeout(600);
await p.evaluate(()=>document.querySelector('[data-rkt=sa]').click());await p.waitForTimeout(300);
await p.screenshot({path:'psi0.png'});
const [dl]=await Promise.all([p.waitForEvent('download'),p.evaluate(()=>document.querySelector('[data-rk=psiexp]').click())]);
const dir='/tmp/psitest/'+M;fs.mkdirSync(dir,{recursive:true});const fn=dir+'/'+dl.suggestedFilename().replace(/\.txt$/,'');await dl.saveAs(fn);console.log('saved',fn,'hint:',await p.textContent('#hint'));
try{cp.execSync(`cd ${dir} && . /tmp/psv11/bin/activate && timeout 300 psi ${require('path').basename(fn)} >run.log 2>&1`,{shell:'/bin/bash'})}catch(e){console.log('psi exit',e.status)}
const res=fs.readdirSync(dir).find(f=>f.endsWith('_psi_result.csv'));console.log('result',res);if(!res){console.log(fs.readFileSync(dir+'/run.log','utf8').split('\n').filter(l=>/Error|error|Traceback/.test(l)).slice(0,10).join('\n'));}
else{await p.setInputFiles('#psiin',dir+'/'+res);await p.waitForTimeout(800);console.log('hint:',await p.textContent('#hint'));console.log('list:',(await p.textContent('#rkpan .rkl')).replace(/\s+/g,' ').slice(0,400));
 await p.evaluate(()=>{const l=document.querySelector('#rkpan .rkl li[data-sn]');l&&l.click()});await p.waitForTimeout(800);await p.screenshot({path:'psi1.png'})}
console.log('errs',errs);await b.close()})();
