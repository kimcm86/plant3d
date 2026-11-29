// 서버 없이 시험 돌리기 — 모든 시험 앞에 붙이는 준비 파일
//   node -r ./tests/noserver.js tests/reg.js        (시험 파일은 고칠 필요 없음)
//
// 하는 일: 브라우저가 http://localhost:8766/ 에 보내는 요청을 실제 서버 대신 이 파일이 받아서
// 저장소 폴더의 파일을 그대로 돌려줌(python -m http.server 와 같은 파일·같은 주소).
//  - 주소(origin)가 똑같으니 앱 입장에서는 서버로 띄운 것과 구별이 안 됨 (작업 저장·IndexedDB·fetch 모두 동일)
//  - 차이 하나: 오프라인 캐시(service worker)는 끔 — 시험마다 이전 캐시가 끼어들지 않게(결과가 매번 같도록)
//  - 시험 도면은 T_DIR(기본 t/)에서. 주소의 t/... 요청도 T_DIR 로 연결
//  - 서버를 쓰고 싶으면 NOSERVER=0 (이 파일이 아무것도 안 함)
const fs = require('fs'), path = require('path');
if (process.env.NOSERVER !== '0') {
  const ROOT = path.resolve(__dirname, '..'), TD = path.resolve(process.env.T_DIR || path.join(ROOT, 't'));
  const BASE = (process.env.URL || 'http://localhost:8766/').replace(/\/?$/, '/');
  const MIME = { html: 'text/html; charset=utf-8', js: 'application/javascript; charset=utf-8', mjs: 'application/javascript', json: 'application/json', webmanifest: 'application/manifest+json', css: 'text/css', png: 'image/png', jpg: 'image/jpeg', svg: 'image/svg+xml', pdf: 'application/pdf', wasm: 'application/wasm', txt: 'text/plain; charset=utf-8', md: 'text/plain; charset=utf-8', traineddata: 'application/octet-stream', gz: 'application/gzip' };
  const serve = async route => {
    const u = new URL(route.request().url());
    let rel = decodeURIComponent(u.pathname).replace(/^\/+/, '');
    let f = rel.startsWith('t/') ? path.join(TD, rel.slice(2)) : path.join(ROOT, rel);
    if (!path.resolve(f).startsWith(ROOT) && !path.resolve(f).startsWith(TD)) return route.fulfill({ status: 403, body: 'forbidden' });
    try { if (fs.statSync(f).isDirectory()) f = path.join(f, 'index.html'); } catch (_) {}
    if (!fs.existsSync(f)) return route.fulfill({ status: 404, contentType: 'text/html', body: '<h1>404</h1>' });
    const ext = path.extname(f).slice(1).toLowerCase();
    return route.fulfill({ status: 200, contentType: MIME[ext] || 'application/octet-stream', body: fs.readFileSync(f), headers: { 'cache-control': 'no-store' } });
  };
  const pw = require('playwright');
  for (const bt of ['chromium', 'firefox', 'webkit']) {
    const T = pw[bt]; if (!T) continue; const L = T.launch.bind(T);
    T.launch = async (...a) => {
      const b = await L(...a), NC = b.newContext.bind(b);
      b.newContext = async (o = {}) => { const c = await NC({ ...o, serviceWorkers: 'block' }); await c.route(BASE + '**', serve); return c; };
      b.newPage = async (o = {}) => { const c = await b.newContext(o), p = await c.newPage(); p.on('close', () => c.close().catch(() => {})); return p; };
      return b;
    };
  }
}
