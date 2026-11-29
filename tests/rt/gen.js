// 무작위 배관 경로 생성기 (PLANT 3D route JSON)
const AX={'+X':[1,0,0],'-X':[-1,0,0],'+Y':[0,1,0],'-Y':[0,-1,0],'+Z':[0,0,1],'-Z':[0,0,-1]};
const SZ=[1,1.5,2,3,4,6,8];
function rng(seed){let s=seed>>>0||1;return()=>{s^=s<<13;s>>>=0;s^=s>>17;s^=s<<5;s>>>=0;return s/4294967296}}
function gen(seed,level){const R=rng(seed*2654435761),pick=a=>a[Math.floor(R()*a.length)],ri=(a,b)=>a+Math.floor(R()*(b-a+1));
 const nps=pick(level<=1?[2,3,4,6]:SZ),Dmm=nps*25.4;const segs=[];let tid=0;
 const perp=d=>Object.keys(AX).filter(k=>{const a=AX[k],b=AX[d];return a[0]*b[0]+a[1]*b[1]+a[2]*b[2]===0});
 const near=(a,b)=>{ // 새 구간 a→b가 기존 구간과 너무 가까운지 (샘플링)
  const L=Math.hypot(b[0]-a[0],b[1]-a[1],b[2]-a[2]),n=Math.max(2,Math.ceil(L/100));for(let i=0;i<=n;i++){const t=i/n,p=a.map((v,k)=>v+(b[k]-v)*t);for(const s of segs){if(Math.hypot(s.b[0]-a[0],s.b[1]-a[1],s.b[2]-a[2])<1||Math.hypot(s.a[0]-a[0],s.a[1]-a[1],s.a[2]-a[2])<1)continue;const d=sd(p,s.a,s.b);if(d<350)return true}}return false};
 const sd=(p,a,b)=>{const d=b.map((v,k)=>v-a[k]),L2=d[0]*d[0]+d[1]*d[1]+d[2]*d[2]||1,t=Math.max(0,Math.min(1,((p[0]-a[0])*d[0]+(p[1]-a[1])*d[1]+(p[2]-a[2])*d[2])/L2));return Math.hypot(p[0]-a[0]-d[0]*t,p[1]-a[1]-d[1]*t,p[2]-a[2]-d[2]*t)};
 const runs=[];
 function makeRun(id,start,p0,dir,sz,depth,maxSteps){const run={id,start,dir,nps:sz,steps:[]};runs.push(run);let p=p0.slice(),d=dir,z=sz,last=null;
  const n=maxSteps;for(let k=0;k<n;k++){const D=z*25.4,minL=Math.max(300,Math.round(4.5*D/50)*50);
   const opts=['elbow','elbow','elbow'];if(level>=2)opts.push('valve','flange');if(level>=3&&depth<2)opts.push('tee','tee');if(level>=3&&z>1)opts.push('reducer');if(level>=4)opts.push('elbow','tee');
   let t=pick(opts);if(k===n-1)t='end';
   let L=Math.round((minL+R()*(t==='elbow'?3500:2000))/50)*50;if(level>=4&&R()<.3)L=minL;
   let nd=d;if(t==='elbow'){nd=pick(perp(d))}
   const q=p.map((v,i)=>v+AX[d][i]*L);
   // 충돌 검사 (현재 구간 + 엘보 뒤 첫 구간 여유)
   if(near(p,q)){if(k===0)return null; t='end';}
   segs.push({a:p.slice(),b:q.slice()});
   const st={t,d:L};
   if(t==='elbow')st.to=nd;
   else if(t==='valve'){st.vt=pick(['gate','gate','globe','check','ball']);st.conn='flg'}
   else if(t==='reducer'){const sm=SZ.filter(s=>s<z);if(!sm.length){st.t='flange'}else{st.nps2=pick(sm.slice(-2));}}
   else if(t==='tee'){const bd=pick(perp(d)),sm=SZ.filter(s=>s<=z);const b2=level>=4&&R()<.5?pick(sm.slice(-3)):z;st.id='T'+(++tid);st.branch=bd;st.nps2=b2;
     const bp=q.map((v,i)=>v+AX[bd][i]*0);const save=segs.length;const br=makeRun('B'+tid,{tee:st.id},q,bd,b2,depth+1,ri(1,level>=4?4:2));if(!br){st.t='flange';delete st.id;delete st.branch;delete st.nps2;runs.splice(runs.findIndex(r=>r.id==='B'+tid),1)}}
   else if(t==='end'){st.end=level>=2?pick(['open','open','cap','blind','flange']):'open'}
   run.steps.push(st);if(st.t==='reducer')z=st.nps2;
   p=q;d=nd;if(st.t==='end')break}
  run.steps[run.steps.length-1].t!=='end'&&run.steps.push({t:'end',d:Math.max(300,Math.round(4*z*25.4/50)*50),end:'open'});
  return run}
 const steps=level===1?ri(2,4):level===2?ri(3,6):level===3?ri(4,8):ri(6,12);
 const r=makeRun('R1','origin',[0,1000,0],pick(['+X','-X','+Z','-Z']),nps,0,steps);if(!r)return gen(seed+7919,level);
 return{line_no:nps+'"-P-'+(1000+seed%9000)+'-A1A',nps,cls:150,runs}}
module.exports={gen};
if(require.main===module){for(let i=1;i<=3;i++)console.log(JSON.stringify(gen(i,+process.argv[2]||3)))}
