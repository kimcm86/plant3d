const {chromium}=require('playwright');
const c30=Math.cos(Math.PI/6);const P=(p,d,L)=>[p[0]+d[0]*L,p[1]+d[1]*L];
const W=[-c30,-.5],U=[c30,-.5],D=[0,1];
function svg(){const L=[],D2=[],T=[];
 const K=[700,520];                       // 엘보 구석
 L.push([P(K,D,160),K]); D2.push(P(K,D,30),P(K,D,130));
 const F=P(K,W,300);                      // 플랜지 면
 L.push([K,F]); D2.push(P(K,W,30),P(F,W,-22));
 // 밸브(정상 비교용): 세로 배관 중간에 틈 + 나비 기호
 // 플랜지 ‖ (세로선 두 줄)
 [0,3].forEach(o=>{const c=P(F,W,o);L.push([P(c,D,-8),P(c,D,8),1.4])});
 // 기존 라인 점선(세로) — 플랜지 너머 14pt 지점을 지남
 const X=P(F,W,11);for(let y=-70;y<70;y+=8)L.push([P(X,D,y),P(X,D,y+4),.8]);
 // 띄움 뒤 라벨선 + 글자
 const A0=P(F,W,22),A1=P(F,W,150);L.push([A0,A1,.9]);
 const tp=P(F,W,120);T.push(`<text x="${tp[0]}" y="${tp[1]-6}" font-size="13" transform="rotate(-30 ${tp[0]} ${tp[1]-6})" font-family="Arial">2"-ATO</text>`);
 // 비교용: 오른쪽 위로 나가는 배관에 게이트 밸브(틈 + 나비)
 const B0=P(K,U,0),V=P(K,U,140),B1=P(K,U,320);L.push([B0,P(V,U,-14)],[P(V,U,14),B1]);D2.push(P(K,U,30),P(B1,U,-30));
 const n=[.5,c30];[[-14,7],[14,-7]].forEach(([a,b])=>{});const bt=[P(P(V,U,-12),D,-7),P(P(V,U,12),D,7),P(P(V,U,12),D,-7),P(P(V,U,-12),D,7)];
 L.push([bt[0],bt[1],1.2],[bt[1],bt[2],1.2],[bt[2],bt[3],1.2],[bt[3],bt[0],1.2]);
 [-14,-11,11,14].forEach(o=>{const c=P(V,U,o);L.push([P(c,D,-8),P(c,D,8),1.4])});
 L.push([B1,P(B1,D,120)]);D2.push(P(B1,D,30));
 return `<svg xmlns="http://www.w3.org/2000/svg" width="1190" height="842" viewBox="0 0 1190 842"><rect width="1190" height="842" fill="#fff"/>${L.map(([a,b,w])=>`<line x1="${a[0]}" y1="${a[1]}" x2="${b[0]}" y2="${b[1]}" stroke="#000" stroke-width="${w||1.6}"/>`).join('')}${D2.map(d=>`<circle cx="${d[0]}" cy="${d[1]}" r="2.6" fill="#000"/>`).join('')}${T.join('')}</svg>`;}
(async()=>{const b=await chromium.launch();const p=await b.newPage();await p.setContent(`<html><body style="margin:0">${svg()}</body></html>`);await p.pdf({path:''+require('path').resolve(process.env.T_DIR||'t')+'/synATO.pdf',width:'420mm',height:'297mm',printBackground:true,pageRanges:'1'});await p.screenshot({path:'ato.png',clip:{x:300,y:250,width:700,height:400}});await b.close()})();
