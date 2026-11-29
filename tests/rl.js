const {chromium}=require('playwright');(async()=>{const b=await chromium.launch();const p=await b.newPage();p.on('pageerror',e=>console.log('ERR',e.message));
await p.goto((process.env.URL||'http://localhost:8766/'));await p.waitForTimeout(1500);await p.fill('#jnm','a');await p.click('#jgo');await p.waitForTimeout(1500);
await p.evaluate(async()=>{const R=await (await fetch('t/mock_route.json')).json();P3D.loadModel(P3DX.buildRoute(R,'t'))});await p.waitForTimeout(1500);
await p.reload();await p.waitForTimeout(2000);console.log(await p.evaluate(()=>({jobm:document.getElementById('jobm').hidden,html:document.getElementById('jobmb').innerHTML.slice(0,300)})));await b.close()})();
