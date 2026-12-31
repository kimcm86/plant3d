/* PLANT 3D — ISO 도면 치수 숫자 자동 읽기 (키 없이, 브라우저 안에서)
   CAD에서 뽑은 PDF는 글자가 '짧은 선'으로 그려져 있음 → 짧은 획만 골라 그린 뒤
   아이소 방향(30°/150°/90°)과 기울임을 바로잡아 OCR(tesseract)로 숫자를 읽는다. */
(function () {
  'use strict';
  const LOCAL = !!window.P3D_LOCAL;
  const BASE = LOCAL ? 'vendor/tess/' : null;
  const CDN = {
    lib: 'https://cdn.jsdelivr.net/npm/tesseract.js@5.1.1/dist/tesseract.min.js',
    worker: 'https://cdn.jsdelivr.net/npm/tesseract.js@5.1.1/dist/worker.min.js',
    core: 'https://cdn.jsdelivr.net/npm/tesseract.js-core@5.1.1',
    lang: 'https://cdn.jsdelivr.net/npm/@tesseract.js-data/eng@1.0.0/4.0.0_best_int'
  };
  let worker = null, loading = null;

  function loadScript(src) {
    return new Promise((res, rej) => { const s = document.createElement('script'); s.src = src; s.onload = res; s.onerror = () => rej(new Error('불러오기 실패: ' + src)); document.head.appendChild(s); });
  }
  async function getWorker(onMsg) {
    if (worker) return worker;
    if (loading) return loading;
    loading = (async () => {
      if (!window.Tesseract) await loadScript(LOCAL ? BASE + 'tesseract.min.js' : CDN.lib);
      const opt = LOCAL
        ? { workerPath: BASE + 'worker.min.js', corePath: BASE, langPath: BASE + 'lang' }
        : { workerPath: CDN.worker, corePath: CDN.core, langPath: CDN.lang };
      if (onMsg) opt.logger = m => { if (m && m.status) onMsg(m); };
      const w = await window.Tesseract.createWorker('eng', 1, opt);
      await w.setParameters({ tessedit_char_whitelist: '0123456789', tessedit_pageseg_mode: '11' });
      worker = w; return w;
    })();
    try { return await loading; } finally { loading = null; }
  }

  function segDist(m, p, q) { const dx = q[0] - p[0], dy = q[1] - p[1], L2 = dx * dx + dy * dy || 1; let t = ((m[0] - p[0]) * dx + (m[1] - p[1]) * dy) / L2; t = Math.max(0, Math.min(1, t)); return Math.hypot(m[0] - p[0] - t * dx, m[1] - p[1] - t * dy); }
  // 회전(도)·기울임 조합: 아이소 글자는 축 방향으로 눕고 30° 기울어져 있음
  /* 세로 글자는 놓인 면(X-Y·Z-Y)에 따라 기울임 방향이 둘 → 둘 다 (예: 아래에서 위로 쓴 1600이 반대 기울임이라 못 읽던 문제) */
  const VARS = [[-30, -0.577], [30, 0.577], [0, 0], [90, -0.577], [-90, 0.577], [-30, 0.577], [30, -0.577], [-90, -0.577], [90, 0.577]];

  /* segs: [[a,b],...] 페이지 좌표(pt). region: [x0,y0,x1,y1] (생략하면 전체) */

  /* ---------- 텍스트 층 모드: PDF에 진짜 글자가 있으면 OCR 대신 그대로 ---------- */
  let TXT = null;
  function setText(items) { TXT = items && items.length ? items : null; }
  // 한 줄 글자를 단어로 나눠 단어마다 위치 (가로 글자 기준)
  function txtWords(items) { const out = []; items.forEach(it => { const parts = it.t.split(/\s+/), n = it.t.length || 1; let k = 0; parts.forEach(pt => { const i0 = it.t.indexOf(pt, k); k = i0 + pt.length; const a = i0 / n, b = (i0 + pt.length) / n, x0 = it.x + it.u[0] * it.w * a, x1 = it.x + it.u[0] * it.w * b, ybase = it.y + it.u[1] * it.w * (a + b) / 2, y0 = ybase - it.h * .8, y1 = ybase + it.h * .15; out.push({ t: pt, c: 99, x0: Math.min(x0, x1), y0, x1: Math.max(x0, x1), y1, cx: (x0 + x1) / 2, cy: (y0 + y1) / 2 }); }); }); return out; }
  const txtIn = r => TXT.filter(it => it.cx > r[0] && it.cx < r[2] && it.cy > r[1] && it.cy < r[3]).sort((p, q) => Math.abs(p.cy - q.cy) < 2 ? p.cx - q.cx : p.cy - q.cy);
  /* 글자 방향 찾기: 짧은 획을 글자(이어진 획 묶음)로, 가까운 글자를 낱말로 묶어 낱말의 줄 방향(기준선 각도)과 기울임을 잰다.
     정해 둔 읽기 방향(등각 ±30°·0°·±90°)에 없는 방향의 낱말이 있으면 그 방향(과 뒤집힌 방향)으로도 읽는다 — 경사 배관·돌려 놓은 도면·거꾸로 쓴 치수 */
  function wordAngles(T, base) {
    if (T.length < 4 || T.length > 60000) return [];
    const n = T.length, par = Array.from({ length: n }, (_, i) => i), f = i => { while (par[i] !== i) { par[i] = par[par[i]]; i = par[i]; } return i; };
    const G = 0.7, key = p => Math.floor(p[0] / G) + ',' + Math.floor(p[1] / G), H = new Map();
    T.forEach((q, i) => [q[0], q[1]].forEach(p => { const k = key(p); (H.get(k) || H.set(k, []).get(k)).push(i); }));
    T.forEach((q, i) => [q[0], q[1]].forEach(p => { const gx = Math.floor(p[0] / G), gy = Math.floor(p[1] / G); for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) (H.get((gx + dx) + ',' + (gy + dy)) || []).forEach(j => { if (j === i) return; const r = T[j]; if ([r[0], r[1]].some(e => Math.hypot(e[0] - p[0], e[1] - p[1]) < G)) { const a = f(i), b = f(j); if (a !== b) par[a] = b; } }); }));
    const gl = new Map(); T.forEach((q, i) => { const r = f(i); (gl.get(r) || gl.set(r, []).get(r)).push(q); });
    const glyphs = [...gl.values()].map(qs => { const xs = qs.flatMap(q => [q[0][0], q[1][0]]), ys = qs.flatMap(q => [q[0][1], q[1][1]]); const w = Math.max(...xs) - Math.min(...xs), h = Math.max(...ys) - Math.min(...ys); return { qs, c: [(Math.max(...xs) + Math.min(...xs)) / 2, (Math.max(...ys) + Math.min(...ys)) / 2], s: Math.max(w, h) }; }).filter(g => g.s > 0.8 && g.s < 14);
    if (glyphs.length < 2) return [];
    /* 낱말: 글자 크기의 1.5배 안에 있는 글자끼리 */
    const m = glyphs.length, p2 = Array.from({ length: m }, (_, i) => i), f2 = i => { while (p2[i] !== i) { p2[i] = p2[p2[i]]; i = p2[i]; } return i; };
    const sorted = glyphs.map((g, i) => i).sort((a, b) => glyphs[a].c[0] - glyphs[b].c[0]);
    for (let a = 0; a < m; a++) { const ga = glyphs[sorted[a]]; for (let b = a + 1; b < m; b++) { const gb = glyphs[sorted[b]]; const lim = 1.5 * Math.max(ga.s, gb.s); if (gb.c[0] - ga.c[0] > lim) break; if (Math.hypot(gb.c[0] - ga.c[0], gb.c[1] - ga.c[1]) < lim && Math.max(ga.s, gb.s) < 2.2 * Math.min(ga.s, gb.s)) { const x = f2(sorted[a]), y = f2(sorted[b]); if (x !== y) p2[x] = y; } } }
    const wd = new Map(); glyphs.forEach((g, i) => { const r = f2(i); (wd.get(r) || wd.set(r, []).get(r)).push(g); });
    const votes = [];
    wd.forEach(gs => {
      if (gs.length < 2 || gs.length > 8) return;
      const mx = gs.reduce((a, g) => a + g.c[0], 0) / gs.length, my = gs.reduce((a, g) => a + g.c[1], 0) / gs.length; let sxx = 0, syy = 0, sxy = 0;
      gs.forEach(g => { const dx = g.c[0] - mx, dy = g.c[1] - my; sxx += dx * dx; syy += dy * dy; sxy += dx * dy; });
      const th = 0.5 * Math.atan2(2 * sxy, sxx - syy), lam1 = (sxx + syy) / 2 + Math.hypot((sxx - syy) / 2, sxy), lam2 = (sxx + syy) / 2 - Math.hypot((sxx - syy) / 2, sxy);
      if (lam1 < 4 * Math.max(lam2, 1e-6)) return; /* 한 줄로 늘어선 낱말만 */
      /* 기울임: 기준선을 눕힌 뒤 세로에 가까운 획들의 평균 기울기 */
      const c = Math.cos(-th), s = Math.sin(-th); let sw = 0, sd = 0;
      gs.forEach(g => g.qs.forEach(q => { const dx = (q[1][0] - q[0][0]) * c - (q[1][1] - q[0][1]) * s, dy = (q[1][0] - q[0][0]) * s + (q[1][1] - q[0][1]) * c, L = Math.hypot(dx, dy); if (L < 0.5 || Math.abs(dy) < 0.6 * L) return; sd += (-dx / dy) * L; sw += L; }));
      votes.push({ a: th * 180 / Math.PI, sh: sw ? sd / sw : 0, n: gs.length, c: [mx, my], s: Math.max(...gs.map(g => g.s)) });
    });
    const near = (a, b) => { let d = Math.abs(((a - b) % 360 + 540) % 360 - 180); return d; };
    const peaks = [];
    votes.sort((x, y) => y.n - x.n).forEach(v => { const pk = peaks.find(p => near(p.a, v.a) < 5 || near(p.a, v.a + 180) < 5); if (pk) { pk.n += v.n; pk.shs.push(v.sh); } else peaks.push({ a: v.a, n: v.n, shs: [v.sh] }); });
    const out = [], flips = [];
    peaks.filter(p => p.n >= 3).sort((x, y) => y.n - x.n).forEach(p => {
      const sh = Math.round(p.shs.sort((x, y) => x - y)[p.shs.length >> 1] * 20) / 20;
      const shq = Math.abs(sh) < 0.15 ? 0 : Math.max(-0.8, Math.min(0.8, sh));
      if (base.some(([d, h]) => (near(d, p.a) < 6 || near(d, p.a + 180) < 6) && Math.abs(Math.abs(h) - Math.abs(shq)) < 0.2)) { /* 이미 읽는 등각 방향(바로 선 글자): 뒤집힌 방향은 '못 읽은 낱말'이 남을 때만 */
        [p.a, p.a + 180].forEach(a0 => { const a = ((a0 + 540) % 360) - 180; if (!base.some(([d, h]) => near(d, a) < 6 && Math.abs(h - shq) < 0.2) && !flips.some(([d]) => near(d, a) < 6)) flips.push([a, shq]); }); return; }
      const nearBase = [p.a, p.a + 180].map(a0 => ((a0 + 540) % 360) - 180).filter(a => base.some(([d]) => near(d, a) < 6));
      (nearBase.length ? nearBase : [p.a, p.a + 180]).forEach(a0 => { const a = ((a0 + 540) % 360) - 180, s2 = shq; /* 등각 방향 근처면 바로 선 방향만, 처음 보는 방향이면 양쪽 다 (뒤집어도 기울임 값은 같음) */
        if (base.concat(out).some(([d, h]) => near(d, a) < 6 && Math.abs(h - s2) < 0.2)) return; out.push([a, s2]); });
    });
    const r = out.slice(0, 6); r.flips = flips.slice(0, 4); r.words = votes; return r;
  }
  async function readNumbers(segs, page, opts) {
    opts = opts || {};
    if (TXT) { const NEAR = opts.nearDist || 60, out = [];
      /* 한 글자씩 따로 놓인 숫자(일부 CAD 출력): 같은 방향·같은 줄로 이어 붙은 숫자 조각을 하나로 */
      const frag = TXT.filter(it => /^\d{1,3}$/.test(it.t.trim()) && it.u && it.w > 0), used = new Set(), merged = [];
      frag.forEach(a0 => { if (used.has(a0)) return; let chain = [a0], cur = a0;
        for (let k = 0; k < 6; k++) { const ex = [cur.x + cur.u[0] * cur.w, cur.y + cur.u[1] * cur.w];
          const nx = frag.find(b => !used.has(b) && !chain.includes(b) && Math.abs(((b.ang - cur.ang) % 360 + 540) % 360 - 180) < 4 && Math.abs(b.h - cur.h) < 0.3 * cur.h && Math.hypot(b.x - ex[0], b.y - ex[1]) < 0.45 * cur.h);
          if (!nx) break; chain.push(nx); cur = nx; }
        if (chain.length > 1) { chain.forEach(c => used.add(c)); const L = chain[chain.length - 1], x1 = L.x + L.u[0] * L.w, y1 = L.y + L.u[1] * L.w; merged.push(Object.assign({}, a0, { t: chain.map(c => c.t.trim()).join(''), w: Math.hypot(x1 - a0.x, y1 - a0.y), cx: (a0.cx + L.cx) / 2, cy: (a0.cy + L.cy) / 2 })); } });
      /* 동그라미·타원 풍선 안의 숫자(자재 번호·조각 번호 ①) = 치수 아님: 둘레 8방향 중 7곳 이상을 짧은 곡선 획이 감쌈 */
      const SG = (segs || []).filter(q => !q.isFill && Math.hypot(q[1][0] - q[0][0], q[1][1] - q[0][1]) < 16);
      const inBubble = it => { const h = it.h || 3, c = [it.cx, it.cy], R0 = 0.4 * h, R1 = Math.max(2.6 * h, 0.75 * (it.w || 0) + 1.6 * h), oc = new Set();
        SG.forEach(q => { if (Math.hypot(q[1][0] - q[0][0], q[1][1] - q[0][1]) > 1.3 * h) return; const d0 = Math.hypot(q[0][0] - c[0], q[0][1] - c[1]), d1 = Math.hypot(q[1][0] - c[0], q[1][1] - c[1]); if (d0 < R0 || d1 < R0 || d0 > R1 || d1 > R1) return;
          [q[0], q[1], [(q[0][0] + q[1][0]) / 2, (q[0][1] + q[1][1]) / 2]].forEach(p => oc.add(Math.floor(((Math.atan2(p[1] - c[1], p[0] - c[0]) + Math.PI) / (2 * Math.PI)) * 8) % 8)); });
        return oc.size >= 7; };
      /* 숫자 표기 여러 꼴: 1,250 · 1250mm · (1250) · 1250.0 · 152.5 */
      TXT.filter(it => !used.has(it)).concat(merged).filter(it => !inBubble(it)).forEach(it => { const t0 = it.t.replace(/[,\s]/g, '').replace(/mm$/i, ''), mm = t0.match(/^\(?([1-9]\d{0,5})(\.\d)?\)?$/); if (!mm) return; const t = mm[1] + (mm[2] && mm[2] !== '.0' ? mm[2] : ''); const m = [it.cx, it.cy]; if (opts.near && opts.near.length && !opts.near.some(([p, q]) => segDist(m, p, q) < NEAR)) return; out.push({ v: +t, txt: t, c: 99, p: m, ang: it.ang, h: it.h, var: -1 }); });
      return out; }
    const prog = opts.progress || (() => {});
    const MAXL = opts.maxStroke || 8, NEAR = opts.nearDist || 60;
    let T = segs.filter(q => !q.isFill).filter(([a, b]) => Math.hypot(b[0] - a[0], b[1] - a[1]) < MAXL);
    // 배관 선 가까이에 있는 글자만 (BOM 표·표제란 글자는 빼서 빠르고 덜 헷갈리게)
    if (opts.near && opts.near.length) T = T.filter(([a, b]) => { const m = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]; return opts.near.some(([p, q]) => segDist(m, p, q) < NEAR); });
    if (!T.length) return [];
    let rg = opts.region;
    if (!rg) { const xs = T.flatMap(([a, b]) => [a[0], b[0]]), ys = T.flatMap(([a, b]) => [a[1], b[1]]); rg = [Math.min(...xs) - 10, Math.min(...ys) - 10, Math.max(...xs) + 10, Math.max(...ys) + 10]; }
    // 캔버스 크기 제한 (휴대폰 한도 ~16M 픽셀) 안에서 최대한 크게
    const d1 = Math.hypot(rg[2] - rg[0], rg[3] - rg[1]);
    const K = opts.scale || Math.max(2.5, Math.min(5, Math.sqrt(14e6 / (d1 * d1 * 1.6))));
    prog('치수 읽기 준비 중…');
    const w = await getWorker(); await w.setParameters({ tessedit_char_whitelist: '0123456789', tessedit_pageseg_mode: '11' });
    const cx = (rg[0] + rg[2]) / 2, cy = (rg[1] + rg[3]) / 2, RW = (rg[2] - rg[0]) * K, RH = (rg[3] - rg[1]) * K;
    const WA = wordAngles(T, VARS), out = [], VV = VARS.concat(WA);
    let flipDone = false;
    for (let vi = 0; vi < VV.length; vi++) {
      const [deg, sh] = VV[vi];
      prog('도면 치수 읽는 중… (' + (vi + 1) + '/' + VV.length + ')');
      const th = deg * Math.PI / 180, c = Math.cos(th), s = Math.sin(th);
      // 페이지(pt) → 이미지(px): 중심 기준 회전(+deg = 반시계) 후 기울임(x += sh*y)
      const D = Math.ceil(Math.hypot(RW, RH)), CW = Math.ceil(D + Math.abs(sh) * D), CH = D;
      const fwd = (x, y) => { const X = (x - cx) * K, Y = (y - cy) * K; const rx = X * c + Y * s, ry = -X * s + Y * c; return [rx + sh * ry + CW / 2, ry + CH / 2]; };
      const inv = (u, v) => { const ry = v - CH / 2, rx = u - CW / 2 - sh * ry; const X = rx * c - ry * s, Y = rx * s + ry * c; return [X / K + cx, Y / K + cy]; };
      const cv = document.createElement('canvas'); cv.width = CW; cv.height = CH;
      const g = cv.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, CW, CH); g.strokeStyle = '#000'; g.lineWidth = Math.max(2, K * 0.55); g.lineCap = 'round';
      g.beginPath(); T.forEach(([a, b]) => { const p = fwd(a[0], a[1]), q = fwd(b[0], b[1]); g.moveTo(p[0], p[1]); g.lineTo(q[0], q[1]); }); g.stroke();
      let r;
      try { r = await w.recognize(cv); } catch (e) { continue; }
      (r.data.words || []).forEach(wd => {
        const t = (wd.text || '').trim(); if (!/^[1-9]\d{1,4}$/.test(t) || wd.confidence < 55) return;
        const b = wd.bbox, m = inv((b.x0 + b.x1) / 2, (b.y0 + b.y1) / 2), e = inv(b.x1, (b.y0 + b.y1) / 2), st = inv(b.x0, (b.y0 + b.y1) / 2);
        let ang = Math.atan2(e[1] - st[1], e[0] - st[0]) * 180 / Math.PI;
        const hgt = (b.y1 - b.y0) / K;
        if (hgt < 1.2 || hgt > 12) return;
        if ([1504, 3004, 4004, 6004, 9004, 15004, 25004].includes(+t)) return; /* 플랜지 등급 '300#'의 #을 4로 읽은 것 */
        if (vi >= VARS.length && wd.confidence < 75) return; /* 새로 찾은 방향에서 읽은 숫자는 확신이 높을 때만 */
        out.push({ v: +t, txt: t, c: Math.round(wd.confidence), p: m, ang, h: hgt, var: vi, tier: vi < VARS.length ? 0 : vi < VARS.length + WA.length ? 1 : 2 });
      });
      /* 다 읽고 나서 못 읽은 낱말(숫자 자리)이 여럿 남으면, 거꾸로 쓰인 글자일 수 있으니 뒤집힌 방향으로 한 번 더 */
      if (vi === VV.length - 1 && !flipDone && WA.flips && WA.flips.length) { flipDone = true;
        const left = (WA.words || []).filter(w => w.n >= 2 && !out.some(o => Math.hypot(o.p[0] - w.c[0], o.p[1] - w.c[1]) < Math.max(4, w.s * 1.5)));
        const all = (WA.words || []).filter(w => w.n >= 2).length; /* 글자 대부분을 못 읽었을 때만(도면 전체가 거꾸로) — 일부 남은 글자(태그·라인 번호)를 뒤집어 읽으면 엉뚱한 숫자가 생김 */
        const got = out.filter(o => o.tier === 0).length; if (left.length >= 2 && got < Math.max(3, 0.25 * all)) WA.flips.forEach(v => VV.push(v)); } /* 기본 방향에서 숫자를 거의 못 읽었을 때만 */
    }
    // 같은 자리 중복은 확신이 가장 큰 것만 — 단, 기본 방향(등각)에서 읽은 것이 먼저, 새로 찾은 방향·뒤집은 방향은 빈자리만 채움
    out.sort((a, b) => (a.tier || 0) - (b.tier || 0) || b.c - a.c);
    const keep = [];
    out.forEach(n => { if (!keep.some(k => Math.hypot(k.p[0] - n.p[0], k.p[1] - n.p[1]) < Math.max(4, n.h * 1.2))) keep.push(n); });
    prog('');
    keep.K = K;
    return keep;
  }

  /* 경로 구간(이전 점 → 이 점)마다 가장 알맞은 치수를 하나씩 붙임 */
  /* 치수가 실제로 재는 구간: 숫자 옆 치수선의 양 끝 화살촉 → 그 끝에 닿은 치수보조선을 따라 배관까지 → 배관 위 두 점.
     등각 도면은 보조선이 비스듬해(배관에 수직이 아님) 숫자 자리만 보고는 앞뒤 구간과 헷갈리기 쉬움 — 보조선을 따라가면 정확 */
  function numSpan(n, u, arrows, segs, lines) {
    const key = Math.round(((Math.atan2(u[1], u[0]) * 180 / Math.PI) % 180 + 180) % 180); n._sp = n._sp || {}; if (key in n._sp) return n._sp[key]; n._sp[key] = null;
    if (!arrows || !segs) return null;
    const hh = Math.max(6, 1.8 * (n.h || 4));
    const tips = arrows.filter(t => { const dl = Math.hypot(t.dir[0], t.dir[1]) || 1; if (Math.abs((t.dir[0] * u[0] + t.dir[1] * u[1]) / dl) < 0.95) return false; const w = [t.tip[0] - n.p[0], t.tip[1] - n.p[1]]; return Math.abs(w[0] * u[1] - w[1] * u[0]) < hh && Math.abs(w[0] * u[0] + w[1] * u[1]) < 1600; })
      .map(t => ({ p: t.tip, s: (t.tip[0] - n.p[0]) * u[0] + (t.tip[1] - n.p[1]) * u[1], o: (t.tip[0] - n.p[0]) * u[1] - (t.tip[1] - n.p[1]) * u[0] }));
    /* 치수선이 여러 줄 겹쳐 있으면(부분 치수 줄 + 전체 치수 줄) 글자에 가장 가까운 줄에서 양쪽 화살촉이 다 있는 줄을 씀 */
    let A = null, B = null; for (const o of tips.map(x => x.o).sort((x, y) => Math.abs(x) - Math.abs(y))) { const T2 = tips.filter(x => Math.abs(x.o - o) < 1.5);
      const a2 = T2.filter(x => x.s < 0).sort((x, y) => y.s - x.s)[0], b2 = T2.filter(x => x.s > 0).sort((x, y) => x.s - y.s)[0]; if (a2 && b2) { A = a2; B = b2; break; } }
    if (!A || !B) { A = tips.filter(x => x.s < 0).sort((x, y) => y.s - x.s)[0]; B = tips.filter(x => x.s > 0).sort((x, y) => x.s - y.s)[0]; } if (!A || !B) return null;
    const foot = tip => { let best = null;
      segs.forEach(q => { if (q.isFill) return; const a = q[0], b = q[1], L = Math.hypot(b[0] - a[0], b[1] - a[1]); if (L < 5) return; const e = [(b[0] - a[0]) / L, (b[1] - a[1]) / L]; if (Math.abs(e[0] * u[0] + e[1] * u[1]) > 0.94) return; /* 치수선과 나란한 선은 보조선 아님 */
        const w = [tip[0] - a[0], tip[1] - a[1]], tt = w[0] * e[0] + w[1] * e[1]; if (Math.abs(w[0] * e[1] - w[1] * e[0]) > 1.2 || tt < -3 || tt > L + 3) return;
        /* 보조선은 화살촉에서 배관 쪽으로 뻗음 → 그 쪽(긴 쪽)으로만, 보조선 길이 + 배관과 띄운 틈(40pt)까지.
           보조선이 다른 배관을 지나며 끊겨 그려진 경우(배관 우선 표기)는 한 줄로 이어진 다음 토막까지 길이에 넣음 */
        const chain = sg => { let reach = sg > 0 ? L - tt : tt;
          for (let it = 0; it < 4; it++) { const fe = [tip[0] + e[0] * sg * reach, tip[1] + e[1] * sg * reach]; const nx = segs.find(z => { if (z.isFill || z === q) return false; const zl = Math.hypot(z[1][0] - z[0][0], z[1][1] - z[0][1]); if (zl < 2) return false; const ez = [(z[1][0] - z[0][0]) / zl, (z[1][1] - z[0][1]) / zl]; if (Math.abs(ez[0] * e[1] - ez[1] * e[0]) > 0.03) return false;
              return [z[0], z[1]].some(P0 => { const w2 = [P0[0] - fe[0], P0[1] - fe[1]], al = (w2[0] * e[0] + w2[1] * e[1]) * sg; return al > 0.5 && al < 14 && Math.abs(w2[0] * e[1] - w2[1] * e[0]) < 0.8; }); });
            if (!nx) break; const far = [nx[0], nx[1]].map(P0 => ((P0[0] - tip[0]) * e[0] + (P0[1] - tip[1]) * e[1]) * sg); reach = Math.max(reach, ...far); }
          return reach; };
        const rP = chain(1), rN = chain(-1), sg = rP >= rN ? 1 : -1, reach = Math.max(rP, rN) + 40; /* 보조선이 끊겨 있어도 이어진 토막까지 세어 더 긴 쪽(배관 쪽)으로 */
        /* 보조선 연장이 배관(이 방향과 나란한 경로 선)과 만나는 곳 */
        lines.forEach(([p0, p1]) => { const lL = Math.hypot(p1[0] - p0[0], p1[1] - p0[1]); if (lL < 2) return; const lu = [(p1[0] - p0[0]) / lL, (p1[1] - p0[1]) / lL]; if (Math.abs(lu[0] * u[0] + lu[1] * u[1]) < 0.985) return;
          const den = e[0] * lu[1] - e[1] * lu[0]; if (Math.abs(den) < 0.2) return; const k = ((p0[0] - tip[0]) * lu[1] - (p0[1] - tip[1]) * lu[0]) / den, F = [tip[0] + e[0] * k, tip[1] + e[1] * k];
          const ft = ((F[0] - p0[0]) * lu[0] + (F[1] - p0[1]) * lu[1]) / lL; if (ft < -0.15 || ft > 1.15 || k * sg < 0 || Math.abs(k) > reach) return;
          if (!best || Math.abs(k) < Math.abs(best.k)) best = { k, F }; }); });
      if (!best) { /* 치수선 화살촉이 보조선 없이 다른 배관(경로 선)에 바로 닿음 → 그 배관과 이 방향 배관의 교점(엘보 중심)까지 */
        lines.forEach(([a, b]) => { const L = Math.hypot(b[0] - a[0], b[1] - a[1]); if (L < 5) return; const e = [(b[0] - a[0]) / L, (b[1] - a[1]) / L]; if (Math.abs(e[0] * u[0] + e[1] * u[1]) > 0.94) return;
          const w = [tip[0] - a[0], tip[1] - a[1]], tt = w[0] * e[0] + w[1] * e[1]; if (Math.abs(w[0] * e[1] - w[1] * e[0]) > 1.5 || tt < -3 || tt > L + 3) return;
          lines.forEach(([p0, p1]) => { const lL = Math.hypot(p1[0] - p0[0], p1[1] - p0[1]); if (lL < 2) return; const lu = [(p1[0] - p0[0]) / lL, (p1[1] - p0[1]) / lL]; if (Math.abs(lu[0] * u[0] + lu[1] * u[1]) < 0.985) return;
            const den = e[0] * lu[1] - e[1] * lu[0]; if (Math.abs(den) < 0.2) return; const k = ((p0[0] - tip[0]) * lu[1] - (p0[1] - tip[1]) * lu[0]) / den, F = [tip[0] + e[0] * k, tip[1] + e[1] * k];
            const ft = ((F[0] - p0[0]) * lu[0] + (F[1] - p0[1]) * lu[1]) / lL, fa = tt + k; if (ft < -0.02 || ft > 1.02 || fa < -3 || fa > L + 3) return; /* 교점이 두 배관 선 위(끝)에 있어야 */
            if (!best || Math.abs(k) < Math.abs(best.k)) best = { k, F }; }); }); }
      return best && best.F; };
    const F1 = foot(A.p), F2 = foot(B.p); if (!F1 || !F2) return null;
    return n._sp[key] = [F1, F2];
  }
  function assign(route, nums, arrows, segs) {
    const lines = []; route.runs.forEach(r => { let a = r._p0; r.steps.forEach(st => { if (a && st._p) lines.push([a, st._p]); if (st._p) a = st._p; }); });
    const used = new Set(), cands = [], pre = new Set();
    /* 서포트에서 나뉜 연속 치수: 한 직선 구간 위에 서포트가 있고, 그 앞·뒤로 같은 방향·같은 줄의 치수가 하나씩 있으면 두 값을 더해 그 구간 길이로 */
    const adf = (x, y) => { let q = Math.abs(((x - y) % 180 + 180) % 180); return Math.min(q, 180 - q); };
    (route._sups || []).forEach(sp => route.runs.forEach((r, ri) => r.steps.forEach((s, si) => {
      if (pre.has(ri + ':' + si)) return; const p0 = si === 0 ? r._p0 : r.steps[si - 1]._p, p1 = s._p; if (!p0 || !p1) return;
      const L = Math.hypot(p1[0] - p0[0], p1[1] - p0[1]); if (L < 20) return; const u = [(p1[0] - p0[0]) / L, (p1[1] - p0[1]) / L], sa = Math.atan2(u[1], u[0]) * 180 / Math.PI;
      const w = [sp.p[0] - p0[0], sp.p[1] - p0[1]], ts = (w[0] * u[0] + w[1] * u[1]) / L; if (ts < 0.04 || ts > 0.96 || Math.abs(w[0] * u[1] - w[1] * u[0]) > 4) return;
      const C = nums.map((n, ni) => { if (used.has(ni) || adf(n.ang, sa) > 12) return null; const v = [n.p[0] - p0[0], n.p[1] - p0[1]], t = (v[0] * u[0] + v[1] * u[1]) / L, d = v[0] * u[1] - v[1] * u[0]; return Math.abs(d) < 70 && t > -0.05 && t < 1.05 ? { ni, t, d } : null; }).filter(Boolean);
      const A = C.filter(c => c.t < ts), B = C.filter(c => c.t > ts); let best = null;
      A.forEach(a => B.forEach(b => { if (Math.abs(a.d - b.d) > 6 || Math.sign(a.d) !== Math.sign(b.d)) return; const sc = Math.abs(a.d) + Math.abs(a.t - ts / 2) * L * 0.3 + Math.abs(b.t - (1 + ts) / 2) * L * 0.3; if (!best || sc < best.sc) best = { a, b, sc }; }));
      if (!best || C.some(c => c !== best.a && c !== best.b && Math.abs(c.d - best.a.d) < 6 && c.t > 0.1 && c.t < 0.9 && Math.abs(c.t - ts) > 0.08)) return; /* 구간 전체를 재는 치수가 따로 있으면 쓰지 않음 */
      /* 보조선·화살촉으로 이 구간 처음~끝을 통째로 재는 치수(전체 치수 줄)가 있으면 서포트 위치 치수를 더하지 않음 */
      if (nums.some(n => { if (adf(n.ang, sa) > 18 || !(n.v > 0)) return false; const z = numSpan(n, u, arrows, segs, lines); if (!z) return false; const f = z.map(F => (F[0] - p0[0]) * u[0] + (F[1] - p0[1]) * u[1]); return Math.abs(Math.min(...f)) < 4 && Math.abs(Math.max(...f) - L) < 4; })) return;
      const n1 = nums[best.a.ni], n2 = nums[best.b.ni]; used.add(best.a.ni); used.add(best.b.ni); pre.add(ri + ':' + si);
      s.ocr = { v: n1.v + n2.v, c: Math.min(n1.c, n2.c), p: n2.p, h: n2.h, amb: false, off: false, sum: [n1.v, n2.v], ps: [n1.p, n2.p] };
    })));
    route.runs.forEach((r, ri) => r.steps.forEach((s, si) => {
      const p0 = si === 0 ? r._p0 : r.steps[si - 1]._p, p1 = s._p; if (!p0 || !p1) return;
      const L = Math.hypot(p1[0] - p0[0], p1[1] - p0[1]); if (L < 2) return;
      const u = [(p1[0] - p0[0]) / L, (p1[1] - p0[1]) / L], sa = Math.atan2(u[1], u[0]) * 180 / Math.PI;
      nums.forEach((n, ni) => {
        const adiff = (x, y) => { let q = Math.abs(((x - y) % 180 + 180) % 180); return Math.min(q, 180 - q); };
        let da = adiff(n.ang, sa), off = false;
        if (s.rollSeg && s.legA && da > 18) { const dl = Math.min(...s.legA.map(x => adiff(n.ang, x))); da = dl; off = true; } // 경사 구간: 배관을 따라 잰 치수가 우선, 없으면 빗금 삼각형 변 치수
        /* 글자 방향이 배관 방향과 같아야 함 — 단, 숫자를 늘 가로로 쓰는 도면(글자 방향 ≠ 치수선 방향)은 숫자 옆에 이 구간과 나란한 치수선 화살촉이 있으면 받아들임 */
        let unal = 0; if (da > 18) { const ok = arrows && arrows.some(a => { const al = Math.hypot(a.dir[0], a.dir[1]) || 1; if (Math.abs(a.dir[0] * u[0] + a.dir[1] * u[1]) < 0.9 * al) return false; const w = [a.tip[0] - n.p[0], a.tip[1] - n.p[1]]; return Math.abs(w[0] * u[1] - w[1] * u[0]) < 10 && Math.abs(w[0] * u[0] + w[1] * u[1]) < L * 0.8 + 30; }); if (!ok) return; unal = 14; da = 0; }
        const v = [n.p[0] - p0[0], n.p[1] - p0[1]], t = (v[0] * u[0] + v[1] * u[1]) / L, d = Math.abs(v[0] * u[1] - v[1] * u[0]);
        if (t < -1.5 || t > 2.5 || d > 90) return;
        /* 보조선을 따라 찾은 실제 측정 구간이 있으면 그것으로 점수 (양 끝이 이 구간 양 끝과 얼마나 맞나) — 등각 보조선은 비스듬해 숫자가 구간 밖으로 밀려 보일 수 있으므로 자리 범위 검사는 구간을 못 찾을 때만 */
        const sp = numSpan(n, u, arrows, segs, lines);
        let spanSc = null, gap = null, offSpan = 0; { if (sp) { const fs = sp.map(F => [((F[0] - p0[0]) * u[0] + (F[1] - p0[1]) * u[1]) / L, Math.abs((F[0] - p0[0]) * u[1] - (F[1] - p0[1]) * u[0])]);
          if (fs.every(f => f[1] < 3)) { const lo = Math.min(fs[0][0], fs[1][0]), hi = Math.max(fs[0][0], fs[1][0]), pvS = si > 0 ? r.steps[si - 1] : null;
            const vIn = pvS && pvS.t === 'valve' ? 22 : 0, vOut = s.t === 'valve' ? 22 : 0; /* 밸브 면까지 잰 치수 — 끝이 밸브 중심에서 기호 반쯤 떨어짐 */
            gap = [lo * L, (1 - hi) * L]; spanSc = Math.max(0, Math.abs(lo) * L - vIn) + Math.max(0, Math.abs(1 - hi) * L - vOut); } else offSpan = 30; /* 이 숫자가 재는 구간은 다른 배관 위 */ } }
        if (spanSc == null && (t < -0.25 || t > 1.25 || d > 70)) return;
        // 밸브 자리 바로 위의 숫자는 그 밸브의 면간(F-F) 치수일 가능성이 큼 → 앞뒤 구간 치수 후보에서 뒤로
        const pv = si > 0 ? r.steps[si - 1] : null, ffP = (s.t === "valve" && Math.abs(t - 1) * L < 25 ? 25 : 0) + (pv && pv.t === "valve" && Math.abs(t) * L < 25 ? 25 : 0);
        /* 치수선 화살촉이 숫자 옆(같은 방향 선 위)에 없으면 치수가 아닐 수 있음(라벨 글자를 숫자로 잘못 읽음 등) → 뒤로 */
        const noArr = arrows && arrows.length && !arrows.some(a => { const al = Math.hypot(a.dir[0], a.dir[1]) || 1; if (Math.abs(a.dir[0] * u[0] + a.dir[1] * u[1]) < 0.85 * al) return false; const w = [a.tip[0] - n.p[0], a.tip[1] - n.p[1]]; return Math.abs(w[0] * u[1] - w[1] * u[0]) < 10 && Math.abs(w[0] * u[0] + w[1] * u[1]) < L * 0.8 + 30; }) ? 30 : 0;
        const sc = spanSc != null ? spanSc * 1.2 + d * 0.1 + da * 0.4 - n.c * 0.05 + unal + (spanSc > 25 ? 40 : 0) : d + Math.abs(t - 0.5) * L * 0.35 + da * 0.4 - n.c * 0.05 + ffP + noArr + unal + offSpan;
        cands.push({ ri, si, ni, sc, off, gap });
      });
    }));
    cands.sort((a, b) => a.sc - b.sc);
    const done = new Set();
    cands.forEach(c => {
      const key = c.ri + ':' + c.si; if (pre.has(key) || done.has(key) || used.has(c.ni)) return;
      done.add(key); used.add(c.ni);
      const n = nums[c.ni], s = route.runs[c.ri].steps[c.si];
      // 값이 다른 후보가 거의 비슷한 자리에 있으면 '헷갈림' 표시 → 사용자에게 확인
      const alt = cands.find(o => o.ri === c.ri && o.si === c.si && o.ni !== c.ni && nums[o.ni].v !== n.v && !used.has(o.ni));
      s.ocr = { v: n.v, c: n.c, p: n.p, h: n.h, amb: !!(alt && alt.sc - c.sc < 8), off: !!c.off }; if (c.gap) s.ocr.gap = c.gap; /* 측정 구간 끝이 경로 점에서 떨어진 거리(pt) [앞, 뒤] — 밸브 면까지 잰 치수 판단에 씀 */
    });
    /* 이어진 치수(체인): 한 구간을 치수 여러 개가 이어서 잼(배관 이음 용접마다 6000·6000·3000…, 벤트 자리 150+1200 등) → 합이 그 구간 길이.
       보조선으로 찾은 측정 구간이 이 구간 위에서 빈틈 없이 이어져 처음부터 끝까지 덮을 때만 */
    route.runs.forEach((r, ri) => r.steps.forEach((s, si) => {
      const p0 = si === 0 ? r._p0 : r.steps[si - 1]._p, p1 = s._p; if (!p0 || !p1 || s.rollSeg) return;
      const L = Math.hypot(p1[0] - p0[0], p1[1] - p0[1]); if (L < 8) return; const u = [(p1[0] - p0[0]) / L, (p1[1] - p0[1]) / L], sa = Math.atan2(u[1], u[0]) * 180 / Math.PI;
      const adiff = (x, y) => { let q = Math.abs(((x - y) % 180 + 180) % 180); return Math.min(q, 180 - q); };
      const sp = [];
      nums.forEach((n, ni) => { if (adiff(n.ang, sa) > 18 || !(n.v > 0)) return; const z = numSpan(n, u, arrows, segs, lines); if (!z) return;
        const f = z.map(F => [((F[0] - p0[0]) * u[0] + (F[1] - p0[1]) * u[1]), Math.abs((F[0] - p0[0]) * u[1] - (F[1] - p0[1]) * u[0])]); if (f.some(x => x[1] > 3)) return;
        const lo = Math.min(f[0][0], f[1][0]), hi = Math.max(f[0][0], f[1][0]); if (lo < -4 || hi > L + 4 || hi - lo < 3) return; sp.push({ ni, lo, hi }); });
      if (sp.length < 2) return; sp.sort((x, y) => x.lo - y.lo);
      const pv = si > 0 ? r.steps[si - 1] : null, tIn = pv && pv.t === 'valve' ? 22 : 3, tOut = s.t === 'valve' ? 22 : 3;
      /* 처음부터: 겹치지 않고 이어지는 사슬 하나 고르기 */
      const ch = []; let cur = null; for (const z of sp) { if (!ch.length) { if (z.lo > tIn) break; ch.push(z); cur = z.hi; continue; } if (Math.abs(z.lo - cur) < 3) { ch.push(z); cur = z.hi; } else if (z.lo > cur + 3) break; }
      if (ch.length < 2 || Math.abs(L - cur) > tOut) return;
      const vs = ch.map(z => nums[z.ni]); if (s.ocr && !ch.some(z => nums[z.ni].v === s.ocr.v && Math.hypot(nums[z.ni].p[0] - s.ocr.p[0], nums[z.ni].p[1] - s.ocr.p[1]) < 1)) { if (s.ocr.gap && Math.abs(s.ocr.gap[0]) < 3 && Math.abs(s.ocr.gap[1]) < 3) return; }
      /* 사슬 숫자를 다른 구간에 잘못 붙였던 것은 떼어냄 */
      route.runs.forEach(r2 => r2.steps.forEach(s2 => { if (s2 !== s && s2.ocr && vs.some(n => Math.hypot(n.p[0] - s2.ocr.p[0], n.p[1] - s2.ocr.p[1]) < 1)) delete s2.ocr; }));
      ch.forEach(z => used.add(z.ni));
      s.ocr = { v: vs.reduce((a, n) => a + n.v, 0), c: Math.min(...vs.map(n => n.c)), p: vs[0].p, h: vs[0].h, sum: vs.map(n => n.v), ps: vs.map(n => n.p), gap: [ch[0].lo, L - cur], cb: ch.slice(0, -1).map(z => z.hi) }; /* cb: 사슬 이음 자리(pt, 구간 시작에서) — 벤트·계기 가지 자리 */
    }));
    // 밸브 면간 치수(F-F): 밸브 자리에 놓인, 아직 안 쓴 짧은 치수 → 앞뒤 치수는 밸브 '면'까지 잰 것
    route.runs.forEach(r => r.steps.forEach((s, si) => {
      if (s.t !== 'valve' || !s._p) return; const p0 = si === 0 ? r._p0 : r.steps[si - 1]._p; if (!p0) return;
      const L = Math.hypot(s._p[0] - p0[0], s._p[1] - p0[1]); if (L < 2) return;
      const u = [(s._p[0] - p0[0]) / L, (s._p[1] - p0[1]) / L], sa = Math.atan2(u[1], u[0]) * 180 / Math.PI;
      let best = null;
      nums.forEach((n, ni) => { if (used.has(ni) || !(n.v >= 40 && n.v <= 3000)) return;
        let q = Math.abs(((n.ang - sa) % 180 + 180) % 180); q = Math.min(q, 180 - q); if (q > 18) return;
        const v = [n.p[0] - s._p[0], n.p[1] - s._p[1]], t = v[0] * u[0] + v[1] * u[1], d = Math.abs(v[0] * u[1] - v[1] * u[0]);
        if (Math.abs(t) > 85 || d > 70) return; /* 치수선은 배관에서 띄워 그림 — 다른 치수 찾기와 같은 70pt */ /* 짧은 면간 치수는 글자를 치수선 밖으로 빼 쓰는 일이 많음 → 85pt까지, 멀수록 감점 */ const sc = Math.abs(t) + d * .5 + (Math.abs(t) > 40 ? 25 : 0); if (!best || sc < best.sc) best = { sc, ni }; });
      if (best) { used.add(best.ni); const n = nums[best.ni]; s.f2f = { v: n.v, c: n.c, p: n.p }; }
    }));
    /* 서포트 위치 치수: 구간 끝(엘보 등)이나 다른 서포트에서 서포트까지 잰 치수 → 서포트를 그 mm 자리에 (그림 비율 대신) */
    route.runs.forEach((r, ri) => r.steps.forEach((s, si) => {
      const p0 = si === 0 ? r._p0 : r.steps[si - 1]._p, p1 = s._p; if (!p0 || !p1) return; const L = Math.hypot(p1[0] - p0[0], p1[1] - p0[1]); if (L < 8) return;
      const u = [(p1[0] - p0[0]) / L, (p1[1] - p0[1]) / L], sa = Math.atan2(u[1], u[0]) * 180 / Math.PI, adiff = (x, y) => { let q = Math.abs(((x - y) % 180 + 180) % 180); return Math.min(q, 180 - q); };
      const sps = (route._sups || []).map(sp => { const w = [sp.p[0] - p0[0], sp.p[1] - p0[1]], t = w[0] * u[0] + w[1] * u[1]; return Math.abs(w[0] * u[1] - w[1] * u[0]) < 4 && t > 3 && t < L - 3 ? { sp, s: t } : null; }).filter(Boolean); if (!sps.length) return;
      const D = s.ocr && s.ocr.v > 0 ? s.ocr.v : null, pts = [{ s: 0, mm: 0 }, { s: L, mm: D }].concat(sps.map(z => ({ s: z.s, sp: z.sp, mm: null }))), ed = [];
      const at = f => pts.find(q => Math.abs(q.s - f) < 4);
      nums.forEach((n, ni) => { if (used.has(ni) || adiff(n.ang, sa) > 18 || !(n.v > 0)) return; const z = numSpan(n, u, arrows, segs, lines); if (!z) return;
        const f = z.map(F => [(F[0] - p0[0]) * u[0] + (F[1] - p0[1]) * u[1], Math.abs((F[0] - p0[0]) * u[1] - (F[1] - p0[1]) * u[0])]); if (f.some(x => x[1] > 3)) return;
        const A = at(Math.min(f[0][0], f[1][0])), B = at(Math.max(f[0][0], f[1][0])); if (A && B && A !== B && (A.sp || B.sp)) ed.push({ A, B, v: n.v, ni }); });
      for (let k = 0; k < 6; k++) ed.forEach(e => { if (e.A.mm != null && e.B.mm == null) { e.B.mm = e.A.mm + e.v; e.ok = 1; } else if (e.B.mm != null && e.A.mm == null) { e.A.mm = e.B.mm - e.v; e.ok = 1; } else if (e.A.mm != null && e.B.mm != null && Math.abs(e.B.mm - e.A.mm - e.v) < 3) e.ok = 1; });
      pts.forEach(q => { if (q.sp && q.mm != null && q.mm > 0 && (D == null || q.mm < D)) { q.sp.mm = q.mm; q.sp.ps = ed.filter(e => e.ok && (e.A === q || e.B === q)).map(e => nums[e.ni].p); } });
      ed.forEach(e => { if (e.ok) used.add(e.ni); });
    }));
    return done.size + pre.size;
  }

  /* ---------- 글자 단어 읽기 (BOM·표제란 — 똑바로 선 글자) ---------- */
  const isText = ([a, b]) => Math.hypot(b[0] - a[0], b[1] - a[1]) < 8;
  async function setP(w, wl, psm) { await w.setParameters({ tessedit_char_whitelist: wl || '', tessedit_pageseg_mode: String(psm || 11) }); }
  function drawUp(T, rg, K, pad) {
    pad = pad == null ? 4 : pad;
    const cv = document.createElement('canvas'); cv.width = Math.ceil((rg[2] - rg[0]) * K + pad * 2); cv.height = Math.ceil((rg[3] - rg[1]) * K + pad * 2);
    const g = cv.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, cv.width, cv.height); g.strokeStyle = '#000'; g.lineWidth = Math.max(1.6, K * 0.5); g.lineCap = 'round';
    g.beginPath(); T.forEach(([a, b]) => { g.moveTo((a[0] - rg[0]) * K + pad, (a[1] - rg[1]) * K + pad); g.lineTo((b[0] - rg[0]) * K + pad, (b[1] - rg[1]) * K + pad); }); g.stroke();
    return { cv, inv: (u, v) => [(u - pad) / K + rg[0], (v - pad) / K + rg[1]] };
  }
  const inRect = (q, r) => { const [a, b] = q; return Math.min(a[0], b[0]) >= r[0] - 0.2 && Math.max(a[0], b[0]) <= r[2] + 0.2 && Math.min(a[1], b[1]) >= r[1] - 0.2 && Math.max(a[1], b[1]) <= r[3] + 0.2; };
  // 페이지 전체 똑바른 글자 → 단어(페이지 좌표)
  async function readWords(segs, page, opts) {
    opts = opts || {};
    if (TXT) return txtWords(TXT.filter(it => Math.abs(it.ang) < 3));
    const T = segs.filter(q => !q.isFill && isText(q)); if (!T.length) return [];
    const w = await getWorker(); await setP(w, '', 11);
    const K = Math.min(4, Math.sqrt(12e6 / (page.W * page.H)));
    const { cv, inv } = drawUp(T, [0, 0, page.W, page.H], K, 0);
    const r = await w.recognize(cv);
    await setP(w, '0123456789', 11);
    return (r.data.words || []).filter(x => (x.text || '').trim()).map(x => { const a = inv(x.bbox.x0, x.bbox.y0), b = inv(x.bbox.x1, x.bbox.y1); return { t: x.text.trim(), c: Math.round(x.confidence), x0: a[0], y0: a[1], x1: b[0], y1: b[1], cx: (a[0] + b[0]) / 2, cy: (a[1] + b[1]) / 2 }; });
  }
  // 칸 하나만 크게 다시 읽기
  async function readCell(segs, rect, wl, K) {
    if (TXT) { const L = txtIn(rect); return { t: L.map(x => x.t).join(' '), c: L.length ? 99 : 0, n: L.length }; }
    const T = segs.filter(q => !q.isFill && isText(q) && inRect(q, [rect[0] + 0.4, rect[1] + 0.4, rect[2] - 0.4, rect[3] - 0.4]));
    if (!T.length) return { t: '', c: 0, n: 0 };
    const xs = T.flatMap(([a, b]) => [a[0], b[0]]), ys = T.flatMap(([a, b]) => [a[1], b[1]]);
    const { cv } = drawUp(T, [Math.min(...xs) - 1, Math.min(...ys) - 1, Math.max(...xs) + 1, Math.max(...ys) + 1], K || 9, 14);
    const w = await getWorker(); await setP(w, wl || '', 7);
    const r = await w.recognize(cv);
    await setP(w, '0123456789', 11);
    return { t: (r.data.text || '').replace(/\s+/g, ' ').trim(), c: Math.round(r.data.confidence || 0), n: T.length };
  }
  // 한 열(column)을 통째로 크게 그려 한 번에 읽고, 줄(row)마다 나눔
  async function readColumn(segs, x0, x1, ys, wl, K, lw, psm) {
    if (TXT) return ys.slice(1).map((y, i) => { const L = txtIn([x0, ys[i], x1, y]); return { t: L.map(x => x.t).join(' '), c: L.length ? 99 : 0 }; });
    const y0 = ys[0], y1 = ys[ys.length - 1];
    const T = segs.filter(q => !q.isFill && isText(q) && inRect(q, [x0 + 0.4, y0 + 0.4, x1 - 0.4, y1 - 0.4]));
    const out = ys.slice(1).map(() => ({ t: '', c: 0 }));
    if (!T.length) return out;
    K = K || 10;
    const cv = document.createElement('canvas'); const pad = 20; cv.width = Math.ceil((x1 - x0) * K + pad * 2); cv.height = Math.ceil((y1 - y0) * K + pad * 2);
    const g = cv.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, cv.width, cv.height); g.strokeStyle = '#000'; g.lineWidth = lw || Math.max(1.6, K * 0.45); g.lineCap = 'round';
    g.beginPath(); T.forEach(([a, b]) => { g.moveTo((a[0] - x0) * K + pad, (a[1] - y0) * K + pad); g.lineTo((b[0] - x0) * K + pad, (b[1] - y0) * K + pad); }); g.stroke();
    const w = await getWorker(); await setP(w, wl || '', psm || 11);
    const r = await w.recognize(cv);
    await setP(w, '0123456789', 11);
    (r.data.lines || []).forEach(ln => { const cy = ((ln.bbox.y0 + ln.bbox.y1) / 2 - pad) / K + y0; const i = ys.findIndex((y, k) => k > 0 && cy > ys[k - 1] && cy < y) - 1; if (i < 0) return;
      const t = (ln.text || '').replace(/\s+/g, ' ').trim(); if (!t) return; out[i] = { t: out[i].t ? out[i].t + ' ' + t : t, c: Math.round(ln.confidence) }; });
    return out;
  }
  function gridOf(segs) {
    const H = [], V = [];
    segs.forEach(q => { if (q.isFill) return; const [a, b] = q; const L = Math.hypot(b[0] - a[0], b[1] - a[1]); if (L < 6) return;
      if (Math.abs(a[1] - b[1]) < 0.3) H.push({ y: (a[1] + b[1]) / 2, x0: Math.min(a[0], b[0]), x1: Math.max(a[0], b[0]) });
      else if (Math.abs(a[0] - b[0]) < 0.3) V.push({ x: (a[0] + b[0]) / 2, y0: Math.min(a[1], b[1]), y1: Math.max(a[1], b[1]) }); });
    // 칸마다 따로 그린 표(사각형 여러 개) → 같은 줄 위에서 맞닿은 선분을 하나로 잇는다
    const mg = (A, k, s0, s1) => { A.sort((p, q) => p[k] - q[k] || p[s0] - q[s0]); const out = []; A.forEach(l => { const c = out[out.length - 1]; if (c && Math.abs(l[k] - c[k]) < 0.4 && l[s0] <= c[s1] + 1.5) { if (l[s1] > c[s1]) c[s1] = l[s1]; } else out.push(Object.assign({}, l)); }); return out; };
    return { H: mg(H, 'y', 'x0', 'x1'), V: mg(V, 'x', 'y0', 'y1') };
  }
  // 점(x,y)을 둘러싼 칸
  function cellAt(G, x, y) {
    const l = G.V.filter(v => v.x < x && v.y0 <= y + 0.5 && v.y1 >= y - 0.5).reduce((m, v) => Math.max(m, v.x), -1e9);
    const r = G.V.filter(v => v.x > x && v.y0 <= y + 0.5 && v.y1 >= y - 0.5).reduce((m, v) => Math.min(m, v.x), 1e9);
    const t = G.H.filter(h => h.y < y && h.x0 <= x + 0.5 && h.x1 >= x - 0.5).reduce((m, h) => Math.max(m, h.y), -1e9);
    const b = G.H.filter(h => h.y > y && h.x0 <= x + 0.5 && h.x1 >= x - 0.5).reduce((m, h) => Math.min(m, h.y), 1e9);
    return [l, t, r, b];
  }
  const fixTxt = t => t.replace(/[‘’`´]/g, "'").replace(/[“”]/g, '"');

  /* ---------- 도면 BOM 표 ---------- */
  function catOf(code, desc) {
    const c = (code || '').toUpperCase().replace(/[^A-Z0-9/ ]/g, ''), d = (desc || '').toUpperCase();
    const has = re => re.test(c);
    if (/OLET|O-LET/.test(c + ' ' + d) || /^(W|S|T|N|E|L)\.?O\.?L\.?(\b|$)/.test(c)) return 'OLET'; /* 웰돌렛·소콜렛·쓰레돌렛·니폴렛·엘보렛·래트롤렛 (다른 이름보다 먼저: ELBOLET→엘보, NIPOLET→니플로 읽지 않게) */
    if (has(/SUPP?ORT|^SHOE|HANGER|^GUIDE|ANCHOR|TRUNNION|DUMMY/) || /^PIPE SUPP/.test(d)) return 'SUPPORT'; /* 'PIPE SUPPORT'가 배관으로 잡히지 않게 */
    if (has(/SW?AGE|SWG|^SWE/)) return 'SWAGE NIPPLE';
    if (has(/NIP/)) return 'NIPPLE';
    if (has(/BLIND|BLD/)) return 'BLIND FLANGE';
    if (has(/GAS?K|GSKT/)) return 'GASKET';
    if (has(/BOLT|STUD|BLT/)) return 'STUD/BOLT';
    if (has(/CHEC|CHK/) || (has(/V\/?V|VALVE/) && /CHECK/.test(d))) return 'CHECK V/V';
    if (has(/NEED|NDL/) && !has(/NEEDLE ?BEAR/)) return 'NEEDLE V/V';
    if (has(/GAUGE|GAGE/) && has(/V\/?V|VALVE|COCK|VLV/)) return 'GAUGE V/V'; /* 압력계 자체(PRESSURE GAUGE)는 밸브 아님 */
    if (has(/GATE|GAT|^ATE ?V/)) return 'GATE V/V';
    if (has(/GLOB/)) return 'GLOBE V/V';
    if (has(/BALL/)) return 'BALL V/V';
    if (has(/BUTT|BFLY|B\/F/)) return 'BFLY V/V';
    if (has(/PLUG/)) return 'PLUG V/V';
    if (has(/CONT|CTRL|CV/)) return 'CONTROL V/V';
    if (has(/STRA/)) return 'STRAINER';
    if (has(/TEE|^T[EF]{1,2} /)) return 'TEE'; /* 'TEE RED'(축소 티)가 레듀서로 잡히지 않게 티를 먼저 */
    if (has(/RED|CONC|ECC/)) return 'REDUCER';
    if (has(/ELB|EL9|EL4|90|45/)) return 'ELBOW';
    if (has(/CAP/)) return 'CAP';
    if (has(/COUP|CPLG/)) return 'COUPLING';
    if (has(/UNION/)) return 'UNION';
    if (has(/OLET/)) return 'OLET';
    if (has(/FLANG|FLG|FLNG/)) return 'FLANGE';
    if (has(/PIPE|PIP/)) return 'PIPE';
    if (has(/V\/?V|VALVE/)) return 'VALVE';
    return d ? catDesc(d) : '';
  }
  /* 설명(DESCRIPTION) 글로 품목 판단 — 코드 칸이 번호뿐인 도면(유럽식 Isogen 등). 순서 중요: 'T-PIECE WITH REDUCING BRANCH'는 티 */
  function catDesc(d) {
    const u = ' ' + String(d || '').toUpperCase().replace(/[^A-Z0-9/ -]/g, ' ') + ' ', h = re => re.test(u);
    if (h(/OLET|O-LET|NOZZLE|PIPE COLL?AR|SET-?ON/)) return 'OLET';
    if (h(/BLIND|BLINDFLANGE|SPECTACLE|SPADE/)) return 'BLIND FLANGE';
    if (h(/GASKET|DICHTUNG/)) return 'GASKET';
    if (h(/\b(BOLT|STUD|SCREW|NUT|WASHER|SCHRAUBE|MUTTER)/)) return 'STUD/BOLT';
    if (h(/SUPPORT|GUIDE SHOE|HANGER|CLAMP|STUETZE|HALTERUNG/)) return '';
    if (h(/VALVE|VENTIL|KLAPPE|HAHN|SCHIEBER/)) return h(/CHECK|NON-RETURN|RUECKSCHLAG/) ? 'CHECK V/V' : h(/GATE|SCHIEBER/) ? 'GATE V/V' : h(/GLOBE/) ? 'GLOBE V/V' : h(/BALL|KUGEL/) ? 'BALL V/V' : h(/BUTTERFLY|KLAPPE/) ? 'BFLY V/V' : h(/PLUG/) ? 'PLUG V/V' : h(/CONTROL|REGEL/) ? 'CONTROL V/V' : h(/NEEDLE|NADEL/) ? 'NEEDLE V/V' : h(/GAUGE|GAGE|MANOMETER/) ? 'GAUGE V/V' : 'VALVE';
    if (h(/STRAINER|FILTER|SIEB/)) return 'STRAINER';
    if (h(/\bTEE\b|T-PIECE|T-STUECK|WELDED BRANCH|\bBRANCH\b/)) return 'TEE';
    if (h(/ELBOW|\bBEND\b|BOGEN|\bELL\b/)) return 'ELBOW';
    if (h(/REDUC|CONCENTRIC|ECCENTRIC|\bCONC\b|\bECC\b|SWAGE/)) return h(/SWAGE/) ? 'SWAGE NIPPLE' : 'REDUCER';
    if (h(/\bCAP\b|KAPPE|END CAP/)) return 'CAP';
    if (h(/COUPLING|MUFFE/)) return 'COUPLING';
    if (h(/UNION/)) return 'UNION';
    if (h(/FLANGE|FLANSCH/)) return 'FLANGE';
    if (h(/NIPPLE|NIPPEL/)) return 'NIPPLE';
    if (h(/\bPIPE\b|\bTUBE\b|ROHR/)) return 'PIPE';
    return '';
  }
  /* DN(mm) → 인치 */
  const DN2 = { 6: 0.125, 8: 0.25, 10: 0.375, 15: 0.5, 20: 0.75, 25: 1, 32: 1.25, 40: 1.5, 50: 2, 65: 2.5, 80: 3, 90: 3.5, 100: 4, 125: 5, 150: 6, 200: 8, 250: 10, 300: 12, 350: 14, 400: 16, 450: 18, 500: 20, 550: 22, 600: 24, 650: 26, 700: 28, 750: 30, 800: 32, 900: 36, 1000: 40, 1050: 42, 1200: 48 };
  /* 격자선 없이 글자만 줄 맞춰 쓴 BOM (ID · DESCRIPTION · ND/DN/SIZE · QTY): 머리줄 글자 위치로 칸을 나누고 줄마다 읽는다 */
  function readBOMText(words) {
    const W1 = words.map(x => Object.assign({}, x, { u: x.t.toUpperCase().replace(/[^A-Z'./]/g, '') }));
    const isQ = x => /^(Q'?T'?Y|QTY|QUAN|ANZ|MENGE|STK|PCS|NOS)\.?/.test(x.u), isD = x => /^(DESC|COMPONENT|BAUTEIL|BEZEICH|ITEMDESC|MATERIALDESC)/.test(x.u) || x.u === 'DESCRIPTION';
    const isS = x => /^(SIZE|ND|DN|NPS|NB|DIA|BORE|NS)\.?$/.test(x.u) || /^(SIZE|NOM)/.test(x.u);
    for (const q of W1.filter(isQ)) {
      const row = W1.filter(x => Math.abs(x.cy - q.cy) < 4), ds = row.find(isD), sz = row.find(isS); if (!ds || !sz) continue;
      const hd = row.slice().sort((a, b) => a.x0 - b.x0), lineH = Math.max(4, (q.y1 - q.y0) * 1.1);
      const isDN = /^(ND|DN|NB)/.test(sz.u);
      /* 칸 경계: 머리 글자 사이 가운데 (설명 칸은 다음 머리 글자 바로 앞까지) */
      const left = Math.min(...hd.map(x => x.x0)) - 40, right = Math.max(...hd.map(x => x.x1)) + 60;
      const colOf = x => { let k = null; hd.forEach(h => { if (x.cx >= h.x0 - 6) k = h; }); return k; };
      const lines = []; W1.filter(x => x.cy > q.cy + 2 && x.cx > left && x.cx < right && x.cy < q.cy + 900).sort((a, b) => a.cy - b.cy).forEach(x => { const L = lines.find(l => Math.abs(l.cy - x.cy) < lineH * 0.45); if (L) L.w.push(x); else lines.push({ cy: x.cy, w: [x] }); });
      lines.sort((a, b) => a.cy - b.cy);
      const rows = []; let last = null, lastY = q.cy, gap = 0;
      for (const L of lines) {
        if (L.cy - lastY > lineH * 6) break; /* 표 끝 */
        if (L.w.some(isQ) && L.w.some(isD)) { lastY = L.cy; continue; } /* 둘째 표 머리줄 */
        const cell = h => L.w.filter(x => colOf(x) === h).sort((a, b) => a.x0 - b.x0).map(x => x.t).join(' ');
        const dT = cell(ds), sT = cell(sz).replace(/\s+/g, ' '), qT = cell(q);
        const idH = hd.find(h => h.x1 < ds.x0), idT = idH ? cell(idH) : '';
        lastY = L.cy;
        if (!qT && !sT) { if (last && dT && !/^[A-Z ]+$/.test(dT.trim())) last.desc += ' ' + dT; else if (last && dT && last.cat === '' ) last.desc += ' ' + dT; continue; } /* 이어지는 설명 줄 / 묶음 제목(PIPE·FITTINGS) */
        if (!qT || !/\d/.test(qT)) continue;
        const desc = dT, cat = catDesc(desc) || catDesc(L.w.map(x => x.t).join(' ')) || catOf(idT, desc);
        const m = sT.toUpperCase().replace(/MM|\"/g, '').match(/(\d+(?:[.,]\d+)?(?:[- ]\d\/\d)?(?:\/\d+)?)\s*(?:X\s*(\d+(?:[.,]\d+)?(?:[- ]\d\/\d)?(?:\/\d+)?))?/);
        const cv = t => { if (t == null) return null; const v = parseFloat(String(t).replace(',', '.')); if (isDN || (DN2[v] && v >= 15 && !/\//.test(t))) return DN2[v] != null ? DN2[v] : null; return npsOf(t + '"'); };
        let size = m ? cv(m[1]) : null, size2 = m && m[2] ? cv(m[2]) : null;
        let qty = parseFloat(qT.replace(',', '.')); if (/MM/i.test(qT) || (cat === 'PIPE' && qty > 60 && !/M\b/i.test(qT))) qty = Math.round(qty) / 1000;
        last = { code: idT, cat, olk: cat === 'OLET' ? (/SOCK|SOL\b|SW\b/i.test(desc + ' ' + idT) ? 'sol' : /THREAD|TOL\b/i.test(desc) ? 'tol' : /NIP/i.test(desc) ? 'nip' : 'wol') : undefined, sizeTxt: sT, size, size2, qty: qty || null, desc, c: 99, rect: [left, L.cy - lineH / 2, right, L.cy + lineH / 2] };
        rows.push(last);
      }
      const ok = rows.filter(r => r.cat && r.size != null);
      if (ok.length >= 2) return { rows, rect: [left, q.cy, right, lastY], text: 1 };
    }
    return null;
  }
  // 3/4" · 1-1/2" · 1 1/2" · 2" → 숫자 (볼트는 앞쪽 지름)
  function sizeNum(t) {
    t = fixTxt(String(t || '')).toUpperCase().replace(/[^0-9/.\- X]/g, ' ').trim(); if (!t) return null;
    const m0 = t.split('X')[0].trim();
    let m = m0.match(/^(\d+)[- ](\d+)\/(\d+)/); if (m) return +m[1] + m[2] / m[3];
    m = m0.match(/^(\d+)\/(\d+)/); if (m && +m[2]) return m[1] / m[2];
    m = m0.match(/^(\d+(?:\.\d+)?)/); if (m) return +m[1];
    return null;
  }
  const NPS = [0.5, 0.75, 1, 1.25, 1.5, 2, 2.5, 3, 4, 5, 6, 8, 10, 12, 14, 16, 18, 20, 24, 26, 28, 30, 32, 36, 42, 48];
  // OCR이 헷갈리는 모양(3/4→3/8·34·38, 1/2→12) 바로잡기
  function npsOf(t, hint) {
    const raw = fixTxt(String(t || '')).toUpperCase().replace(/[^0-9/.\- X"]/g, '').trim(); if (!raw) return null;
    const head = raw.split('X')[0].replace(/"/g, '').trim();
    const fix = { '1/7': 0.5, '1/9': 0.5, '1/0': 0.5, '3/8': 0.75, '34': 0.75, '38': 0.75, '3/48': 0.75, '3/4': 0.75, '12': hint === 12 ? 12 : 0.5, '1/2': 0.5, '1/22': 0.5, '1/27': 0.5, '14': hint === 14 ? 14 : 0.25 };
    if (fix[head] != null) return fix[head];
    const v = sizeNum(head + '"');
    if (v != null && NPS.includes(v)) return v;
    if (v != null) { const m = head.match(/^(\d)\/(\d)/); if (m) { const c = [0.5, 0.75].find(x => Math.abs(x - m[1] / m[2]) < 0.2); if (c) return c; } }
    return v != null && NPS.includes(Math.round(v)) ? Math.round(v) : null;
  }
  async function readBOM(segs, page, words, prog) {
    const W1 = words.map(x => Object.assign({}, x, { u: x.t.toUpperCase().replace(/[^A-Z']/g, '') }));
    const heads = W1.filter(x => x.u === 'CODE' || x.u === 'ITEM' || x.u === 'COMPONENT');
    for (const hd of heads) {
      const sz = W1.find(x => x !== hd && /^SIZE/.test(x.u) && Math.abs(x.cy - hd.cy) < 4 && x.cx > hd.cx);
      if (!sz) continue;
      const qt = W1.find(x => /^Q'?T'?Y|^QTY|^QUAN/.test(x.u) && Math.abs(x.cy - hd.cy) < 4);
      const ds = W1.find(x => /^DESC/.test(x.u) && Math.abs(x.cy - hd.cy) < 4);
      const G = gridOf(segs);
      const cc = cellAt(G, hd.cx, hd.cy), cs = cellAt(G, sz.cx, sz.cy);
      const cq = qt ? cellAt(G, qt.cx, qt.cy) : cellAt(G, cs[2] + 2, hd.cy), cd = ds ? cellAt(G, ds.cx, ds.cy) : null;
      if (![cc, cs, cq].every(c => c.every(v => Math.abs(v) < 1e8))) continue;
      // 머리줄 아래 가로줄
      const x0 = cc[0], x1 = cq[2];
      let ys = [...new Set(G.H.filter(h => h.y > cc[3] - 0.6 && h.x0 <= cc[0] + 1 && h.x1 >= cs[2] - 1).map(h => Math.round(h.y * 4) / 4))].sort((a, b) => a - b);
      ys = ys.filter((y, i) => i === 0 || y - ys[i - 1] > 1.5);
      const hs = []; for (let i = 1; i < ys.length; i++) hs.push(ys[i] - ys[i - 1]);
      const med = hs.slice().sort((a, b) => a - b)[hs.length >> 1] || 9;
      let ye = ys.length; for (let i = 1; i < ys.length; i++) if (ys[i] - ys[i - 1] > med * 1.8) { ye = i; break; }
      ys = ys.slice(0, ye);
      if (prog) prog('도면 BOM 읽는 중…');
      const colS = await readColumn(segs, cs[0], cs[2], ys, '0123456789/"X-. '), colQ = await readColumn(segs, cq[0], cq[2], ys, '0123456789.');
      const rows = []; let blank = 0;
      for (let i = 1; i < ys.length; i++) {
        const t = ys[i - 1], b = ys[i];
        const inC = (x, c) => x.cx > c[0] && x.cx < c[2] && x.cy > t && x.cy < b;
        const codeW = W1.filter(x => inC(x, cc)).sort((p, q) => p.x0 - q.x0).map(x => fixTxt(x.t)).join(' ');
        const descW = cd ? W1.filter(x => inC(x, [cd[0], 0, cd[2]])).sort((p, q) => p.x0 - q.x0).map(x => fixTxt(x.t)).join(' ') : '';
        const hasInk = c => TXT ? txtIn([c[0], t, c[2], b]).length > 0 : segs.some(q => !q.isFill && isText(q) && inRect(q, [c[0], t, c[2], b]));
        if (!hasInk(cc) && !hasInk(cs)) { if (++blank >= 2) break; continue; }
        blank = 0;
        const code = codeW || (await readCell(segs, [cc[0], t, cc[2], b], '', 8)).t;
        let s1 = colS[i - 1], q1 = colQ[i - 1];
        if (!s1.t && hasInk(cs)) s1 = await readCell(segs, [cs[0], t, cs[2], b], '0123456789/"X-. ', 9);
        if (!q1.t && hasInk(cq)) q1 = await readCell(segs, [cq[0], t, cq[2], b], '0123456789.', 9);
        const cat = catOf(code, descW);
        let size = npsOf(s1.t), size2 = null;
        const st = fixTxt(s1.t).toUpperCase().replace(/(\d)\s+(\d\/\d)/g, '$1-$2').replace(/[" ]/g, ''); // 1 1/2" → 1-1/2
        if (cat === 'STUD/BOLT') { const m = st.match(/^(\d)\/(\d)/) || st.match(/^(\d)/); size = m ? (m[2] ? m[1] / m[2] : +m[1]) : null; }
        else if (cat === 'REDUCER' || /X/.test(st)) { const m = st.match(/^(\d+(?:-\d\/\d|\/\d)?)X?(\d+(?:-\d\/\d|\/\d)?)/); if (m) { size = npsOf(m[1]); size2 = npsOf(m[2]); } }
        const ok2 = cat === 'OLET' ? (u => /SOCK|^S\.?O\.?L|SW\b|3000#? ?SW/.test(u) ? 'sol' : /THR|THD|^T\.?O\.?L|NPT/.test(u) ? 'tol' : /NIP|^N\.?O\.?L/.test(u) ? 'nip' : /ELBO|^E\.?O\.?L/.test(u) ? 'elb' : /LATR|^L\.?O\.?L/.test(u) ? 'lat' : /SWEEP/.test(u) ? 'swp' : 'wol')((code + ' ' + descW).toUpperCase()) : null;
        rows.push({ code, cat, olk: ok2, sizeTxt: s1.t, size, size2, qty: parseFloat(q1.t) || null, desc: descW, c: Math.min(s1.c, q1.c), rect: [x0, t, x1, b] });
      }
      if (rows.length) return { rows, rect: [x0, ys[0], x1, ys[ys.length - 1]] };
    }
    return readBOMText(words);
  }

  /* ---------- 표제란 (라인 번호·장 번호·등급 등) ---------- */
  async function readTitle(segs, words) {
    const G = gridOf(segs), out = {};
    const U = words.map(x => Object.assign({}, x, { u: x.t.toUpperCase() }));
    const valueIn = (lab, re) => {
      const c = cellAt(G, lab.cx, lab.cy); if (!c.every(v => Math.abs(v) < 1e8)) return '';
      let vs = U.filter(x => x !== lab && x.cx > c[0] && x.cx < c[2] && x.cy > c[1] && x.cy < c[3] && !re.test(x.u) && x.x0 > lab.x0 - 1);
      if (!vs.length) { const n = cellAt(G, c[2] + 1.5, lab.cy); if (n.every(v => Math.abs(v) < 1e8)) vs = U.filter(x => x.cx > n[0] && x.cx < n[2] && x.cy > n[1] && x.cy < n[3]); }
      return vs.sort((p, q) => (Math.abs(p.cy - q.cy) < 2 ? p.x0 - q.x0 : p.cy - q.cy)).map(x => fixTxt(x.t)).join(' ').trim();
    };
    const find = re => U.filter(x => re.test(x.u));
    const lab = (key, re, skip) => { for (const l of find(re)) { const v = valueIn(l, skip || re); if (v) { out[key] = v; return; } } };
    // 'LINE' 다음 'NO.'
    for (const l of find(/^LINE$/)) { const no = U.find(x => /^NO/.test(x.u) && Math.abs(x.cy - l.cy) < 2 && x.x0 > l.x1 - 1 && x.x0 - l.x1 < 15); if (!no) continue; const v = valueIn(no, /^(LINE|NO\.?)$/); if (v) { out.line_no = v.replace(/\s+/g, ''); break; } }
    for (const l of find(/^SHT|^SHEET|^STA?C|^SH[A-Z]?\.?N|^S[HT][O0]?\.?(NO)?\.?$/)) { /* 작은 글자 'SHT.NO.'를 'STO.' 등으로 읽어도 */
      let m = null; const c = cellAt(G, l.cx, l.cy);
      if (c.every(x => Math.abs(x) < 1e8)) m = (await readCell(segs, [l.x1 + 0.3, c[1], c[2], c[3]], '0123456789/', 10)).t.match(/(\d+)\s*\/\s*(\d+)/);
      if (!m) { const v = valueIn(l, /^(SHT|SHEET|NO|STAC)/); m = v.match(/(\d+)\s*\/\s*(\d+)/) || v.match(/(\d+)\s+OF\s+(\d+)/i); }
      if (m && +m[1] <= +m[2] && +m[2] < 50) { out.sht = +m[1]; out.of = +m[2]; break; }
    }
    lab('area', /^AREA$/); lab('unit', /^UNIT$/); lab('wps', /^WPS$/);
    if (out.line_no) { /* 크기는 라인 번호 맨 앞(4"-P-1001) 또는 가운데(SW06002-4"-B01A) */ const m = out.line_no.match(/^(\d+(?:\.\d+|[-\s]\d+\/\d+|\/\d+)?)"/) || out.line_no.match(/-(\d+(?:\.\d+|[-\s]\d+\/\d+|\/\d+)?)"(?=-|$)/); if (m) out.nps = sizeNum(m[1] + '"'); }
    /* 미터계 호칭(DN): 라인 번호에 인치 표기가 없으면 도면 글자 '50DN'·'DN50' 중 가장 많은 것 → 인치 (DN50 = 2") */
    if (!out.nps) { const cnt = {}; U.forEach(x => { const m = x.u.replace(/\s+/g, '').match(/^(\d{2,4})DN$|^DN(\d{2,4})$/); const v = m && DN2NPS[m[1] || m[2]]; if (v) cnt[v] = (cnt[v] || 0) + 1; });
      const best = Object.keys(cnt).sort((a, b) => cnt[b] - cnt[a])[0]; if (best) { out.nps = sizeNum(best + '"'); out.dn = true; } }
    return out;
  }
  const DN2NPS = { 6: '1/8', 8: '1/4', 10: '3/8', 15: '1/2', 20: '3/4', 25: '1', 32: '1-1/4', 40: '1-1/2', 50: '2', 65: '2-1/2', 80: '3', 90: '3-1/2', 100: '4', 125: '5', 150: '6', 200: '8', 250: '10', 300: '12', 350: '14', 400: '16', 450: '18', 500: '20', 550: '22', 600: '24', 650: '26', 700: '28', 750: '30', 800: '32', 900: '36', 1000: '40', 1050: '42', 1200: '48' };

  /* ---------- 다른 장으로 이어지는 표시 / 좌표 (아이소 방향 글자) ---------- */
  async function readIsoText(segs, page, opts) {
    opts = opts || {};
    if (TXT) return TXT.map(it => ({ t: it.t, c: 99, p: [it.cx, it.cy], var: -1 }));
    const ML = opts.maxStroke || 12;
    const T = segs.filter(q => !q.isFill && Math.hypot(q[1][0] - q[0][0], q[1][1] - q[0][1]) < ML); if (!T.length) return [];
    const w = await getWorker(); await setP(w, opts.wl || '', 11);
    const rg = [0, 0, page.W, page.H], cx = page.W / 2, cy = page.H / 2;
    const d1 = Math.hypot(page.W, page.H), K = Math.max(2.5, Math.min(4, Math.sqrt(14e6 / (d1 * d1 * 1.6))));
    const RW = page.W * K, RH = page.H * K, D = Math.ceil(Math.hypot(RW, RH));
    const out = [];
    const vs = opts.vars || VARS;
    for (let vi = 0; vi < vs.length; vi++) {
      const [deg, sh] = vs[vi]; if (opts.progress) opts.progress('도면 글자 읽는 중… (' + (vi + 1) + '/' + vs.length + ')');
      const th = deg * Math.PI / 180, c = Math.cos(th), s = Math.sin(th), CW = Math.ceil(D + Math.abs(sh) * D), CH = D;
      const fwd = (x, y) => { const X = (x - cx) * K, Y = (y - cy) * K; const rx = X * c + Y * s, ry = -X * s + Y * c; return [rx + sh * ry + CW / 2, ry + CH / 2]; };
      const inv = (u, v) => { const ry = v - CH / 2, rx = u - CW / 2 - sh * ry; const X = rx * c - ry * s, Y = rx * s + ry * c; return [X / K + cx, Y / K + cy]; };
      const cv = document.createElement('canvas'); cv.width = CW; cv.height = CH;
      const g = cv.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, CW, CH); g.strokeStyle = '#000'; g.lineWidth = Math.max(2, K * 0.55); g.lineCap = 'round';
      g.beginPath(); T.forEach(([a, b]) => { const p = fwd(a[0], a[1]), q = fwd(b[0], b[1]); g.moveTo(p[0], p[1]); g.lineTo(q[0], q[1]); }); g.stroke();
      const r = await w.recognize(cv);
      (r.data.lines || []).forEach(ln => { const t = (ln.text || '').trim(); if (!t || ln.confidence < 40) return; const b = ln.bbox; out.push({ t, c: Math.round(ln.confidence), p: inv((b.x0 + b.x1) / 2, (b.y0 + b.y1) / 2), var: vi }); });
    }
    await setP(w, '0123456789', 11);
    return out;
  }
  // "SEE DWG SHT NO.(2/3)" → {sht:2, of:3, p}
  function seeSheets(lines) {
    const out = [];
    lines.forEach(l => { const u0 = fixTxt(l.t).toUpperCase(), u = u0.replace(/\s+/g, ''); if (!/SE|EE|DWG|DW|SHT|SH|NO|CONT|MATCH|\(/.test(u)) return; const m = u.match(/(\d{1,2})\/(\d{1,2})/) || u0.match(/\(\s*(\d{1,2})\s*[\/ 7I]?\s*(\d{1,2})\s*\)/); if (!m || +m[1] > +m[2] || +m[2] > 30 || +m[1] < 1) return;
      if (!out.some(o => Math.hypot(o.p[0] - l.p[0], o.p[1] - l.p[1]) < 20)) out.push({ sht: +m[1], of: +m[2], p: l.p, t: l.t, c: l.c }); });
    return out;
  }
  // "E 12345.6 / N 2345 / EL 105500" 같은 좌표 표기
  function coordsOf(lines) {
    const out = [];
    lines.forEach(l => { const u = fixTxt(l.t).toUpperCase().replace(/\s+/g, ' ');
      const g = (re) => { const m = u.match(re); if (!m) return null; const raw = m.length > 2 ? (m[1] === '-' ? '-' : '') + m[2] : m[1]; return parseFloat(raw.replace(/[^0-9.\-+]/g, '')); };
      const e = g(/\bE\.?\s*[:=]?\s*([+\-]?\d[\d,]*(?:\.\d+)?)/), n = g(/\bN\.?\s*[:=]?\s*([+\-]?\d[\d,]*(?:\.\d+)?)/), el = g(/\b(?:EL|ELEV|TOS|BOP|COP)\.?\s*[:=]?\s*(?:\(([+\-])\)\s*)?([+\-]?\d[\d,]*(?:\.\d+)?)/);
      if (e == null && n == null && el == null) return;
      out.push({ e, n, el, p: l.p, t: l.t, c: l.c, ref: /\bBOP\b/.test(u) ? 'bop' : /\bTOS\b/.test(u) ? 'tos' : /\bTOP\b/.test(u) ? 'top' : 'cl' }); });
    return out;
  }

  /* 점 둘레만 잘라 여러 방향으로 읽기 (다른 장 표시·좌표) — 페이지 전체보다 훨씬 빠름 */
  const NVARS = [[-30, -0.577], [30, 0.577], [-30, 0.577], [30, -0.577], [0, 0], [90, -0.577], [-90, 0.577]];
  async function readNear(segs, pts, opts) {
    opts = opts || {};
    const R = opts.radius || 130, K = opts.scale || 4, ML = opts.maxStroke || 12, T0 = segs.filter(q => !q.isFill && Math.hypot(q[1][0] - q[0][0], q[1][1] - q[0][1]) < ML);
    const w = await getWorker(); await setP(w, opts.wl || 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789./()-+:=# ', 11);
    const res = [];
    for (let i = 0; i < pts.length; i++) {
      const pp = pts[i].p || pts[i], od = pts[i].out, c0 = od ? [pp[0] + od[0] * R * 0.35, pp[1] + od[1] * R * 0.35] : pp, T = T0.filter(([a, b]) => Math.hypot((a[0] + b[0]) / 2 - c0[0], (a[1] + b[1]) / 2 - c0[1]) < R);
      const got = []; res.push(got); if (!T.length) continue;
      // 끝의 배관 방향과 같은 방향으로 누운 글자만 (아이소: ±30° / 세로)
      const an = pts[i].ang, vlist = an == null ? NVARS.map((v, k) => k) : NVARS.map((v, k) => k).filter(k => Math.abs(Math.abs(NVARS[k][0]) - Math.min(Math.abs(an), 180 - Math.abs(an))) < 20 || (Math.abs(Math.abs(an) - 90) < 20 && Math.abs(NVARS[k][0]) === 90));
      for (const vi of vlist) {
        if (opts.progress) opts.progress('도면 끝 표시 읽는 중… (' + (i + 1) + '/' + pts.length + ')');
        const [deg, sh] = NVARS[vi], th = deg * Math.PI / 180, c = Math.cos(th), s2 = Math.sin(th);
        const D = Math.ceil(2 * R * K * 1.45), CW = Math.ceil(D * (1 + Math.abs(sh))), CH = D;
        const fwd = (x, y) => { const X = (x - c0[0]) * K, Y = (y - c0[1]) * K; const rx = X * c + Y * s2, ry = -X * s2 + Y * c; return [rx + sh * ry + CW / 2, ry + CH / 2]; };
        const inv = (u, v) => { const ry = v - CH / 2, rx = u - CW / 2 - sh * ry; const X = rx * c - ry * s2, Y = rx * s2 + ry * c; return [X / K + c0[0], Y / K + c0[1]]; };
        const cv = document.createElement('canvas'); cv.width = CW; cv.height = CH;
        const g = cv.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, CW, CH); g.strokeStyle = '#000'; g.lineWidth = Math.max(2, K * 0.5); g.lineCap = 'round';
        g.beginPath(); T.forEach(([a, b]) => { const p = fwd(a[0], a[1]), q = fwd(b[0], b[1]); g.moveTo(p[0], p[1]); g.lineTo(q[0], q[1]); }); g.stroke();
        if (opts.debug) opts.debug.push(cv.toDataURL());
        let r; try { r = await w.recognize(cv); } catch (e) { continue; }
        (r.data.lines || []).forEach(ln => { const t = (ln.text || '').replace(/\s+/g, ' ').trim(); if (t.length < 3 || ln.confidence < 45) return; const b = ln.bbox; got.push({ t, c: Math.round(ln.confidence), p: inv((b.x0 + b.x1) / 2, (b.y0 + b.y1) / 2), var: vi }); });
        if (opts.stop && opts.stop(got)) break;
      }
    }
    await setP(w, '0123456789', 11);
    return res;
  }
  window.P3DOCR = { DN2NPS, _wa: T => wordAngles(T, VARS), _span: numSpan, readBOMText, catDesc, setText, readNear, readNumbers, assign, getWorker, readWords, readBOM, readTitle, readCell, readIsoText, seeSheets, coordsOf, catOf, sizeNum, npsOf, gridOf, readColumn };
})();
