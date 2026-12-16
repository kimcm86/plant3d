// ISO ↔ 3D 왕복 시험: 무작위 3D → ISO(SVG) → PDF → ISO→3D 자동 변환 → 원본과 비교
const {chromium}=require('playwright');const fs=require('fs'),path=require('path');const {gen}=require('./gen.js');
const OUT=process.env.OUT||path.join(__dirname,'res.jsonl'),PDFD=path.join(__dirname,'pdf');fs.mkdirSync(PDFD,{recursive:true});
const N0=+process.env.N0||1,N1=+process.env.N1||5,LV=process.env.LV;
const TY=['elbow','tee','valve','reducer','cap','flange'];
function snap(objs){return objs.filter(o=>!o.ex).map(o=>({type:o.type,kind:o.type==='support'?o.sk:o.kind,nps:+o.nps,nps2:+o.nps2||null,c:o._c,len:o.type==='pipe'?+o.len:0,vt:o.vt,tag:o.tag}))}
function compare(A,B){ // A 원본, B 변환
 const cnt=(X,t)=>X.filter(o=>o.type===t&&!(t==='flange'&&o.kind==='bl')).length,res={cnt:{},pos:{},len:{}};
 TY.forEach(t=>res.cnt[t]=[cnt(A,t),cnt(B,t)]);res.cnt.blind=[A.filter(o=>o.kind==='bl').length,B.filter(o=>o.kind==='bl').length];
 const L=X=>{const m={};X.filter(o=>o.type==='pipe').forEach(o=>m[o.nps]=(m[o.nps]||0)+o.len);return m};const la=L(A),lb=L(B);new Set([...Object.keys(la),...Object.keys(lb)]).forEach(k=>res.len[k]=[Math.round(la[k]||0),Math.round(lb[k]||0)]);
 // 위치 맞추기: 같은 종류 부품 쌍으로 평행이동 후보 → 가장 많이 맞는 것
 const key=['elbow','tee','valve','reducer','cap'],FA=A.filter(o=>key.includes(o.type)&&o.c),FB=B.filter(o=>key.includes(o.type)&&o.c);
 let best={m:-1,t:[0,0,0]};const cands=[];FA.slice(0,25).forEach(a=>FB.slice(0,25).forEach(b=>{if(a.type===b.type)cands.push(a.c.map((v,i)=>v-b.c[i]))}));if(!cands.length)cands.push([0,0,0]);
 const match=(t,tol)=>{const used=new Set();let m=0;const pairs=[];FA.forEach(a=>{let bi=-1,bd=tol;FB.forEach((b,j)=>{if(used.has(j)||b.type!==a.type)return;const d=Math.hypot(a.c[0]-b.c[0]-t[0],a.c[1]-b.c[1]-t[1],a.c[2]-b.c[2]-t[2]);if(d<bd){bd=d;bi=j}});if(bi>=0){used.add(bi);m++;pairs.push({a,b:FB[bi],d:bd})}});return{m,pairs}};
 cands.forEach(t=>{const r=match(t,25);if(r.m>best.m)best={m:r.m,t,pairs:r.pairs}});
 res.pos={orig:FA.length,recon:FB.length,matched:best.m,maxErr:best.pairs?Math.round(Math.max(0,...best.pairs.map(p=>p.d))):0};
 const miss=FA.filter(a=>!(best.pairs||[]).some(p=>p.a===a)).map(a=>a.type+(a.nps?'/'+a.nps:'')),extra=FB.filter(b=>!(best.pairs||[]).some(p=>p.b===b)).map(b=>b.type+(b.nps?'/'+b.nps:''));
 res.miss=miss;res.extra=extra;const SK=X=>X.filter(o=>o.type==='support').map(o=>o.kind||'').sort().join(',');res.sup=[A.filter(o=>o.type==='support').length,B.filter(o=>o.type==='support').length];res.supK=[SK(A),SK(B)];
 const ok=TY.every(t=>res.cnt[t][0]===res.cnt[t][1])&&res.pos.matched===res.pos.orig&&res.pos.recon===res.pos.orig;
 const lenOk=Object.values(res.len).every(([a,b])=>Math.abs(a-b)<=Math.max(30,a*.01));res.ok=ok&&lenOk;res.lenOk=lenOk;return res}
(async()=>{const b=await chromium.launch();let ctx,p,pp;const fresh=async()=>{if(ctx)await ctx.close();ctx=await b.newContext({viewport:{width:1400,height:900}});p=await ctx.newPage();pp=await ctx.newPage();p.on('pageerror',e=>(p._errs=p._errs||[]).push(e.message))};await fresh();
 const NL=process.env.NS?process.env.NS.split(',').map(Number):Array.from({length:N1-N0+1},(_,i)=>N0+i); /* NS=7,9,19 처럼 번호 골라 돌리기 */
 for(const n of NL){const level=LV?+LV:(n%10<2?1:n%10<4?2:n%10<7?3:4);const R=gen(n,level),t0=Date.now();const rec={n,level,line:R.line_no};
  try{if(NL.indexOf(n)%15===0&&n!==NL[0])await fresh();p._errs=[];
   await p.goto((process.env.URL||'http://localhost:8766/'));await p.waitForTimeout(900);await p.fill('#jnm','src'+n);await p.click('#jgo');await p.waitForTimeout(500);
   const A=await p.evaluate(([R,OL,SUP])=>{const m=P3DX.buildRoute(R,'t');if(OL)m.objs.filter(t=>t.type==='tee'&&+t.nps2<+t.nps&&+t.nps2<=2).forEach(t=>P3D.teeToOlet(m.objs,t,OL)); /* OL=wol: 축소 티를 올렛으로 (올렛 왕복 시험) */if(SUP){let k=0,nid=Math.max(...m.objs.map(o=>o.id))+1;const K=['shoe','shoe','guide','hanger','anchor','ubolt','dummy','tpost'],D={'+X':[1,0,0],'-X':[-1,0,0],'+Y':[0,1,0],'-Y':[0,-1,0],'+Z':[0,0,1],'-Z':[0,0,-1]};m.objs.filter(o=>o.type==='pipe'&&!o.ex&&+o.len>=700).forEach(o=>{if((o.id*7+SUP.length)%3===2)return;const a=D[o.axis]||[1,0,0],t=Math.round(o.len*(0.3+((o.id*13)%5)/10)/10)*10;const sk=K[(o.id*5+k++)%K.length];if(Math.abs(a[1])>.9&&['shoe','guide','dummy','tpost','ubolt'].includes(sk))return;m.objs.push({id:nid++,type:'support',sk,nps:o.nps,h:100,axis:o.axis,host:o.id,ln:o.ln,pos:o.pos.map((v,i)=>Math.round((v+a[i]*t)*10)/10),tag:'SP-'+String(k).padStart(3,'0'),status:'미착수',note:''})})} /* SUP=1: 서포트 왕복 시험 */P3D.loadModel(m);const o=P3D.getObjs();o.forEach(x=>{try{const pp=P3D._ports(x.id);if(x.type==="elbow"){const c=P3D._cpts(x.id);x._c=c&&c.length===3?c[1]:null}if(!x._c&&pp&&pp.length){x._c=[0,1,2].map(i=>pp.reduce((a,q)=>a+q.p[i],0)/pp.length);if(x.type==='tee'&&pp.length===3)x._c=[0,1,2].map(i=>(pp[0].p[i]+pp[2].p[i])/2)}}catch(e){}});return {objs:JSON.parse(JSON.stringify(o)),errs:(m.errs||[]).map(e=>e.msg)}},[R,process.env.OL||'',process.env.SUP||'']);
   rec.buildErrs=A.errs;const SA=snap(A.objs);
   const svgs=await p.evaluate(()=>P3D._isoSVGs());rec.sheets=svgs.length;
   const files=[];for(let i=0;i<svgs.length;i++){await pp.setContent(`<html><head><style>@page{size:420mm 297mm;margin:0}body{margin:0}svg{width:420mm;height:297mm;display:block}</style></head><body>${svgs[i]}</body></html>`);const f=path.join(PDFD,`c${n}_${i+1}.pdf`);await pp.pdf({path:f,width:'420mm',height:'297mm',printBackground:true});files.push(f)}
   await p.goto((process.env.URL||'http://localhost:8766/'));await p.waitForTimeout(900);await p.fill('#jnm','rt'+n);await p.click('#jgo');await p.waitForTimeout(500);
   await p.evaluate(()=>document.getElementById('bat').click());await p.setInputFiles('#attin',files);await p.waitForTimeout(800);
   await p.evaluate(()=>P3DX.batchPick());await p.waitForTimeout(300);await p.click('[data-bt=go]');
   await p.waitForFunction(()=>{const B=P3DX._B();return B&&!B.run},null,{timeout:240000,polling:500});
   const Bres=await p.evaluate(()=>{const B=P3DX._B();const o=P3D.getObjs();o.forEach(x=>{try{const pp=P3D._ports(x.id);if(x.type==="elbow"){const c=P3D._cpts(x.id);x._c=c&&c.length===3?c[1]:null}if(!x._c&&pp&&pp.length){x._c=[0,1,2].map(i=>pp.reduce((a,q)=>a+q.p[i],0)/pp.length);if(x.type==='tee'&&pp.length===3)x._c=[0,1,2].map(i=>(pp[0].p[i]+pp[2].p[i])/2)}}catch(e){}});
     return {objs:JSON.parse(JSON.stringify(o)),items:B.list.map(it=>({st:it.st,why:it.why,flags:(it.flags||[]).map(f=>f.at+' '+f.why),ln:it.ln,placed:it.placed&&it.placed.kind,bErrs:it.W&&it.W.bErrs?it.W.bErrs.map(e=>e.msg):[],txt:it.W&&it.W.txtMode}))}});
   rec.items=Bres.items;const SB=snap(Bres.objs);Object.assign(rec,compare(SA,SB));const cz=X=>X.filter(o=>o.type!=='pipe').map(o=>o.type[0]+(o.kind?':'+o.kind:'')+' '+o.nps+' '+(o.c?o.c.map(Math.round).join(','):'-'));rec.A=cz(SA);rec.B=cz(SB);rec.LA=SA.filter(o=>o.type==='pipe').map(o=>Math.round(o.len));rec.LB=SB.filter(o=>o.type==='pipe').map(o=>Math.round(o.len));rec.R=R;
  }catch(e){rec.err=String(e.message||e).slice(0,300)}
  rec.ms=Date.now()-t0;rec.pageErrs=(p._errs||[]).slice(0,3);fs.appendFileSync(OUT,JSON.stringify(rec)+'\n');
  console.log(n,'L'+level,rec.ok?'OK ':'BAD',rec.sup&&(rec.sup[0]||rec.sup[1])?'SUP'+JSON.stringify(rec.sup)+' '+rec.supK.join(' | '):'',rec.err||'',rec.cnt?JSON.stringify(rec.cnt):'',rec.pos?JSON.stringify(rec.pos):'',(rec.ms/1000).toFixed(1)+'s')}
 await b.close()})();
