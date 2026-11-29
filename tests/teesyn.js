// 합성 도면: A=실제 비율 티(가지에 용접점), B=용접점 사이에 닿은 무용접점 선(보조선 같은 것), C=B와 같지만 본선 용접점이 비대칭
const {chromium}=require('playwright');const fs=require('fs');
const c30=Math.cos(Math.PI/6),s30=.5;
const P=(p,d,L)=>[p[0]+d[0]*L,p[1]+d[1]*L];
const U=[c30,-s30],W=[-c30,-s30],V=[0,1]; // +X(30°), 150°, 아래
function svg(kind){
 const N=[400,420];let L=[],D=[];
 const A0=P(N,U,-260),A1=P(N,U,260);L.push([A0,A1]);
 // 본선 끝 처리: 양 끝에서 꺾여 내려가는 엘보 + 용접점 (배관으로 잡히게)
 [A0,A1].forEach(e=>{const b=P(e,V,150);L.push([e,b]);D.push(P(e,V,30));});
 D.push(P(A0,U,30),P(A1,U,-30));
 const r1=kind==='C'?22:36,r2=36;D.push(P(N,U,-r1),P(N,U,r2));
 const B1=P(N,W,140);L.push([kind==='D'?P(N,W,4):N,B1]);const B2=P(B1,[0,-1],160);L.push([B1,B2]);D.push(P(B1,[0,-1],30),P(B2,[0,-1],-30));
 if(kind==='A')D.push(P(N,W,30));
 return `<svg xmlns="http://www.w3.org/2000/svg" width="1190" height="842" viewBox="0 0 1190 842"><rect width="1190" height="842" fill="#fff"/>${L.map(([a,b])=>`<line x1="${a[0]}" y1="${a[1]}" x2="${b[0]}" y2="${b[1]}" stroke="#000" stroke-width="1.6"/>`).join('')}${D.map(d=>`<circle cx="${d[0]}" cy="${d[1]}" r="2.6" fill="#000"/>`).join('')}</svg>`;}
(async()=>{const b=await chromium.launch();const p=await b.newPage();
for(const k of ['A','B','C','D']){await p.setContent(`<html><body style="margin:0">${svg(k)}</body></html>`);await p.pdf({path:`${require('path').resolve(process.env.T_DIR||'t')}/syn${k}.pdf`,width:'420mm',height:'297mm',printBackground:true,pageRanges:'1'});}
await b.close()})();
