/* PLANT 3D — 벡터 PDF 선 자동 추출 (AI 없이)
   ISO 도면 PDF의 선 데이터에서 배관 경로(꺾임·티·플랜지·밸브)를 찾아 경로표 초안을 만든다.
   치수 글자는 선으로 그려져 있어 읽지 않는다 → 거리(d)는 비워 두고 사람이 입력한다.
   브라우저(pdf.js)와 node 양쪽에서 동작하도록 DOM을 쓰지 않는다. */
(function (root) {
  const AX = { // 화면 방향(y 아래가 +) → 모델 축
    '+X': [0.866, 0.5], '-X': [-0.866, -0.5], '+Z': [-0.866, 0.5], '-Z': [0.866, -0.5], '+Y': [0, -1], '-Y': [0, 1]
  };
  const LINES = [['+X', 30], ['+Z', 150], ['+Y', 90]]; // 축 그룹(선 방향 각도, y 아래 기준)
  const deg = (dx, dy) => { let a = Math.atan2(dy, dx) * 180 / Math.PI; if (a < 0) a += 180; if (a >= 180) a -= 180; return a; };
  const angDiff = (a, b) => { const d = Math.abs(a - b) % 180; return Math.min(d, 180 - d); };
  const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);

  /* 1) pdf.js operator list → 선분·채움 도형 */
  async function readPage(pdfjs, page) {
    const vp = page.getViewport({ scale: 1 }), H = vp.height;
    /* 주석층(검토 표시: 빨간 구름·치수·용접 번호 등)은 빼고 도면 본체만 — 주석 화살촉이 배관 위에 닿아 밸브로 읽히던 문제. 화면 표시(drawFile)에는 주석이 그대로 보임 */
    let ol; try { ol = await page.getOperatorList({ annotationMode: (pdfjs.AnnotationMode && pdfjs.AnnotationMode.DISABLE) != null ? pdfjs.AnnotationMode.DISABLE : 0 }); } catch (e) { ol = await page.getOperatorList(); } const O = pdfjs.OPS;
    const segs = [], fills = [], arcs = [], rings = [];
    let pend = null, ctm = [1, 0, 0, 1, 0, 0], fillW = false, lw = 1; // fillW: 흰색 채움(가림막) — 윤곽선을 선으로 보지 않음, lw: 선 굵기
    const stack = [];
    const sc = () => Math.sqrt(Math.abs(ctm[0] * ctm[3] - ctm[1] * ctm[2])) || 1;
    /* 선을 삼각형 두 개(띠)로 채워 그린 PDF(일부 출력기·변환기): 이어진 삼각형 무리를 모아
       - 작고 둥근 무리 = 용접점(채운 원) / - 가늘고 긴 사각형(삼각형 2개) = 굵기가 있는 선 / - 나머지 = 보통 채움 */
    let tb = [], pidC = 0;
    const triOf = sub => { const u = []; sub.pts.forEach(p => { if (!u.some(q => Math.abs(q[0] - p[0]) < 0.02 && Math.abs(q[1] - p[1]) < 0.02)) u.push(p); }); return u.length === 3 && !sub.curves ? u : null; };
    const shareE = (t1, t2) => t1.filter(p => t2.some(q => Math.abs(q[0] - p[0]) < 0.02 && Math.abs(q[1] - p[1]) < 0.02)).length >= 2;
    const flushT = () => {
      if (!tb.length) return; const T3 = tb; tb = [];
      const P = [].concat(...T3.map(t => t.u)), xs = P.map(p => p[0]), ys = P.map(p => p[1]), w = Math.max(...xs) - Math.min(...xs), h = Math.max(...ys) - Math.min(...ys);
      const cx = (Math.max(...xs) + Math.min(...xs)) / 2, cy = (Math.max(...ys) + Math.min(...ys)) / 2, rr = (w + h) / 4;
      if (T3.length >= 6 && Math.max(w, h) < 8 && Math.max(w, h) > 1 && Math.abs(w - h) < 0.2 * Math.max(w, h) && P.every(p => Math.abs(Math.hypot(p[0] - cx, p[1] - cy) - rr) < rr * 0.2)) { doFill({ pts: P, curves: 4, lines: [] }, T3[0].fn, true); return; } // 채운 원(용접점)
      for (let i = 0; i < T3.length; i++) {
        const t1 = T3[i], t2 = T3[i + 1];
        if (t2 && shareE(t1.u, t2.u)) {
          const sh = t1.u.filter(p => t2.u.some(q => Math.abs(q[0] - p[0]) < 0.02 && Math.abs(q[1] - p[1]) < 0.02)), x = t1.u.find(p => !sh.includes(p)), y = sh[0], z = sh[1], s4 = t2.u.find(p => !t2.u.every(() => false) && !sh.some(q => Math.abs(q[0] - p[0]) < 0.02 && Math.abs(q[1] - p[1]) < 0.02));
          if (x && s4) { // 사각형 x-y-s4-z
            const d = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]), m = (a, b) => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
            const A1 = d(x, y) + d(s4, z), A2 = d(y, s4) + d(z, x);
            const [e1, e2, wd] = A1 < A2 ? [m(x, y), m(s4, z), A1 / 2] : [m(y, s4), m(z, x), A2 / 2];
            if (d(e1, e2) >= 2.5 * wd && d(e1, e2) > 0.8) { const q = [e1, e2]; q.w = wd; q.tri = 1; segs.push(q); i++; continue; }
          }
        }
        doFill({ pts: t1.u.concat([t1.u[0]]), curves: 0, lines: [[t1.u[0], t1.u[1]], [t1.u[1], t1.u[2]], [t1.u[2], t1.u[0]]] }, t1.fn);
      }
    };
    function doFill(pend, fn, round) {
        const xs = pend.pts.map(p => p[0]), ys = pend.pts.map(p => p[1]);
        if (!fillW) fills.push({ pts: pend.pts, curves: pend.curves, n: pend.pts.length, x0: Math.min(...xs), x1: Math.max(...xs), y0: Math.min(...ys), y1: Math.max(...ys) });
        if (round) return;
        { const w = Math.max(...xs) - Math.min(...xs), h = Math.max(...ys) - Math.min(...ys), uniq = []; pend.pts.forEach(p => { if (!uniq.some(q => Math.hypot(q[0] - p[0], q[1] - p[1]) < 0.3)) uniq.push(p); });
          const tri = uniq.length === 3 && Math.abs((uniq[1][0] - uniq[0][0]) * (uniq[2][1] - uniq[0][1]) - (uniq[2][0] - uniq[0][0]) * (uniq[1][1] - uniq[0][1])) > 0.8;
          const tiny = (w < 2.6 && h < 2.6) || (tri && Math.max(w, h) < 12);
          const strk = fn === O.fillStroke || fn === O.eoFillStroke || fn === O.closeFillStroke || fn === O.closeEOFillStroke;
          const pid = ++pidC, cl = pend.closed || (pend.pts.length > 3 && Math.hypot(pend.pts[0][0] - pend.pts[pend.pts.length - 1][0], pend.pts[0][1] - pend.pts[pend.pts.length - 1][1]) < 0.05) ? pend.lines.length : 0;
          if (strk && pend.curves >= 2 && w > 3 && w < 16 && h > 3 && h < 16) rings.push({ c: [(Math.max(...xs) + Math.min(...xs)) / 2, (Math.max(...ys) + Math.min(...ys)) / 2], w, h }); /* 흰 채움 원(더미 레그 등) */
          if (!fillW || strk) pend.lines.forEach(l => { const q = [l[0], l[1]]; if (tiny && !(fillW && strk)) q.isFill = true; q.pid = pid; if (cl) q.cl = cl; q.blk = !fillW; segs.push(q); }); }
    }
    const VT = vp.transform; /* 화면 방향 변환 (페이지 회전 /Rotate 90·180·270 포함, y 아래가 +) */
    const T = (x, y) => { const X = ctm[0] * x + ctm[2] * y + ctm[4], Y = ctm[1] * x + ctm[3] * y + ctm[5]; return [VT[0] * X + VT[2] * Y + VT[4], VT[1] * X + VT[3] * Y + VT[5]]; };
    const mul = (m, n) => [m[0] * n[0] + m[2] * n[1], m[1] * n[0] + m[3] * n[1], m[0] * n[2] + m[2] * n[3], m[1] * n[2] + m[3] * n[3], m[0] * n[4] + m[2] * n[5] + m[4], m[1] * n[4] + m[3] * n[5] + m[5]];
    for (let i = 0; i < ol.fnArray.length; i++) {
      const fn = ol.fnArray[i], a = ol.argsArray[i];
      if (tb.length && fn !== O.save && fn !== O.restore && fn !== O.constructPath && fn !== O.fill && fn !== O.eoFill && fn !== O.transform) flushT();
      if (fn === O.save) stack.push([ctm.slice(), fillW, lw]);
      else if (fn === O.restore) { const st = stack.pop(); ctm = st ? st[0] : [1, 0, 0, 1, 0, 0]; fillW = st ? st[1] : false; lw = st ? st[2] : 1; }
      else if (fn === O.setLineWidth) lw = a[0];
      else if (fn === O.setFillRGBColor) { let c = a; if (typeof a[0] === 'string') { const h = a[0].replace('#', ''); c = [0, 2, 4].map(k => parseInt(h.substr(k, 2), 16)); } else if (a.length >= 3 && Math.max(a[0], a[1], a[2]) <= 1) c = [a[0] * 255, a[1] * 255, a[2] * 255]; fillW = c.length >= 3 && c.slice(0, 3).every(v => v >= 245); }
      else if (fn === O.setFillGray) fillW = a[0] >= 0.96;
      else if (fn === O.setFillCMYKColor) fillW = a.slice(0, 4).every(v => v <= 0.04);
      else if (fn === O.transform) ctm = mul(ctm, a);
      else if (fn === O.constructPath) {
        const ops = a[0], args = a[1]; let k = 0, cur = null, start = null, c0 = null; const sub = { pts: [], curves: 0, lines: [], arcs: [] };
        const endC = () => { if (c0 && cur && Math.hypot(cur[0] - c0[0], cur[1] - c0[1]) > 1) sub.arcs.push([c0, cur]); c0 = null; }; /* 이어진 곡선 = 휜 배관(벤드) 후보 */
        for (const op of ops) {
          if (op === O.moveTo) { endC(); cur = T(args[k], args[k + 1]); start = cur; sub.pts.push(cur); k += 2; }
          else if (op === O.lineTo) { endC(); const p = T(args[k], args[k + 1]); if (cur) sub.lines.push([cur, p]); cur = p; sub.pts.push(p); k += 2; }
          else if (op === O.curveTo) { if (!c0) c0 = cur; const p = T(args[k + 4], args[k + 5]); sub.curves++; cur = p; sub.pts.push(p); k += 6; }
          else if (op === O.curveTo2 || op === O.curveTo3) { if (!c0) c0 = cur; const p = T(args[k + 2], args[k + 3]); sub.curves++; cur = p; sub.pts.push(p); k += 4; }
          else if (op === O.closePath) { endC(); sub.arcs = []; sub.closed = true; if (cur && start) sub.lines.push([cur, start]); cur = start; } /* 닫힌 곡선(원·글자)은 벤드 아님 */
          else if (op === O.rectangle) { const x = args[k], y = args[k + 1], w = args[k + 2], h = args[k + 3]; const p = [T(x, y), T(x + w, y), T(x + w, y + h), T(x, y + h)]; for (let j = 0; j < 4; j++) sub.lines.push([p[j], p[(j + 1) % 4]]); sub.pts.push(...p); k += 4; }
        }
        endC(); pend = sub;
      } else if (pend && (fn === O.stroke || fn === O.closeStroke)) { if (tb.length) flushT(); const w = lw * sc(), pid = ++pidC; { const P0 = pend.pts[0], P1 = pend.pts[pend.pts.length - 1]; if (P0 && P1 && pend.pts.length > 3 && Math.hypot(P0[0] - P1[0], P0[1] - P1[1]) < 0.05) pend.closed = true; } pend.lines.forEach(l => { l.w = w; l.pid = pid; if (pend.closed) l.cl = pend.lines.length; segs.push(l); });         if (fn === O.stroke && pend.arcs.length <= 2) pend.arcs.forEach(c => { c.w = w; arcs.push(c); });
        if (pend.closed && pend.curves >= 2) { const xs = pend.pts.map(p => p[0]), ys = pend.pts.map(p => p[1]), ww = Math.max(...xs) - Math.min(...xs), hh = Math.max(...ys) - Math.min(...ys); if (ww > 3 && ww < 16 && hh > 3 && hh < 16) rings.push({ c: [(Math.max(...xs) + Math.min(...xs)) / 2, (Math.max(...ys) + Math.min(...ys)) / 2], w: ww, h: hh }); }
        /* 짧은 직선 여러 개로 그린 원호(벤드): 같은 방향으로 조금씩 꺾이는 짧은 선이 3개 이상, 합쳐 30° 이상 */
        if (fn === O.stroke && !pend.closed && pend.lines.length >= 3) { const Ls = pend.lines, an = q => Math.atan2(q[1][1] - q[0][1], q[1][0] - q[0][0]), td = (x, y) => { let d = y - x; while (d > Math.PI) d -= 2 * Math.PI; while (d < -Math.PI) d += 2 * Math.PI; return d; };
          let i0 = -1, tot = 0, sg = 0; const close = i => { if (i0 >= 0 && i - i0 >= 3 && Math.abs(tot) > 0.5) { const c = [Ls[i0][0], Ls[i - 1][1]]; c.w = w; arcs.push(c); } i0 = -1; tot = 0; sg = 0; };
          for (let i = 0; i < Ls.length; i++) { const L0 = Math.hypot(Ls[i][1][0] - Ls[i][0][0], Ls[i][1][1] - Ls[i][0][1]);
            const cont = i > 0 && Ls[i][0] === Ls[i - 1][1] || (i > 0 && Math.hypot(Ls[i][0][0] - Ls[i - 1][1][0], Ls[i][0][1] - Ls[i - 1][1][1]) < 0.05);
            if (L0 > 6 || L0 < 0.05 || !cont) { close(i); if (L0 <= 6 && L0 >= 0.05) { i0 = i; } continue; }
            if (i0 < 0) { i0 = i; continue; }
            const t = td(an(Ls[i - 1]), an(Ls[i])), sgn = Math.sign(t); if (Math.abs(t) > 0.7 || Math.abs(t) < 0.01 || (sg && sgn !== sg)) { close(i); i0 = i; continue; } sg = sgn; tot += t; }
          close(Ls.length); }
        pend = null; }
      else if (pend && (fn === O.fill || fn === O.eoFill || fn === O.fillStroke || fn === O.eoFillStroke || fn === O.closeFillStroke || fn === O.closeEOFillStroke)) {
        const u = !fillW && (fn === O.fill || fn === O.eoFill) ? triOf(pend) : null;
        if (u) { if (tb.length && !shareE(tb[tb.length - 1].u, u)) flushT(); tb.push({ u, fn }); }
        else { if (tb.length) flushT(); doFill(pend, fn); }
        pend = null;
      } else if (fn === O.endPath) pend = null;
    }
    flushT();
    // 같은 선이 두 번 그려진 것(채움 + 테두리를 따로 그리는 출력기) 하나만 남김
    const seen = new Set(), out = [];
    segs.forEach(q => { const [a1, b1] = q, k1 = a1.map(v => Math.round(v * 20)).join(',') + '|' + b1.map(v => Math.round(v * 20)).join(','), k2 = b1.map(v => Math.round(v * 20)).join(',') + '|' + a1.map(v => Math.round(v * 20)).join(','); if (seen.has(k1) || seen.has(k2)) return; seen.add(k1); out.push(q); });
    return { W: vp.width, H, segs: out, fills, arcs, rings };
  }

  /* 배관 위 가늘고 긴 칠한 삼각형 = 흐름 방향 화살표 (배관 가운데에 그림) — 밸브·플랜지 아님. segsF = 그 페이지 획 */
  let segsF = [];
  const flowArrow = (l, p) => { const onL0 = q => Math.abs(q[0] * l.n[0] + q[1] * l.n[1] - l.off) < 0.6; const fp = segsF.filter(q => dist(q[0], p) < 26 && dist(q[1], p) < 26 && !(onL0(q[0]) && onL0(q[1])) && Math.abs((q[0][0] + q[1][0]) / 2 * l.n[0] + (q[0][1] + q[1][1]) / 2 * l.n[1] - l.off) < 7).flatMap(q => [q[0], q[1]]); if (fp.length < 3) return false;
    const al = fp.map(q => q[0] * l.u[0] + q[1] * l.u[1]), ac = fp.map(q => q[0] * l.n[0] + q[1] * l.n[1]), A = Math.max(...al) - Math.min(...al), C = Math.max(...ac) - Math.min(...ac); return A >= 3 * C && C <= 8 && A >= 5; };
  const isect = (l, m) => { const den = l.u[0] * m.u[1] - l.u[1] * m.u[0]; if (Math.abs(den) < 1e-6) return null; const pl = [l.n[0] * l.off, l.n[1] * l.off], pm = [m.n[0] * m.off, m.n[1] * m.off]; const t = ((pm[0] - pl[0]) * m.u[1] - (pm[1] - pl[1]) * m.u[0]) / den; const X = [pl[0] + l.u[0] * t, pl[1] + l.u[1] * t]; return { X, sl: X[0] * l.u[0] + X[1] * l.u[1], sm: X[0] * m.u[0] + X[1] * m.u[1] }; };
  /* 2) 분석 */
  /* 서포트 기호 찾기 — 배관 선에 붙은 작은 기호:
     ① 배관을 감싸는 작은 고리(원·타원, 짧은 선 여러 개로 그린 것 포함) — 현장 도면의 ⊕, 더미 레그 원
     ② 배관 한쪽에 붙은 닫힌 삼각형(슈·가이드·U볼트)  ③ 배관을 가로지르는 ✕(앵커, 끝 막대 없음)
     ④ 배관에서 한쪽으로 뻗은 짧은 줄기 + 끝 막대(행거·T포스트·트러니언·더미)
     밸브(⋈)·플랜지(‖)·용접점은 여기서 빼고(양쪽 대칭·막대), 배관 끝(꺾임·티) 바로 위도 뺀다 */
  function findSups(pg, pipes, P, vp) {
    const out = [], segs = pg.segs; out.welds = []; const add = (l, s, k, how) => { if (s < l.s0 + 3 || s > l.s1 - 3) return; const p = P(l, s); if (out.some(o => dist(o.p, p) < 7) || (vp || []).some(v => dist(v, p) < 11)) return; /* 밸브 핸들(T)·밸브 몸통 자리는 서포트 아님 */ out.push({ p, k, how, ax: l.ax }); };
    const prj = (l, p) => [p[0] * l.u[0] + p[1] * l.u[1], p[0] * l.n[0] + p[1] * l.n[1] - l.off];
    const nearNode = (l, p) => pipes.some(m => m !== l && ([m.a, m.b].some(e => dist(e, p) < 5)));
    pipes.forEach(l => {
      const lang = LINES.find(x => x[0] === l.ax)[1];
      const loc = segs.map(q => { const a = prj(l, q[0]), b = prj(l, q[1]); return { q, a, b, len: dist(q[0], q[1]), ang: deg(q[1][0] - q[0][0], q[1][1] - q[0][1]) }; })
        .filter(z => Math.min(Math.abs(z.a[1]), Math.abs(z.b[1])) < 26 && Math.max(z.a[0], z.b[0]) > l.s0 - 2 && Math.min(z.a[0], z.b[0]) < l.s1 + 2);
      /* ① 고리: 다리(받침 선)가 붙은 고리 = 더미 서포트. 배관 위에 고리만 있으면(○·⬭·⊗) 용접 표시 — 서포트 아님 */
      const stem = (c, rr) => segs.some(q => { if (q.isFill) return false; const L = dist(q[0], q[1]); if (L < 6) return false; const d0 = dist(q[0], c), d1 = dist(q[1], c), near = Math.min(d0, d1), far = Math.max(d0, d1); if (near < rr - 1.5 || near > rr + 3 || far < rr + 5) return false;
        if (angDiff(deg(q[1][0] - q[0][0], q[1][1] - q[0][1]), lang) <= 20 || L > 30) return false;
        /* 다리 끝에 받침 막대(⊥)가 있어야 서포트 — 치수 보조선(길고 끝에 막대 없음)이 고리에 닿은 것과 구별 */
        const fe = d0 > d1 ? q[0] : q[1], qa = deg(q[1][0] - q[0][0], q[1][1] - q[0][1]);
        return segs.some(z => z !== q && !z.isFill && dist(z[0], z[1]) >= 5 && dist(z[0], z[1]) <= 22 && angDiff(deg(z[1][0] - z[0][0], z[1][1] - z[0][1]), qa) > 50 && (() => { const v = [z[1][0] - z[0][0], z[1][1] - z[0][1]], l2 = v[0] * v[0] + v[1] * v[1], t = Math.max(0, Math.min(1, ((fe[0] - z[0][0]) * v[0] + (fe[1] - z[0][1]) * v[1]) / l2)); return Math.hypot(z[0][0] + v[0] * t - fe[0], z[0][1] + v[1] * t - fe[1]) < 1.5; })()); });
      const ringAt = (s, rr) => { const c = P(l, s); if (stem(c, rr)) add(l, s, 'ring', 'ring'); else if (!out.welds.some(w => dist(w.p, c) < 4)) out.welds.push({ p: c, ax: l.ax, r: rr }); };
      (pg.rings || []).forEach(r => { const [s, o] = prj(l, r.c); if (Math.abs(o) < 1.5 && s > l.s0 && s < l.s1 && Math.max(r.w, r.h) >= 5) ringAt(s, Math.max(r.w, r.h) / 2); });
      const sh = loc.filter(z => z.len < 4 && Math.max(Math.abs(z.a[1]), Math.abs(z.b[1])) < 9).sort((x, y) => Math.min(x.a[0], x.b[0]) - Math.min(y.a[0], y.b[0]));
      const cl = []; sh.forEach(z => { const s0 = Math.min(z.a[0], z.b[0]), s1 = Math.max(z.a[0], z.b[0]), c = cl[cl.length - 1]; if (c && s0 < c.e + 2.5) { c.e = Math.max(c.e, s1); c.z.push(z); } else cl.push({ b: s0, e: s1, z: [z] }); });
      cl.forEach(c => { if (c.z.length < 6) return; const os = [].concat(...c.z.map(z => [z.a[1], z.b[1]])), ext = c.e - c.b, oMin = Math.min(...os), oMax = Math.max(...os), tot = c.z.reduce((a, z) => a + z.len, 0);
        const angs = new Set(c.z.map(z => Math.round(z.ang / 30) % 6));
        if (ext >= 4 && ext <= 16 && oMin < -2 && oMax > 2 && Math.abs(oMin + oMax) < 2.5 && angs.size >= 3 && tot > 1.15 * (ext + oMax - oMin)) ringAt((c.b + c.e) / 2, (oMax - oMin) / 2); });
      /* ② 한쪽 닫힌 삼각형 */
      const by = new Map(); loc.forEach(z => { if (z.q.cl >= 3 && z.q.cl <= 4 && z.q.pid) (by.get(z.q.pid) || by.set(z.q.pid, []).get(z.q.pid)).push(z); });
      by.forEach(zs => { const os = [].concat(...zs.map(z => [z.a[1], z.b[1]])), ss = [].concat(...zs.map(z => [z.a[0], z.b[0]])), mx = Math.max(...os.map(Math.abs));
        if (Math.min(...os.map(Math.abs)) > 3.5 || mx < 6 || mx > 20) return; if (Math.max(...zs.map(z => z.len)) < 0 || zs.filter(z => z.len >= 7).length < 3) return; /* 가는 화살촉(지시선 끝)은 아님: 세 변 모두 7 이상 */ if (!(os.every(o => o > -1.5) || os.every(o => o < 1.5))) return;
        const ext = Math.max(...ss) - Math.min(...ss); if (ext < 4 || ext > 20) return;
        const s = (Math.max(...ss) + Math.min(...ss)) / 2, sg = Math.sign(os.reduce((a, o) => a + o, 0));
        const blk = zs.some(z => z.q.blk) && (pg.fills || []).some(f => { const c = prj(l, [(f.x0 + f.x1) / 2, (f.y0 + f.y1) / 2]); return Math.abs(c[0] - s) < 4 && c[1] * sg > 2; });
        const V = []; zs.forEach(z => [z.q[0], z.q[1]].forEach(p => { if (!V.some(v => dist(v, p) < 0.5)) V.push(p); })); const apex = V.slice().sort((a, b) => Math.abs(prj(l, a)[1]) - Math.abs(prj(l, b)[1]))[0], rest = V.filter(v => v !== apex);
        const bm = rest.length >= 2 ? [(rest[0][0] + rest[1][0]) / 2, (rest[0][1] + rest[1][1]) / 2] : apex, aL = dist(bm, apex) || 1, ad = [(bm[0] - apex[0]) / aL, (bm[1] - apex[1]) / aL], aAng = deg(ad[0], ad[1]);
        const side2 = loc.filter(z => z.len > 6 && z.len < 14 && angDiff(z.ang, aAng) < 8 && (() => { const m = [(z.q[0][0] + z.q[1][0]) / 2 - apex[0], (z.q[0][1] + z.q[1][1]) / 2 - apex[1]], pd = Math.abs(m[0] * ad[1] - m[1] * ad[0]); return pd > 6 && pd < 12; })()).length >= 2; /* 가이드: 삼각형 축과 나란한 옆 막대 둘 */
        const top = loc.some(z => z.len > 7 && z.len < 14 && Math.abs((z.a[0] + z.b[0]) / 2 - s) < 2 && (z.a[1] + z.b[1]) / 2 * sg < -3 && (z.a[1] + z.b[1]) / 2 * sg > -9);
        add(l, s, side2 ? 'guide' : (blk || top) ? 'ubolt' : 'shoe', 'tri'); });
      /* ③ ✕ (앵커): 배관 위 한 점에서 엇갈리는 비스듬한 두 선, 둘 다 배관을 꿰뚫고(양 끝이 배관에서 떨어짐), 끝 막대 없음 */
      const xs = loc.filter(z => z.len > 9 && z.len < 26 && z.a[1] * z.b[1] < 0 && Math.min(Math.abs(z.a[1]), Math.abs(z.b[1])) > 1.2 && angDiff(z.ang, lang) > 10 && LINES.every(x => angDiff(z.ang, x[1]) > 6));
      xs.forEach((z, i) => xs.slice(i + 1).forEach(w => { const sz = z.a[0] + (z.b[0] - z.a[0]) * z.a[1] / (z.a[1] - z.b[1]), sw = w.a[0] + (w.b[0] - w.a[0]) * w.a[1] / (w.a[1] - w.b[1]);
        if (Math.abs(sz - sw) > 1.5 || angDiff(z.ang, w.ang) < 30) return; const s = (sz + sw) / 2;
        const bars = loc.some(b => b !== z && b !== w && b.len > 3 && b.a[1] * b.b[1] < 0 && Math.abs((b.a[0] + b.b[0]) / 2 - s) > 2 && Math.abs((b.a[0] + b.b[0]) / 2 - s) < 12 && angDiff(b.ang, lang) > 20);
        if (!bars) add(l, s, 'anchor', 'x'); }));
      /* ④ 줄기 + 끝 막대 */
      loc.filter(z => z.len >= 9 && z.len <= 26 && !pipes.includes(z.q) && angDiff(z.ang, lang) > 25).forEach(z => {
        const [nr, fr] = Math.abs(z.a[1]) < Math.abs(z.b[1]) ? [z.a, z.b] : [z.b, z.a]; if (Math.abs(nr[1]) > 6 || Math.abs(fr[1]) < 8) return;
        const fp = Math.abs(z.a[1]) < Math.abs(z.b[1]) ? z.q[1] : z.q[0];
        const bar = loc.find(b => b !== z && b.len >= 7 && b.len <= 20 && angDiff(b.ang, z.ang) > 60 && dist([(b.q[0][0] + b.q[1][0]) / 2, (b.q[0][1] + b.q[1][1]) / 2], fp) < 2.5);
        if (!bar) return; const s = nr[0]; if (nearNode(l, P(l, s))) return;
        const up = fp[1] < P(l, s)[1] - 4, twin = loc.some(w => w !== z && Math.abs(w.len - z.len) < 2 && angDiff(w.ang, z.ang) < 3 && Math.abs(((w.a[0] + w.b[0]) / 2) - ((z.a[0] + z.b[0]) / 2)) > 3 && Math.abs(((w.a[0] + w.b[0]) / 2) - ((z.a[0] + z.b[0]) / 2)) < 7);
        const ring = out.find(o => o.how === 'ring' && dist(o.p, P(l, s)) < 6);
        if (ring) { ring.k = 'dummy'; return; }
        add(l, s, up ? 'hanger' : twin ? 'trunnion' : 'tpost', 'stem'); });
      /* ⑤ 배관 양옆의 나란한 짧은 막대 한 쌍(=) + 지시선 화살촉이 막대에 닿음 (Isogen 서포트 표시: S6·S7 표지로 지시) */
      const pb = loc.filter(z => z.len >= 5 && z.len <= 16 && angDiff(z.ang, lang) < 8 && Math.abs(z.a[1] - z.b[1]) < 1.2 && Math.abs(z.a[1]) > 2.5 && Math.abs(z.a[1]) < 10);
      pb.forEach((z, i) => pb.slice(i + 1).forEach(w => { const cz = (z.a[0] + z.b[0]) / 2, cw = (w.a[0] + w.b[0]) / 2; if (Math.sign(z.a[1]) === Math.sign(w.a[1]) || Math.abs(cz - cw) > 0.7 * Math.min(z.len, w.len) || /* 아이소 방향으로 비켜 그려 막대 둘이 배관 방향으로 어긋나기도 함 */ Math.abs(Math.abs(z.a[1]) - Math.abs(w.a[1])) > 2) return;
        const hit = (pg._arrows || []).some(t => [z, w].some(b => { const v = [b.q[1][0] - b.q[0][0], b.q[1][1] - b.q[0][1]], L2 = v[0] * v[0] + v[1] * v[1], tt = Math.max(0, Math.min(1, ((t.tip[0] - b.q[0][0]) * v[0] + (t.tip[1] - b.q[0][1]) * v[1]) / L2)); return Math.hypot(b.q[0][0] + v[0] * tt - t.tip[0], b.q[0][1] + v[1] * tt - t.tip[1]) < 2; }));
        if (hit) add(l, (cz + cw) / 2, 'shoe', 'bars'); }));
    });
    out.forEach(o => { if (o.how === 'ring' && o.k === 'ring') o.k = 'shoe'; }); /* 현장 도면의 ⊕ 등: 종류 모름 → 기본 받침(슈) */
    return out;
  }
  function analyze(pg) {
    const { segs, fills } = pg; segsF = segs;
    // 용접점(작은 채움 원)·화살촉(채움 삼각형)
    const dots = [], arrows = [], small = [];
    // 원형도: 모든 점이 중심에서 같은 거리 (글자 'o'·'0' 등 제외) — 다른 출력기(브라우저 인쇄 등)는 용접점을 조금 크게 그린다
    const circ = f => { const c = [(f.x0 + f.x1) / 2, (f.y0 + f.y1) / 2], r = (f.x1 - f.x0 + f.y1 - f.y0) / 4; return f.pts.every(p => Math.abs(dist(p, c) - r) < r * .12); };
    fills.forEach(f => {
      const w = f.x1 - f.x0, h = f.y1 - f.y0;
      if (w > 0.6 && h > 0.6 && Math.abs(w - h) < 1.2 && f.curves >= 2 && (w < 5 || (w < 7.5 && f.curves >= 4 && circ(f)))) dots.push([(f.x0 + f.x1) / 2, (f.y0 + f.y1) / 2]);
      else if (Math.max(w, h) <= 2.4 && f.n >= 5) { const c = [(f.x0 + f.x1) / 2, (f.y0 + f.y1) / 2]; const g = small.find(q => dist(q.c, c) < 2.0); if (g) { g.n++; g.c = [(g.c[0] * (g.n - 1) + c[0]) / g.n, (g.c[1] * (g.n - 1) + c[1]) / g.n]; } else small.push({ c, n: 1 }); }
      else if (f.n >= 3 && f.n <= 5 && Math.max(w, h) < 12 && Math.max(w, h) > 2) {
        const P = f.pts.slice(0, 3); let best = 0, tip = P[0];
        P.forEach(p => { const s = P.reduce((a, q) => a + dist(p, q), 0); if (s > best) { best = s; tip = p; } });
        const c = [(P[0][0] + P[1][0] + P[2][0]) / 3, (P[0][1] + P[1][1] + P[2][1]) / 3];
        arrows.push({ tip, dir: [tip[0] - c[0], tip[1] - c[1]] });
      }
    });
    small.forEach(g => { if (g.n >= 2) dots.push(g.c); });
    /* 굵은 선 = 배관 (Isogen 등 배관을 굵게 그리는 도면): 수평 두 축(30°·150°)에 놓인 선 중 가장 굵은 무리가
       대부분의 선보다 확실히 굵고 충분히 길면, 그 굵기 이상의 선을 배관 후보 씨앗으로 쓴다. 모든 선 굵기가 같은 도면은 해당 없음 */
    let TH = 0; analyze.TH = 0; {
      const all = {}, hz = {};
      segs.forEach(q => { if (q.w == null) return; const Ln = dist(q[0], q[1]); if (Ln < 2) return; const k = Math.round(q.w * 20) / 20; all[k] = (all[k] || 0) + Ln;
        const ang = deg(q[1][0] - q[0][0], q[1][1] - q[0][1]); if (Ln >= 6 && (angDiff(ang, 30) < 2.2 || angDiff(ang, 150) < 2.2 || (angDiff(ang, 90) < 2.2 && Ln < 0.4 * (pg.H || 1e9)))) hz[k] = (hz[k] || 0) + Ln; }); /* 세로 배관만 있는 도면도: 테두리 같은 아주 긴 세로선은 뺌 */
      const dom = +(Object.entries(all).sort((a, b) => b[1] - a[1])[0] || [0])[0];
      /* 가장 흔한 굵기를 '비스듬한 선(30°·150°)'에서도 따로 봄 — 표·표제란 굵은 가로세로선이 많은 도면(Isogen A1)에서 전체 최빈값이 표 선 굵기가 되어 배관을 못 찾던 문제 */
      const dg = {}; segs.forEach(q => { if (q.w == null) return; const Ln = dist(q[0], q[1]); if (Ln < 2) return; const ang = deg(q[1][0] - q[0][0], q[1][1] - q[0][1]); if (angDiff(ang, 30) < 2.2 || angDiff(ang, 150) < 2.2) { const k = Math.round(q.w * 20) / 20; dg[k] = (dg[k] || 0) + Ln; } });
      const domD = +(Object.entries(dg).sort((a, b) => b[1] - a[1])[0] || [dom])[0];
      let big = Object.keys(hz).map(Number).filter(k => hz[k] >= 80 && k >= 0.9 && k >= 2 * dom).sort((a, b) => b - a);
      if (!big.length) big = Object.keys(dg).map(Number).filter(k => dg[k] >= 80 && k >= 0.9 && k >= 2 * domD).sort((a, b) => b - a);
      if (big.length) { const below = Object.keys(all).map(Number).filter(k => k < big[0] && k >= big[0] * 0.8); TH = analyze.TH = below.length ? Math.max(...below) + 0.01 : big[0] * 0.8; }
    }
    const thk = q => TH > 0 && q.w != null && q.w >= TH;
    // 축 방향 선분 → 선(line) 그룹으로 병합
    const L = [];
    segs.forEach(q0 => { const [a, b] = q0;
      const len = dist(a, b); if (len < 0.8) return;
      const ang = deg(b[0] - a[0], b[1] - a[1]);
      const g = LINES.find(([, t]) => angDiff(ang, t) < 2.2);
      if (!g) return;
      const t = g[1] * Math.PI / 180, u = [Math.cos(t), Math.sin(t)], n = [-u[1], u[0]];
      const off = a[0] * n[0] + a[1] * n[1], s0 = a[0] * u[0] + a[1] * u[1], s1 = b[0] * u[0] + b[1] * u[1];
      L.push({ ax: g[0], u, n, off, s0: Math.min(s0, s1), s1: Math.max(s0, s1), tk: thk(q0) });
    });
    const merged = [];
    const byAx = {};
    L.forEach(l => (byAx[l.ax] = byAx[l.ax] || []).push(l));
    Object.values(byAx).forEach(arr => {
      arr.sort((p, q) => p.off - q.off || p.s0 - q.s0);
      const groups = [];
      arr.forEach(l => { const g = groups.find(g => Math.abs(g.off - l.off) < 0.35); if (g) g.items.push(l); else groups.push({ off: l.off, items: [l] }); });
      groups.forEach(g => {
        g.items.sort((p, q) => p.s0 - q.s0);
        let cur = null;
        g.items.forEach(l => {
          if (cur && l.s0 <= cur.s1 + 1.8) { const nw = Math.max(0, l.s1 - Math.max(l.s0, cur.s1)); cur.cov += nw; if (l.tk) cur.tcov += nw; cur.s1 = Math.max(cur.s1, l.s1); }
          else { cur && merged.push(cur); cur = { ax: l.ax, u: l.u, n: l.n, off: g.off, s0: l.s0, s1: l.s1, cov: l.s1 - l.s0, tcov: l.tk ? l.s1 - l.s0 : 0 }; }
        });
        cur && merged.push(cur);
      });
    });
    const P = (l, s) => [l.u[0] * s + l.n[0] * l.off, l.u[1] * s + l.n[1] * l.off];
    merged.forEach(l => { l.a = P(l, l.s0); l.b = P(l, l.s1); l.len = l.s1 - l.s0; });
    const onLine = (l, p, tol) => { const s = p[0] * l.u[0] + p[1] * l.u[1], o = p[0] * l.n[0] + p[1] * l.n[1]; return Math.abs(o - l.off) < tol && s > l.s0 - tol && s < l.s1 + tol ? s : null; };
    // 치수선: 화살촉이 붙은 선, 치수 보조선: 치수선 끝에 수직으로 닿는 선
    merged.forEach(l => {
      /* 치수 화살촉은 치수선 '끝'에서 바깥(보조선)을 가리킴. 배관 가운데의 흐름 방향 화살표는 치수 아님 → 그 배관을 치수선으로 오인하지 않게 */
      const hits = arrows.filter(a => { const s = onLine(l, a.tip, 1.2); if (s == null) return false; const dl = Math.hypot(a.dir[0], a.dir[1]), du = a.dir[0] * l.u[0] + a.dir[1] * l.u[1]; if (Math.abs(du) <= 0.8 * dl) return false;
        return (s - l.s0 < 6 && du < 0) || (l.s1 - s < 6 && du > 0); });
      if (hits.length && !(TH && l.tcov > 0.5 * l.len)) l.dim = true;
    });
    const dimL = merged.filter(l => l.dim);
    merged.forEach(l => {
      if (l.dim || (TH && l.tcov > 0.5 * l.len)) return;
      if (dimL.some(d => { if (d.ax === l.ax) return false; if ([l.a, l.b].some(p => onLine(d, p, 1.5) != null)) return true;
        const xi = isect(l, d); return xi && xi.sm > d.s0 - 2 && xi.sm < d.s1 + 2 && (Math.abs(xi.sl - l.s0) < 8 || Math.abs(xi.sl - l.s1) < 8); })) l.ext = true; // 보조선 끝이 치수선을 살짝 넘어가도 보조선
    });
    // 배관 후보: 길이 6pt 이상, 치수/보조선 아님
    const onSeg = (l, d, tol) => { const s = d[0] * l.u[0] + d[1] * l.u[1], o = d[0] * l.n[0] + d[1] * l.n[1]; return Math.abs(o - l.off) < tol && s > l.s0 - 1 && s < l.s1 + 1; };
    const longL = merged.filter(m => m.len >= 15 && m.cov / m.len > 0.82);
    // 자기 용접점: 다른 선과 엇갈리는 자리가 아닌 곳의 용접점 (플랜지 면 획이 보조선과 이어져 배관을 가로지를 때 구별)
    const dotMid = l => dots.some(d => onSeg(l, d, 1.2) && !longL.some(m => m !== l && m.ax !== l.ax && !(m.dim || m.ext) && onSeg(m, d, 2)));
    // 화살촉 달린 치수선, 치수선에 닿는 보조선은 배관 후보에서 뺀다 (선 가운데에 용접점이 있으면 배관으로 봄)
    let cand = merged.filter(l => l.len >= 6 && l.cov / l.len > 0.82 && !((l.dim || l.ext) && !dotMid(l))); // 점선(기존 배관)은 빈틈이 많아 제외
    // 같은 축 같은 오프셋의 선 사이 틈(밸브·기호로 끊긴 곳) 잇기
    const bridged = [];
    // 틈 사이를 다른 긴 선이 가로지르면(꺾임·티 자리) 잇지 않는다 — 같은 줄 위의 치수 보조선/라벨선이 배관에 붙는 것 방지
    const crossGap = (l, g0, g1) => g1 - g0 > 2.5 && cand.some(m => {
      if (m.ax === l.ax || m.len < 10) return false;
      const xi = isect(l, m);
      if (!xi || xi.sl < g0 - 3 || xi.sl > g1 + 3 || xi.sm < m.s0 - 3 || xi.sm > m.s1 + 3) return false;
      const endsHere = Math.min(Math.abs(xi.sm - m.s0), Math.abs(xi.sm - m.s1)) < 3; // 틈 자리에서 끝나는 선 = 꺾임·티 배관
      return endsHere;
    });
    /* 틈의 한쪽 끝이 다른 배관 선 바로 위 = 그 토막은 그 배관에서 시작(티 가지)하거나 끝남 → 건너편 토막(캡·플랜지 기호를 지나)과 잇지 않음 */
    const crossEnd = (l, g0, g1) => g1 - g0 > 4 && cand.some(m => { if (m.ax === l.ax || m.len < 10) return false; const xi = isect(l, m); if (!xi || xi.sm < m.s0 + 2 || xi.sm > m.s1 - 2) return false; return Math.abs(xi.sl - g0) < 1.5 || Math.abs(xi.sl - g1) < 1.5; });
    const gk = {};
    cand.forEach(l => { const k = l.ax + '|' + Math.round(l.off / 0.5); (gk[k] = gk[k] || []).push(l); });
    // 틈 안에 기호(밸브 등) 획이 있는가: 배관을 가로지르는 짧은 선 2개 이상
    const symS = segs.filter(q => !q.isFill).map(([a, b]) => ({ m: [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2], len: dist(a, b), ang: deg(b[0] - a[0], b[1] - a[1]) })).filter(q => q.len > 1.5 && q.len < 16);
    const symGap = (l, g0, g1) => { const Q = symS.filter(q => { const s = q.m[0] * l.u[0] + q.m[1] * l.u[1], o = q.m[0] * l.n[0] + q.m[1] * l.n[1]; return s > g0 - 1 && s < g1 + 1 && Math.abs(o - l.off) < 7 && angDiff(q.ang, LINES.find(x => x[0] === l.ax)[1]) > 20; });
      if (!Q.map(q => q.m[0] * l.u[0] + q.m[1] * l.u[1]).sort((x, y) => x - y).some((v, i, A) => i > 0 && v - A[0] > 1.5)) return false; // 위치가 다른 획 2개 이상
      // 밸브 기호에는 비스듬한(아이소 축이 아닌) 획이 있다. 축 방향 획뿐인 긴 틈 = 끝 플랜지 표시 + 지나가는 기존 배관(점선) 토막 → 잇지 않음
      return g1 - g0 < 8 || Q.some(q => LINES.every(x => angDiff(q.ang, x[1]) > 8)); };
    // 틈을 다른 선이 지나가면(앞뒤로 엇갈려 그린 곳) 같은 배관으로 이음
    const passGap = (l, g0, g1) => g1 - g0 < 10 && segs.some(([a, b]) => { if (dist(a, b) < 6) return false; const ang = deg(b[0] - a[0], b[1] - a[1]); if (angDiff(ang, LINES.find(x => x[0] === l.ax)[1]) < 20) return false;
      const oa = a[0] * l.n[0] + a[1] * l.n[1] - l.off, ob = b[0] * l.n[0] + b[1] * l.n[1] - l.off; if (oa * ob >= 0 || Math.min(Math.abs(oa), Math.abs(ob)) < 2) return false;
      const t = oa / (oa - ob), X = [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t], sx = X[0] * l.u[0] + X[1] * l.u[1]; return sx > g0 && sx < g1; });
    const fillM = segs.filter(q => q.isFill).map(([a, b]) => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]);
    const dotIn = (l, g0, g1) => g1 - g0 < 8 && dots.concat(fillM).some(d => { const s = d[0] * l.u[0] + d[1] * l.u[1], o = d[0] * l.n[0] + d[1] * l.n[1]; return Math.abs(o - l.off) < 1.5 && s > g0 - 1 && s < g1 + 1; });
    Object.values(gk).forEach(arr => {
      arr.sort((p, q) => p.s0 - q.s0);
      // 1) 틈 종류 판정: 용접(≤2.5)·기호(밸브)는 잇고, 빈 틈은 점선 → 잇지 않음
      const link = [];
      for (let i = 0; i + 1 < arr.length; i++) {
        const g0 = arr[i].s1, g1 = arr[i + 1].s0, g = g1 - g0;
        /* 짧은 토막(14pt 미만)이 다른 방향 긴 선을 가운데로 가로지름 = 그 선 위의 플랜지 면 획 → 이 배관과 우연히 한 줄에 놓였을 뿐, 잇지 않음 */
        const barX = q => q.len < 14 && longL.some(m => { if (m.ax === q.ax || m.dim || m.ext) return false; const c = [(q.a[0] + q.b[0]) / 2, (q.a[1] + q.b[1]) / 2]; return onSeg(m, c, 1.5); });
        if (g > 2.5 && (barX(arr[i]) || barX(arr[i + 1]))) { link.push('no'); continue; }
        /* 틈 안에 배관 선 위로 칠한 도형(웰드넥 허브 ◀▶·오리피스 플랜지 쌍 등)이 있으면 기호 → 잇기 */
        /* 칠한 허브가 틈 양쪽에 다 있어야(◀▶ 맞댄 플랜지 쌍) — 치수선 화살촉(한쪽만)과 구별 */
        const fillIn = (l, g0, g1) => { const ss = fillM.filter(d => Math.abs(d[0] * l.n[0] + d[1] * l.n[1] - l.off) < 2.5).map(d => d[0] * l.u[0] + d[1] * l.u[1]), h = (g1 - g0) * 0.45; return ss.filter(v => v > g0 - 1 && v < g0 + h).length >= 2 && ss.filter(v => v > g1 - h && v < g1 + 1).length >= 2; };
        link.push(g >= 22 ? 'no' : g <= 2.5 ? 'weld' : g > 6 && g < 16 && arr[i].len >= 10 && arr[i + 1].len >= 10 && fillIn(arr[i], g0, g1) ? 'symF' : crossEnd(arr[i], g0, g1) ? 'no' : symGap(arr[i], g0, g1) ? 'sym' : dotIn(arr[i], g0, g1) ? 'weld' : crossGap(arr[i], g0, g1) ? 'no' : passGap(arr[i], g0, g1) ? 'pass' : 'empty');
      }
      // 2) 빈 틈으로 3조각 이상 이어지는 줄 = 점선/일점쇄선(기존 배관·중심선) → 배관 후보에서 뺌
      let i0 = 0;
      for (let i = 0; i <= link.length; i++) if (i === link.length || link[i] !== 'empty') { if (i - i0 + 1 >= 3) { const ch = arr.slice(i0, i + 1), mx = Math.max(...ch.map(l => l.len)), md = ch.map(l => l.len).sort((x, y) => x - y)[ch.length >> 1]; if (md < 30 && mx < 60) ch.forEach(l => { l.dashed = true; }); } i0 = i + 1; }
      let cur = null;
      arr.forEach((l, i) => {
        if (l.dashed) { cur && bridged.push(cur); cur = null; return; }
        const lk = i > 0 ? link[i - 1] : 'no';
        if (cur && (lk === 'weld' || lk === 'sym' || lk === 'symF' || lk === 'pass')) { if (lk === 'sym' || lk === 'symF') { const gg = [cur.s1, l.s0]; if (lk === 'symF') gg.fl = 1; cur.gaps.push(gg); } cur.s1 = Math.max(cur.s1, l.s1); cur.tcov = (cur.tcov || 0) + (l.tcov || 0); }
        else { cur && bridged.push(cur); cur = Object.assign({}, l, { gaps: [] }); }
      });
      cur && bridged.push(cur);
    });
    bridged.forEach(l => { l.a = P(l, l.s0); l.b = P(l, l.s1); l.len = l.s1 - l.s0; });
    /* 휜 배관(벤드)을 원호로 그린 도면: 두 직선 배관 끝을 원호가 이으면, 두 선을 꼭짓점(연장선 교차점)까지 늘려 꺾임으로 만든다 */
    (pg.arcs || []).forEach(c => {
      if (TH && !(c.w >= TH)) return; const ch = dist(c[0], c[1]); if (ch < 2 || ch > 80) return;
      /* 원호 끝이 배관 끝에 붙거나, 배관 연장선 위 조금 앞(원호 시작 전 짧은 직선 토막)에 있음 */
      const endAt = p => { let best = null; bridged.forEach(l => { if (TH && !((l.tcov || 0) > 0.3 * l.len)) return; if (l.len < 15) return; /* 짧은 획(플랜지 면 등)은 벤드로 잇는 배관이 아님 */ const sp = p[0] * l.u[0] + p[1] * l.u[1], o = Math.abs(p[0] * l.n[0] + p[1] * l.n[1] - l.off);
        [['s0', l.a, l.s0 - sp], ['s1', l.b, sp - l.s1]].forEach(([k, e, ahead]) => { const d = dist(e, p); if ((d < 1.6 || (o < 1.5 && ahead > -5 && ahead < 14)) && (!best || d < best.d)) best = { l, k, d }; /* 원호 첫 토막이 배관 선과 한 방향이라 배관에 먼저 붙어 버린 경우(배관 끝이 원호 안쪽으로 조금 들어감)도 */ }); }); return best; };
      const A = endAt(c[0]), B = endAt(c[1]); if (!A || !B || A.l === B.l || A.l.ax === B.l.ax) return;
      const xi = isect(A.l, B.l); if (!xi || dist(xi.X, c[0]) > ch * 1.2 || dist(xi.X, c[1]) > ch * 1.2) return;
      const ext = (o, s) => { if (o.k === 's0') { if (s < o.l.s0) o.l.s0 = s; } else if (s > o.l.s1) o.l.s1 = s; o.l.a = P(o.l, o.l.s0); o.l.b = P(o.l, o.l.s1); o.l.len = o.l.s1 - o.l.s0; o.l.tcov = (o.l.tcov || 0) + ch; o.l.bend = 1; };
      ext(A, xi.sl); ext(B, xi.sm);
    });
    // 배관 = 용접점이 올라앉은 선에서 시작해, 끝점이 정확히 맞닿는 선(엘보 꺾임·티)으로 넓혀 간다.
    // 치수선·보조선은 배관과 틈을 두고 그려지므로 여기서 빠진다.
    const onL = (l, p, tol) => { const s = p[0] * l.u[0] + p[1] * l.u[1], o = p[0] * l.n[0] + p[1] * l.n[1]; return Math.abs(o - l.off) < tol && s > l.s0 - 0.8 && s < l.s1 + 0.8; };
    const N = bridged.length, adj = bridged.map(() => []);
    for (let i = 0; i < N; i++) for (let j = 0; j < N; j++) {
      if (i === j || bridged[i].ax === bridged[j].ax) continue;
      const l = bridged[i], m = bridged[j];
      const xi = isect(l, m), ix = xi && xi.sl > l.s0 - 8 && xi.sl < l.s1 + 8 && xi.sm > m.s0 - 8 && xi.sm < m.s1 + 8;
      const ee = ix || [l.a, l.b].some(e => [m.a, m.b].some(f => dist(e, f) < 3.2));
      const et = [l.a, l.b].some(e => onL(m, e, 1.0));
      if (ee || et) adj[i].push(j);
    }
    const nearEnd = (l, p) => { const s = p[0] * l.u[0] + p[1] * l.u[1], o = p[0] * l.n[0] + p[1] * l.n[1]; return Math.abs(o - l.off) < 1.2 && s > l.s0 - 1.3 && s < l.s1 + 1.3; }; // 용접점이 선 끝에 붙어 있음 (보조선은 2pt 이상 떨어져 시작)
    // 배관을 가로질러 양쪽으로 튀어나온 짧은 획 = 플랜지 면·밸브 기호 (배관 아님)
    const straddle = l => l.len < 20 && bridged.some(m => { if (m === l || m.ax === l.ax || m.len < 8) return false; const xi = isect(l, m); return xi && xi.sm > m.s0 - 9 && xi.sm < m.s1 + 9 && xi.sl - l.s0 > 2 && l.s1 - xi.sl > 2; }); // 배관 끝의 플랜지 면 획도 포함
    const thick = l => TH > 0 && (l.tcov || 0) >= 0.6 * (l.len - (l.gaps || []).reduce((a, g) => a + g[1] - g[0], 0));
    /* 도면 테두리(세로 굵은 선): 아주 길거나 종이 가장자리에 붙은 세로선은 배관 아님 */
    const frame = l => l.ax === '+Y' && pg.W && (l.len > 0.7 * pg.H || Math.min(l.a[0], pg.W - l.a[0]) < 0.035 * pg.W);
    const seed = bridged.map(l => !frame(l) && ((TH && l.len >= 6 && thick(l)) || (l.len >= 8 && dots.some(d => nearEnd(l, d)) && !straddle(l))));
    const keep = new Array(N).fill(false), st = [];
    seed.forEach((v, i) => { if (v) keep[i] = true; });
    for (let it = 0; it < 2; it++) bridged.forEach((l, i) => {
      if (keep[i] || straddle(l) || frame(l)) return;
      const dotAt = p => dots.some(d => dist(d, p) < 3.5);
      const okE = e => bridged.some((m, j) => keep[j] && m.ax !== l.ax && (onL(m, e, 1.0) || [m.a, m.b].some(f => dist(e, f) < 1.2 || (dist(e, f) < 3.5 && dotAt(f)))));
      if (TH && !((l.tcov || 0) > 0.3 * l.len)) return; /* 굵은 선 도면: 가는 선(보온·치수)은 배관으로 넓히지 않음 */
      if (okE(l.a) && okE(l.b)) keep[i] = true;
      /* 한쪽 끝은 배관에 닿고(티) 선 위에 용접점이 있으면 배관 — 끝이 플랜지·기존 배관(점선)으로 이어지는 짧은 가지 (밸브 기호 획이 가로질러도) */
      else if (l.len >= 8 && (okE(l.a) || okE(l.b)) && !(l.dim || l.ext) && dots.some(d => onL(l, d, 1.1) && dist(d, l.a) > 3 && dist(d, l.b) > 3 && !bridged.some((m, j) => keep[j] && m !== l && onL(m, d, 1.5)))) keep[i] = true; /* 용접점은 선 안쪽에, 다른 배관 위의 점이 아니어야 */
    });
    // 작은 묶음(로고·기호 안의 선)은 제외: 연결된 배관 길이 합이 60pt 미만
    const cid = new Array(N).fill(-1); let nc = 0;
    for (let i = 0; i < N; i++) if (keep[i] && cid[i] < 0) { const q = [i]; cid[i] = nc; while (q.length) { const c = q.pop(); adj[c].forEach(j => { if (keep[j] && cid[j] < 0) { cid[j] = nc; q.push(j); } }); } nc++; }
    const clen = new Array(nc).fill(0); bridged.forEach((l, i) => { if (cid[i] >= 0) clen[cid[i]] += l.len; });
    const cdot = new Array(nc).fill(0); bridged.forEach((l, i) => { if (cid[i] >= 0) cdot[cid[i]] += dots.filter(d => onL(l, d, 1.1)).length; });
    const pipes = bridged.filter((l, i) => keep[i] && (clen[cid[i]] >= 60 || cdot[cid[i]] >= 3));
    const skews = findSkews(segs, pipes, arrows);
    // 플랜지·밸브 기호: 배관 위를 가로지르는 짧은 선 무리
    const shortS = segs.filter(q => !q.isFill).map(q => [q[0], q[1], q.pid, q.cl]).map(([a, b, pid, cl]) => ({ a, b, pid, cl, m: [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2], len: dist(a, b), ang: deg(b[0] - a[0], b[1] - a[1]) })).filter(s => s.len > 1.5 && s.len < 16);
    /* 배관 한쪽에만 놓이고 꼭지가 배관에 닿는 닫힌 삼각·사각형 = 서포트(지지대) 기호 → 밸브·플랜지 기호 판단에서 뺌 */
    const oneSide = (l, Q) => { const by = new Map(); Q.forEach(q => { if (q.cl >= 3 && q.cl <= 5 && q.pid) (by.get(q.pid) || by.set(q.pid, []).get(q.pid)).push(q); });
      const out = new Set(); by.forEach((qs, pid) => { const os = [].concat(...qs.map(q => [q.a, q.b])).map(p => p[0] * l.n[0] + p[1] * l.n[1] - l.off);
        if (os.some(o => Math.abs(o) < 1.2) && (os.every(o => o > -1.2) || os.every(o => o < 1.2)) && os.some(o => Math.abs(o) > 3)) out.add(pid); }); return out; };
    pipes.forEach(l => {
      const lang = LINES.find(x => x[0] === l.ax)[1];
      const marks = [], sup1 = oneSide(l, shortS);
      shortS.forEach(s => { if (sup1.has(s.pid)) return;
        const sp = onLine(l, s.m, 7); if (sp == null || sp < l.s0 - 4 || sp > l.s1 + 4) return; // 끝 바로 위 플랜지 표시도 모음
        const cross = angDiff(s.ang, lang) > 20;
        const oa = s.a[0] * l.n[0] + s.a[1] * l.n[1] - l.off, ob = s.b[0] * l.n[0] + s.b[1] * l.n[1] - l.off;
        const straddle = (oa * ob < 0) || Math.abs(oa) < 0.8 || Math.abs(ob) < 0.8;
        if (!cross && Math.abs(oa) < 0.8 && Math.abs(ob) < 0.8) return; /* 배관 자신의 짧은 토막(플랜지 사이 등)은 기호 묶음에 넣지 않음 */
        const sa = s.a[0] * l.u[0] + s.a[1] * l.u[1], sb = s.b[0] * l.u[0] + s.b[1] * l.u[1], ap = Math.abs(oa) < Math.abs(ob); /* 꼭지(배관 위 끝)에서 먼 끝이 어느 쪽인가 */
        const tch = oa * ob < 0 || Math.min(Math.abs(oa), Math.abs(ob)) < 0.8, tx = Math.abs(oa - ob) < 1e-6 ? 0 : Math.max(0, Math.min(1, oa / (oa - ob))), sxx = sa + (sb - sa) * tx, qd = (sv, o) => Math.abs(o) < 0.8 ? null : (o > 0 ? 'u' : 'd') + (sv > sxx ? '+' : '-');
        marks.push({ tch, sxx, qs: [qd(sa, oa), qd(sb, ob)].filter(Boolean), s: sp, cross, straddle, len: s.len, ax: (LINES.find(([, t]) => angDiff(s.ang, t) < 4) || [null])[0], apx: Math.min(Math.abs(oa), Math.abs(ob)) < 0.8 && oa * ob >= -0.64 ? (ap ? sa : sb) : null, far: ap ? sb : sa });
      });
      marks.sort((p, q) => p.s - q.s);
      const cl = [];
      marks.forEach(m => { const c = cl[cl.length - 1]; if (c && m.s - c.e < 3) { c.e = m.s; c.items.push(m); } else cl.push({ b: m.s, e: m.s, items: [m] }); });
      l.feats = [];
      cl.forEach(c => {
        const axc = c.items.filter(m => m.cross && m.straddle && m.ax && m.ax !== l.ax && m.len >= 4), diag = c.items.filter(m => !m.ax && m.straddle && m.len >= 2.5);
        const s = (c.b + c.e) / 2, span = c.e - c.b;
        if (s < l.s0 - 3 || s > l.s1 + 3) return;
        const fp = P(l, s);
        if (pipes.some(m => m !== l && ([m.a, m.b].some(e => dist(e, fp) < 8) || (m.ax !== l.ax && onL(m, fp, 2.5))))) return;
        if (s < l.s0 + 5 || s > l.s1 - 5) { if (axc.length >= 2 && span < 7 && !diag.length) (l.endFl = l.endFl || []).push(fp); return; } // 배관 끝의 플랜지 (다른 장·장치로 이어짐)
        /* 흐름 방향 화살표(열린 화살촉 >): 빗선이 모두 배관 위 한 꼭지에서 같은 쪽으로 벌어짐 — 밸브(⋈)는 꼭지 양쪽으로 벌어짐 */
        const arrowV = diag.length >= 2 && diag.every(m => m.apx != null && Math.abs(m.apx - diag[0].apx) < 1.2) && (diag.every(m => m.far > m.apx) || diag.every(m => m.far < m.apx));
        /* 밸브(⋈·✕): 배관 위 한 점에서 만나거나 엇갈리는 빗선이 그 점 앞뒤·배관 양쪽으로 벌어짐. 레듀서 옆선(배관에 안 닿음)·지지대는 아님 */
        const vx = diag.filter(m => m.tch).some(m0 => { const Q = [].concat(...diag.filter(m => m.tch && Math.abs(m.sxx - m0.sxx) < 1.5).map(m => m.qs)); return ['u+', 'u-', 'd+', 'd-'].every(k => Q.includes(k)); }); /* 네 사분면 모두 — 한 방향 빗금(✓ 하나)만 있는 곳은 아님 */
        if (flowArrow(l, fp)) return; /* 칠한 흐름 화살표(▶)의 밑변·빗변이 플랜지·밸브 획처럼 보임 */
        if (diag.length >= 2 && !arrowV && vx) l.feats.push({ t: 'valve', s });
        else if (axc.length >= 2 && span < 7) l.feats.push({ t: 'flange', s });
      });
      // 끊긴 틈 중 기호가 없는 곳 → 밸브로 추정
      (l.gaps || []).forEach(gg => { const [g0, g1] = gg, s = (g0 + g1) / 2; if (!l.feats.some(f => Math.abs(f.s - s) < 10)) l.feats.push(gg.fl ? { t: 'flange', s } : { t: 'valve', s, guess: true }); }); /* 칠한 허브(◀▶) 사이 틈 = 플랜지 이음 */
      l.feats.sort((p, q) => p.s - q.s);
    });
    // 배관 끝(다른 배관이 안 닿는 끝) 바로 너머의 플랜지 표시 (끝 쪽 선이 짧아 기호로 분류된 경우까지)
    pipes.forEach(l => {
      const lang = LINES.find(x => x[0] === l.ax)[1];
      [[l.s0, -1], [l.s1, 1]].forEach(([se, sg]) => {
        const ep = P(l, se);
        if (pipes.some(m => m !== l && ([m.a, m.b].some(e => dist(e, ep) < 6) || (m.ax !== l.ax && onL(m, ep, 2.5))))) return;
        if ((l.endFl || []).some(q => dist(q, ep) < 9)) return;
        const ms = shortS.filter(q => {
          const t = (q.m[0] * l.u[0] + q.m[1] * l.u[1] - se) * sg; if (t < -8 || t > 12) return false;
          const oa = q.a[0] * l.n[0] + q.a[1] * l.n[1] - l.off, ob = q.b[0] * l.n[0] + q.b[1] * l.n[1] - l.off;
          if (angDiff(q.ang, lang) < 20 || q.len < 1.5) return false;
          q._st = oa * ob < 0; if (!q._st && Math.max(Math.abs(oa), Math.abs(ob)) > 6) return false; // 점선 조각(다른 장 플랜지)도 셈
          const ax = (LINES.find(([, t2]) => angDiff(q.ang, t2) < 4) || [null])[0]; return ax && ax !== l.ax;
        });
        const sv = ms.map(q => q.m[0] * l.u[0] + q.m[1] * l.u[1]).sort((x, y) => x - y);
        if (ms.length >= 2 && ms.some(q => q._st && q.len >= 3.5) && sv[sv.length - 1] - sv[0] < 7) { (l.endFl = l.endFl || []).push(ep); return; }
        /* 웰드넥 끝 플랜지: 끝에 칠한 허브(◀) + 면 획 하나 (‖ 두 줄이 아니어도) */
        const hub = segs.filter(q => q.isFill).filter(q => { const m = [(q[0][0] + q[1][0]) / 2, (q[0][1] + q[1][1]) / 2], t = (m[0] * l.u[0] + m[1] * l.u[1] - se) * sg, o = m[0] * l.n[0] + m[1] * l.n[1] - l.off; return t > -9 && t < 3 && Math.abs(o) < 3.5; }).length;
        if (hub >= 3 && ms.some(q => q._st && q.len >= 3.5)) (l.endFl = l.endFl || []).push(ep);
      });
    });

    // 아이소 밸브(나비꼴 ⋈): 아이소 축(30/90/150°)이 아닌 빗선 2개 이상이 배관 축을 가로지르는 곳
    const isoAng = a => [30, 90, 150].some(t => angDiff(a, t) < 4);
    const slant = segs.filter(q => !q.isFill).map(q => [q[0], q[1], q.pid, q.cl]).map(([a, b, pid, cl]) => ({ a, b, pid, cl, len: dist(a, b), ang: deg(b[0] - a[0], b[1] - a[1]) })).filter(q => q.len >= 7 && q.len < 110 && !isoAng(q.ang)); /* 밸브 기호가 플랜지 면까지 길게 그려지는 경우(1.36.1~)도 */ // 용접 끝 작은 삼각형(7pt 미만)은 제외
    const valves = [], vc = [];
    pipes.forEach(l => {
      const xs = [], sup2 = oneSide(l, slant.concat(shortS));
      slant.forEach(q => { if (sup2.has(q.pid)) return;
        const oa = q.a[0] * l.n[0] + q.a[1] * l.n[1] - l.off, ob = q.b[0] * l.n[0] + q.b[1] * l.n[1] - l.off;
        if (Math.max(Math.abs(oa), Math.abs(ob)) > 12 || !(oa * ob < 0 || Math.min(Math.abs(oa), Math.abs(ob)) < 1.2)) return;
        const t = Math.abs(oa - ob) < 1e-6 ? 0 : Math.max(0, Math.min(1, oa / (oa - ob))), X = [q.a[0] + (q.b[0] - q.a[0]) * t, q.a[1] + (q.b[1] - q.a[1]) * t];
        const sx = X[0] * l.u[0] + X[1] * l.u[1]; if (!(sx > l.s0 - 2 && sx < l.s1 + 2)) return;
        /* 끝이 놓인 사분면(배관 어느 쪽 · 교차점 앞뒤): 밸브(⋈)는 서로 마주 보는 사분면에 걸침, 한쪽에서 오는 지시선·라벨선은 아님 */
        const qd = (pt, o) => Math.abs(o) < 1.2 ? null : (o > 0 ? 'u' : 'd') + ((pt[0] * l.u[0] + pt[1] * l.u[1]) > sx ? '+' : '-');
        xs.push({ v: sx, hl: Math.abs((q.b[0] - q.a[0]) * l.u[0] + (q.b[1] - q.a[1]) * l.u[1]) / 2, q: [qd(q.a, oa), qd(q.b, ob)].filter(Boolean), thr: oa * ob < 0 && Math.min(Math.abs(oa), Math.abs(ob)) > 1.2 ? 1 : 0 });
      });
      xs.sort((x, y) => x.v - y.v);
      const g = []; xs.forEach(x => { const c = g[g.length - 1]; if (c && x.v - c.e < 6) { c.e = x.v; c.v.push(x.v); c.q.push(...x.q); c.thr += x.thr; c.hl = Math.max(c.hl, x.hl); } else g.push({ b: x.v, e: x.v, v: [x.v], q: x.q.slice(), thr: x.thr, hl: x.hl }); });
      const opp = () => true;
      g.forEach(c => { if (c.v.length >= 2 && c.thr === c.v.length && !shortS.some(b => { const sb = b.m[0] * l.u[0] + b.m[1] * l.u[1], o1 = b.a[0] * l.n[0] + b.a[1] * l.n[1] - l.off, o2 = b.b[0] * l.n[0] + b.b[1] * l.n[1] - l.off; return o1 * o2 < 0 && b.len > 3 && Math.abs(sb - (c.b + c.e) / 2) > 2 && Math.abs(sb - (c.b + c.e) / 2) < c.hl + 4 && angDiff(b.ang, LINES.find(x => x[0] === l.ax)[1]) > 20; })) return; /* ✕만 있고 끝 막대 없음 = 앵커(서포트), 밸브 아님 */
        if (c.v.length >= 2 && opp(c.q)) vc.push({ p: P(l, c.v.reduce((a, v) => a + v, 0) / c.v.length), n: c.v.length, L: l.len }); });
    });
    // 같은 밸브 중심을 지나는 선이 여럿이면(배관 + 핸들 축) 가장 긴 선이 배관, 짧은 선(30pt 미만)은 핸들 축으로 보고 뺀다
    const onPipe = (m, p) => { const sp = onLine(m, p, 1.5); return sp != null && sp > m.s0 - 2 && sp < m.s1 + 2 ? sp : null; };
    vc.sort((x, y) => y.n - x.n || y.L - x.L).forEach(c => { if (valves.some(v => dist(v, c.p) < 12)) return; valves.push(c.p); });
    const drop = new Set();
    valves.forEach(p => {
      const own = pipes.filter(m => onPipe(m, p) != null).sort((x, y) => y.len - x.len);
      if (!own.length) return; const l = own[0], sv = Math.min(l.s1 - 0.6, Math.max(l.s0 + 0.6, onPipe(l, p)));
      /* 배관 위 칠한 가늘고 긴 삼각형 = 흐름 방향 화살표(배관 가운데에 그림) — 밸브 아님 */
      if (flowArrow(l, p)) return;
      const nf = (l.feats || []).filter(f => f.t === 'flange' && Math.abs(f.s - sv) <= 9).map(f => f.s);
      l.feats = (l.feats || []).filter(f => Math.abs(f.s - sv) > 9); // 밸브 양옆 플랜지 표시는 밸브(플랜지형)에 포함
      l.feats.push(Object.assign({ t: 'valve', s: sv, vt: 'gate', iso: true }, nf.length ? { abs: nf, flg: true } : {})); l.feats.sort((x, y) => x.s - y.s);
      const hasDot = m => dots.some(d => onLine(m, d, 1.1) != null && onLine(l, d, 1.5) == null && dist(d, p) > 4); /* 용접점이 올라앉은 선(밸브 배관 위의 점 말고)은 핸들 축이 아니라 배관 */
      own.slice(1).forEach(m => { if (m.len < 30 && m.ax !== l.ax && !hasDot(m)) drop.add(m); });
      pipes.forEach(m => { if (m === l || m.len >= 30 || m.ax === l.ax || hasDot(m)) return; // 밸브 기호 안을 지나는 짧은 선 = 핸들 축
        const xi = isect(l, m); if (xi && dist(xi.X, p) < 9 && xi.sm > m.s0 - 2 && xi.sm < m.s1 + 2) drop.add(m); });
    });
    for (let i = pipes.length - 1; i >= 0; i--) if (drop.has(pipes[i])) pipes.splice(i, 1);
    // 체크 밸브 등 '플랜지 면 ─ 몸통 ─ 플랜지 면' 기호: 배관을 가로지르는 면 획 두 무리가 6~16pt 떨어져 있고,
    // 그 사이를 아이소 축이 아닌 빗선이 가로지르면 플랜지형 밸브(체크 밸브로 추정)
    pipes.forEach(l => {
      const la = LINES.find(x => x[0] === l.ax)[1], cross = [], diag = [];
      segs.forEach(q => { if (q.isFill) return; const [a, b] = q, n = dist(a, b); if (n < 4 || n > 34) return;
        const oa = a[0] * l.n[0] + a[1] * l.n[1] - l.off, ob = b[0] * l.n[0] + b[1] * l.n[1] - l.off; if (!(oa * ob < 0) || Math.max(Math.abs(oa), Math.abs(ob)) > 13) return;
        const t = oa / (oa - ob), X = [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t], sx = X[0] * l.u[0] + X[1] * l.u[1]; if (sx < l.s0 - 1 || sx > l.s1 + 1) return;
        const ang = deg(b[0] - a[0], b[1] - a[1]); if (angDiff(ang, la) < 10) return;
        if (isoAng(ang)) { if (n <= 14) cross.push(sx); } else if (n >= 7) diag.push(sx); });
      cross.sort((x, y) => x - y); const g = []; cross.forEach(v => { const c = g[g.length - 1]; if (c && v - c.e < 3) c.e = v; else g.push({ b: v, e: v }); });
      for (let i = 0; i + 1 < g.length; i++) { const A1 = g[i], B1 = g[i + 1], gap = B1.b - A1.e;
        /* 체크 밸브(삼각형 ▷|): 빗선 두 개가 한쪽 면에서 만나므로 엇갈림 자리가 몸통 가운데가 아니라 한쪽 끝 → 게이트(⋈, 가운데서 엇갈림)로 읽은 것을 체크로 고치고 중심은 두 면 가운데로 */
        if (gap >= 6 && gap <= 60) { const sv0 = (A1.e + B1.b) / 2, ex = (l.feats || []).find(f => f.t === 'valve' && f.iso && f.s >= A1.b - 1 && f.s <= B1.e + 1);
          if (ex) { if (ex.vt === 'gate' && Math.abs(ex.s - sv0) > 0.25 * gap) { ex.s = sv0; ex.vt = 'check'; ex.vg = 'check'; } i++; continue; } }
        if (gap < 6 || gap > 16) continue;
        const inn = diag.filter(v => v > A1.e + 1 && v < B1.b - 1); if (!inn.length) continue;
        const sv = (A1.e + B1.b) / 2; if ((l.feats || []).some(f => f.t === 'valve' && f.iso && Math.abs(f.s - sv) < 10)) continue;
        l.feats = (l.feats || []).filter(f => !(Math.abs(f.s - sv) < gap / 2 + 4)); // 양쪽 플랜지 표시는 밸브(플랜지형)에 포함
        l.feats.push({ t: 'valve', s: sv, vt: 'check', iso: true, vg: 'check' }); l.feats.sort((x, y) => x.s - y.s); i++; }
    });
    // 레듀서(사다리꼴): 배관 양옆에서 같은 쪽으로 좁아지는 빗선 2개 (배관 축을 가로지르지 않음)
    pipes.forEach(l => {
      const sd = segs.filter(q => !q.isFill).map(([a, b]) => ({ a, b, len: dist(a, b), ang: deg(b[0] - a[0], b[1] - a[1]) })).filter(q => q.len >= 4 && q.len < 20 && !isoAng(q.ang)).map(q => {
        const oa = q.a[0] * l.n[0] + q.a[1] * l.n[1] - l.off, ob = q.b[0] * l.n[0] + q.b[1] * l.n[1] - l.off, sa = q.a[0] * l.u[0] + q.a[1] * l.u[1], sb = q.b[0] * l.u[0] + q.b[1] * l.u[1];
        const [s0, o0, s1, o1] = sa < sb ? [sa, oa, sb, ob] : [sb, ob, sa, oa];
        return { s0, s1, o0, o1, side: Math.sign(o0 + o1), taper: Math.sign(Math.abs(o1) - Math.abs(o0)) };
      }).filter(q => q.o0 * q.o1 > 0 && Math.min(Math.abs(q.o0), Math.abs(q.o1)) > 1 && Math.max(Math.abs(q.o0), Math.abs(q.o1)) < 8 && Math.abs(Math.abs(q.o1) - Math.abs(q.o0)) > 1 && q.s1 > l.s0 - 2 && q.s0 < l.s1 + 2);
      sd.forEach((a, i) => sd.slice(i + 1).forEach(b => {
        if (a.side === b.side || a.taper !== b.taper) return;
        const ov = Math.min(a.s1, b.s1) - Math.max(a.s0, b.s0); if (ov < 0.5 * Math.min(a.s1 - a.s0, b.s1 - b.s0)) return;
        const sv = Math.min(l.s1 - 0.6, Math.max(l.s0 + 0.6, (Math.max(a.s0, b.s0) + Math.min(a.s1, b.s1)) / 2));
        if ((l.feats || []).some(f => ((f.t === 'valve' && f.iso) || f.t === 'reducer') && Math.abs(f.s - sv) < 8)) return;
        /* 배관 끝의 사다리꼴 + 넓은 쪽 끝에 플랜지 면 획(배관을 가로지르는 긴 획) = 웰드넥 플랜지 허브(Isogen 윤곽선) — 레듀서 아님 */
        { const sw = a.taper > 0 ? Math.max(a.s1, b.s1) : Math.min(a.s0, b.s0), sn = a.taper > 0 ? Math.min(a.s0, b.s0) : Math.max(a.s1, b.s1), wd = Math.max(Math.abs(a.o0), Math.abs(a.o1), Math.abs(b.o0), Math.abs(b.o1)) * 2;
          /* 좁은 끝이 배관 끝에 붙고 넓은 끝이 배관 밖으로 나감 = 끝 플랜지 허브 */
          const ends = [l.s0, l.s1].filter(e => Math.abs(e - sn) < 4 && (sw - e) * (e === l.s0 ? -1 : 1) > 3);
          if (ends.length) { const face = segs.some(q => { if (q.isFill) return false; const L2 = dist(q[0], q[1]); if (L2 < wd * 1.2 || L2 > 40) return false; if (angDiff(deg(q[1][0] - q[0][0], q[1][1] - q[0][1]), deg(l.u[0], l.u[1])) < 40) return false; const m = [(q[0][0] + q[1][0]) / 2, (q[0][1] + q[1][1]) / 2]; return Math.abs(m[0] * l.u[0] + m[1] * l.u[1] - sw) < 4 && Math.abs(m[0] * l.n[0] + m[1] * l.n[1] - l.off) < L2 / 2; });
            if (face) { (l.endFl = l.endFl || []).push(P(l, ends[0])); return; } } }
        l.feats = (l.feats || []).filter(f => Math.abs(f.s - sv) > (f.t === 'valve' ? 7 : 5)); // 레듀서 빗변을 밸브로 읽은 것 제거
        l.feats.push({ t: 'reducer', s: sv, big: a.taper }); l.feats.sort((x, y) => x.s - y.s); // big: +1 = s가 커지는 쪽이 큰 관
      }));
    });
    // 캡(ㄷ 모양): 배관 끝 5pt 안에 짧은 획 3개 이상
    const tiny = segs.filter(q => !q.isFill).filter(([a, b]) => { const n = dist(a, b); return n >= 2 && n <= 6; });
    const caps = [];
    pipes.forEach(l => { const la = LINES.find(x => x[0] === l.ax)[1];
      [[l.a, -1], [l.b, 1]].forEach(([e, sg]) => {
        const es = e[0] * l.u[0] + e[1] * l.u[1], near = tiny.filter(([a, b]) => dist(a, e) < 5 && dist(b, e) < 5).map(([a, b]) => { const m = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]; return { o: m[0] * l.n[0] + m[1] * l.n[1] - l.off, s: (m[0] * l.u[0] + m[1] * l.u[1] - es) * sg, ang: deg(b[0] - a[0], b[1] - a[1]) }; });
        const par = near.filter(q => angDiff(q.ang, la) < 5 && Math.abs(q.o) > 0.8 && Math.abs(q.o) < 3.5);
        const sides = par.some(q => q.o > 0) && par.some(q => q.o < 0), bottom = near.some(q => angDiff(q.ang, la) > 20 && q.s > 0.3 && Math.abs(q.o) < 3);
        if (sides && bottom) caps.push(e); // ㄷ 모양: 배관 양옆 평행선 + 끝을 막는 선
      }); });
    // 밸브 양옆의 플랜지 표시: 밸브와 플랜지 사이에 용접점이 없으면 밸브 끝 플랜지(플랜지형 밸브)로 본다 — 밸브 길이가 커서 9pt 밖에 그려진 경우
    pipes.forEach(l => { const F = l.feats || []; F.filter(f => f.t === 'valve').forEach(v => [-1, 1].forEach(sg => {
      const c = F.filter(f => f !== v && (f.s - v.s) * sg > 0).sort((p, q) => Math.abs(p.s - v.s) - Math.abs(q.s - v.s))[0];
      if (!c || c.t !== 'flange' || Math.abs(c.s - v.s) > (dots.length >= 2 ? 150 : 60)) return; // 용접점이 있는 도면은 '사이에 용접점 없음'이 확실한 근거
      const lo = Math.min(c.s, v.s) + 1, hi = Math.max(c.s, v.s) - 1;
      if (dots.some(d => { const sp = onLine(l, d, 1.5); return sp != null && sp > lo && sp < hi; })) return;
      c._drop = true; v.flg = true; (v.abs = v.abs || []).push(c.s); }));
      // 양쪽 플랜지 표시가 다 있으면 그 가운데가 밸브 중심 (기호 모양에 따라 잡힌 중심이 몇 pt 어긋날 수 있음)
      F.filter(f => f.t === 'valve' && (f.abs || []).length >= 2).forEach(v => { const lo = Math.min(...v.abs), hi = Math.max(...v.abs); if (hi - lo > 4 && v.s > lo - 3 && v.s < hi + 3) v.s = (lo + hi) / 2; }); /* 체크 밸브처럼 기호 꼭짓점이 한쪽 면에 있어도 두 플랜지 면 가운데가 중심 */
      l.feats = F.filter(f => !f._drop); });
    // 배관 끝 바로 앞의 플랜지 표시(끝까지 짧은 토막 = 블라인드 두께·노즐 면): 이음이 아니라 끝 플랜지
    pipes.forEach(l => { if (!(l.feats || []).length) return;
      [[l.s0, l.a], [l.s1, l.b]].forEach(([se, ep]) => {
        if (pipes.some(m => m !== l && ([m.a, m.b].some(e => dist(e, ep) < 6) || onL(m, ep, 2.5)))) return;
        const f = l.feats.filter(x => x.t === 'flange' && Math.abs(x.s - se) < 60).sort((p, q) => Math.abs(p.s - se) - Math.abs(q.s - se))[0]; if (!f) return;
        const lo = Math.min(f.s, se) + 1, hi = Math.max(f.s, se) - 1;
        if (dots.some(d => { const sp = onLine(l, d, 1.5); return sp != null && sp > lo && sp < hi; })) return;
        l.feats = l.feats.filter(x => x !== f); (l.endFl = l.endFl || []).push(ep); l.endStub = true;
      }); });
    for (let i = valves.length - 1; i >= 0; i--) if (pipes.some(l => onL(l, valves[i], 2) && flowArrow(l, valves[i]))) valves.splice(i, 1); /* 흐름 화살표는 밸브 아님 */
    pg._arrows = arrows; const sups = findSups(pg, pipes, P, valves.concat(...pipes.map(l => (l.feats || []).filter(f => f.t === 'valve' || f.t === 'flange').map(f => P(l, f.s)))));
    pipes.forEach(l => { if (l.feats) l.feats = l.feats.filter(f => !((f.t === 'flange' || f.t === 'valve') && flowArrow(l, P(l, f.s)))); }); /* 흐름 화살표 자리에 잡힌 플랜지·밸브 표시 지움 */
    return { pipes, dots, arrows, merged, P, valves, caps, skews, segs, sups, welds: sups.welds || [], _br: bridged, _keep: keep };
  }

  /* 2-b) 비스듬한 배관(경사·롤링): 아이소 축(30°·90°·150°)이 아닌 실선이 두 배관 끝을 잇는 것.
     빗금 삼각형(두 변이 아이소 축)으로 어느 면에서 꺾였는지 판단한다. */
  const AXV = { X: AX['+X'], Z: AX['+Z'], Y: AX['+Y'] };
  const PAIRS = [['X', 'Z', 'H'], ['X', 'Y', 'VX'], ['Z', 'Y', 'VZ']]; // H=수평(바닥면), VX=동서로 오르내림, VZ=남북으로 오르내림
  const sgn = v => (v >= 0 ? '+' : '-');
  // 쌍(p,q)과 부호로 3D 대각선 방향 키 ('+X-Z' 처럼, 앱의 DIR 키 순서: X→Z→Y)
  const diagKey = (p, q, a, b) => sgn(a) + p + sgn(b) + q;
  function decompose(v, p, q) { const U = AXV[p], V = AXV[q], det = U[0] * V[1] - U[1] * V[0]; if (Math.abs(det) < 1e-6) return null; return [(v[0] * V[1] - v[1] * V[0]) / det, (U[0] * v[1] - U[1] * v[0]) / det]; }
  function inTri(m, A, B, C) { const s = (p, q, r) => (p[0] - r[0]) * (q[1] - r[1]) - (q[0] - r[0]) * (p[1] - r[1]); const d1 = s(m, A, B), d2 = s(m, B, C), d3 = s(m, C, A); return !((d1 < 0 || d2 < 0 || d3 < 0) && (d1 > 0 || d2 > 0 || d3 > 0)); }
  function rollPlane(segs, a, b, onlyPairs, pipes) {
    const v = [b[0] - a[0], b[1] - a[1]], res = [];
    // 끝점 E에서 변 방향(fd)으로 maxL보다 더 길게 이어지는 배관 위의 획 = 실제 다음 배관 (빗금 삼각형의 변 아님)
    const onPipe = (x, y, E, fd, maxL) => (pipes || []).some(l => { const ox = x[0] * l.n[0] + x[1] * l.n[1] - l.off, oy = y[0] * l.n[0] + y[1] * l.n[1] - l.off; if (Math.abs(ox) > 0.6 || Math.abs(oy) > 0.6) return false; const sx = x[0] * l.u[0] + x[1] * l.u[1], sy = y[0] * l.u[0] + y[1] * l.u[1]; if (!(Math.min(sx, sy) > l.s0 - 1 && Math.max(sx, sy) < l.s1 + 1)) return false;
      if (!E) return true; const far = Math.max(...[l.a, l.b].map(P1 => (P1[0] - E[0]) * fd[0] + (P1[1] - E[1]) * fd[1])); return far > maxL + 3; });

    const shrink = (A, B, C) => { const g = [(A[0] + B[0] + C[0]) / 3, (A[1] + B[1] + C[1]) / 3], k = 0.88, f = P0 => [g[0] + (P0[0] - g[0]) * k, g[1] + (P0[1] - g[1]) * k]; return [f(A), f(B), f(C)]; };
    // 빗금 선 = 한쪽 끝은 배관(빗변) 위, 다른 쪽 끝은 삼각형 변 위에 닿는 선 (글자·치수 획은 아님)
    const lineD = (P1, A1, B1) => { const dx = B1[0] - A1[0], dy = B1[1] - A1[1], L2 = dx * dx + dy * dy || 1; let t = ((P1[0] - A1[0]) * dx + (P1[1] - A1[1]) * dy) / L2; t = Math.max(-0.05, Math.min(1.05, t)); return Math.hypot(P1[0] - A1[0] - t * dx, P1[1] - A1[1] - t * dy); };
    const isHatch = (x, y, legs) => { const h = P1 => lineD(P1, a, b) < 3.5, g = P1 => legs.some(([A1, B1]) => lineD(P1, A1, B1) < 1.6); return (h(x) && g(y)) || (h(y) && g(x)); };
    const legCov = (P2, P1) => { // P2 = 배관 끝(시작점), P1 = 모서리 — 끝에서 모서리 쪽으로
      const L0 = dist(P1, P2), fd0 = L0 ? [(P1[0] - P2[0]) / L0, (P1[1] - P2[1]) / L0] : [0, 0]; const L = dist(P1, P2); if (L < 2) return 1; const u = [(P2[0] - P1[0]) / L, (P2[1] - P1[1]) / L], n = [-u[1], u[0]]; let cov = 0;
      segs.forEach(q => { if (q.isFill) return; const [x, y] = q, sx = (x[0] - P1[0]) * u[0] + (x[1] - P1[1]) * u[1], sy = (y[0] - P1[0]) * u[0] + (y[1] - P1[1]) * u[1], ox = (x[0] - P1[0]) * n[0] + (x[1] - P1[1]) * n[1], oy = (y[0] - P1[0]) * n[0] + (y[1] - P1[1]) * n[1];
        if (Math.abs(ox) > 1 || Math.abs(oy) > 1) return; if (onPipe(x, y, P2, fd0, L0)) return; const s0 = Math.max(0, Math.min(sx, sy)), s1 = Math.min(L, Math.max(sx, sy)); if (s1 > s0) cov += s1 - s0; }); return Math.min(1, cov / L); };
    PAIRS.forEach(([p, q, pl]) => {
      if (onlyPairs && !onlyPairs.includes(pl)) return;
      const ab = decompose(v, p, q); if (!ab) return;
      const [al, be] = ab; if (Math.abs(al) < 2 || Math.abs(be) < 2) return;
      [[a[0] + AXV[p][0] * al, a[1] + AXV[p][1] * al], [a[0] + AXV[q][0] * be, a[1] + AXV[q][1] * be]].forEach(C => {
        const T = shrink(a, b, C); let hatch = 0;
        const ap = deg(AXV[p][0], AXV[p][1]), aq = deg(AXV[q][0], AXV[q][1]);
        segs.forEach(sq => { if (sq.isFill) return; const [x, y] = sq, l = dist(x, y); if (l < 2.5 || l > 60) return; const an = deg(y[0] - x[0], y[1] - x[1]); if (angDiff(an, ap) > 4 && angDiff(an, aq) > 4) return; // 빗금 = 한 변과 나란한 선
          const m = [(x[0] + y[0]) / 2, (x[1] + y[1]) / 2]; if (inTri(m, T[0], T[1], T[2]) && isHatch(x, y, [[a, C], [C, b]])) hatch++; });
        const lc = (legCov(a, C) + legCov(b, C)) / 2;
        res.push({ pl, p, q, al, be, C, hatch, lc, sc: Math.min(hatch, 12) + lc * 6 });
      });
      // 한쪽 끝에만 작게 그린 빗금 삼각형: 끝에서 축 방향으로 나간 가는 변 + 그 변과 배관 사이의 빗금
      const contig = (E, fd, maxL) => { const n = [-fd[1], fd[0]], iv = [];
        segs.forEach(q2 => { if (q2.isFill) return; const [x, y] = q2; const ox = (x[0] - E[0]) * n[0] + (x[1] - E[1]) * n[1], oy = (y[0] - E[0]) * n[0] + (y[1] - E[1]) * n[1]; if (Math.abs(ox) > 1 || Math.abs(oy) > 1) return;
          const t0 = (x[0] - E[0]) * fd[0] + (x[1] - E[1]) * fd[1], t1 = (y[0] - E[0]) * fd[0] + (y[1] - E[1]) * fd[1]; if (Math.max(t0, t1) < 0.5 || Math.min(t0, t1) > maxL) return; if (onPipe(x, y, E, fd, maxL)) return; iv.push([Math.min(t0, t1), Math.max(t0, t1)]); });
        iv.sort((u1, u2) => u1[0] - u2[0]); let reach = 0; iv.forEach(([t0, t1]) => { if (t0 <= reach + (reach ? 1.5 : 4)) reach = Math.max(reach, Math.min(t1, maxL)); }); return reach; };
      const ap2 = deg(AXV[p][0], AXV[p][1]), aq2 = deg(AXV[q][0], AXV[q][1]);
      [[a, 1], [b, -1]].forEach(([E, sg]) => [[p, al * sg, q], [q, be * sg, p]].forEach(([f, cf, g]) => {
        const fd = [AXV[f][0] * Math.sign(cf), AXV[f][1] * Math.sign(cf)], c = contig(E, fd, Math.abs(cf)); if (c < 4) return;
        const F = [E[0] + fd[0] * c, E[1] + fd[1] * c], gv = AXV[g], det = gv[0] * v[1] - gv[1] * v[0]; if (Math.abs(det) < 1e-6) return;
        const t = ((a[0] - F[0]) * v[1] - (a[1] - F[1]) * v[0]) / det, G = [F[0] + gv[0] * t, F[1] + gv[1] * t];
        const g3 = [(E[0] + F[0] + G[0]) / 3, (E[1] + F[1] + G[1]) / 3], sh = P1 => [g3[0] + (P1[0] - g3[0]) * 0.92, g3[1] + (P1[1] - g3[1]) * 0.92], T = [sh(E), sh(F), sh(G)];
        let h = 0; segs.forEach(sq => { if (sq.isFill) return; const [x, y] = sq, l = dist(x, y); if (l < 2 || l > 60) return; const an = deg(y[0] - x[0], y[1] - x[1]); if (angDiff(an, ap2) > 4 && angDiff(an, aq2) > 4) return; const m = [(x[0] + y[0]) / 2, (x[1] + y[1]) / 2]; if (inTri(m, T[0], T[1], T[2]) && isHatch(x, y, [[E, F]])) h++; });
        if (h < 2) return;
        const C = [E[0] + fd[0] * Math.abs(cf), E[1] + fd[1] * Math.abs(cf)];
        res.push({ pl, p, q, al, be, C, hatch: h, lc: Math.min(1, c / Math.abs(cf)), sc: (Math.min(h, 12) + Math.min(c, 30) / 6) * 1.2, small: true });
      }));
    });
    res.sort((x, y) => y.sc - x.sc);
    (rollPlane.dbg = rollPlane.dbg || []).push(res.map(x => x.pl + (x.small ? 's' : '') + ':' + x.hatch + '/' + Math.round(x.lc * 100) + '=' + x.sc.toFixed(1)).join(' '));
    const best = res[0], H = res.find(x => x.pl === 'H') || best;
    if (!best) return null;
    const pick = best.sc >= 3 ? best : H; // 증거가 없으면 수평으로 가정 (질문에서 바꿈)
    const alts = {}, pq = {}; PAIRS.forEach(([p, q, pl]) => { const ab = decompose(v, p, q); if (ab) { alts[pl] = diagKey(p, q, ab[0], ab[1]); pq[pl] = { p, q, a: Math.round(ab[0] * 100) / 100, b: Math.round(ab[1] * 100) / 100 }; } });
    const ratio = Math.abs(pick.al) / (Math.abs(pick.be) || 1e-6);
    return { pq, legA: [Math.round(deg(AXV[pick.p][0], AXV[pick.p][1])), Math.round(deg(AXV[pick.q][0], AXV[pick.q][1]))], pl: pick.pl, lc: pick.lc, key: diagKey(pick.p, pick.q, pick.al, pick.be), alts, ang: Math.round(Math.atan2(Math.abs(pick.be), Math.abs(pick.al)) * 180 / Math.PI), sure: !!(best && best.sc >= 3), C: pick.C, hatch: pick.hatch, legs: [Math.abs(pick.al), Math.abs(pick.be)], ratio };
  }
  // 빗금 삼각형의 변(아이소 축 방향의 가는 선)이 배관으로 잡힌 것 지우기 / 배관에 이어 붙은 변 잘라내기
  const P0 = (l, s0) => [l.u[0] * s0 + l.n[0] * l.off, l.u[1] * s0 + l.n[1] * l.off];
  function legClean(pipes, P1, C) {
    const L = dist(P1, C); if (L < 3) return;
    const u = [(C[0] - P1[0]) / L, (C[1] - P1[1]) / L];
    for (let i = pipes.length - 1; i >= 0; i--) {
      const l = pipes[i]; if (Math.abs(l.u[0] * u[1] - l.u[1] * u[0]) > 0.02) continue;
      const o = P1[0] * l.n[0] + P1[1] * l.n[1]; if (Math.abs(o - l.off) > 1) continue;
      const t0 = (l.a[0] - P1[0]) * u[0] + (l.a[1] - P1[1]) * u[1], t1 = (l.b[0] - P1[0]) * u[0] + (l.b[1] - P1[1]) * u[1];
      const lo = Math.min(t0, t1), hi = Math.max(t0, t1); if (Math.min(hi, L) - Math.max(lo, 0) < 3) continue;
      if (lo > -2 && hi < L + 2) { pipes.splice(i, 1); continue; }   // 변 전체 = 배관 아님
      if (lo < -2 && hi > 3 && hi < L + 2) { const sP = P1[0] * l.u[0] + P1[1] * l.u[1]; if (l.u[0] * u[0] + l.u[1] * u[1] > 0) l.s1 = sP; else l.s0 = sP; l.a = [l.u[0] * l.s0 + l.n[0] * l.off, l.u[1] * l.s0 + l.n[1] * l.off]; l.b = [l.u[0] * l.s1 + l.n[0] * l.off, l.u[1] * l.s1 + l.n[1] * l.off]; l.len = l.s1 - l.s0; }
    }
  }
  // 선 위 [sA,sB] 구간에서 선을 가로지르는 짧은 획 묶음(두 개 이상) = 플랜지
  function ticks(segs, u, n, off, sA, sB, angOk) {
    const mk = [];
    segs.forEach(q => { if (q.isFill) return; const [x, y] = q, l2 = dist(x, y); if (l2 < 2.5 || l2 > 16) return; const an = deg(y[0] - x[0], y[1] - x[1]); if (!angOk(an)) return;
      if (Math.abs((y[0] - x[0]) * u[0] + (y[1] - x[1]) * u[1]) / l2 > 0.9) return; // 선과 나란한 획은 제외
      const ox = (x[0] * n[0] + x[1] * n[1]) - off, oy = (y[0] * n[0] + y[1] * n[1]) - off; if (ox * oy > 0 || Math.abs(ox) > 7 || Math.abs(oy) > 7) return;
      const sm = ((x[0] + y[0]) * u[0] + (x[1] + y[1]) * u[1]) / 2; if (sm < sA || sm > sB) return; mk.push(sm); });
    mk.sort((p, q) => p - q); const feats = []; let cl = [];
    const flush = () => { if (cl.length >= 2) feats.push({ t: 'flange', s: (cl[0] + cl[cl.length - 1]) / 2 }); cl = []; };
    mk.forEach(v => { if (cl.length && v - cl[cl.length - 1] > 3) flush(); cl.push(v); }); flush();
    return feats;
  }
  function findSkews(segs, pipes, arrows) {
    const isoA = a => [30, 90, 150].some(t => angDiff(a, t) < 4);
    const S = [];
    segs.forEach(q => { if (q.isFill) return; const [a, b] = q, len = dist(a, b); if (len < 3) return; const ang = deg(b[0] - a[0], b[1] - a[1]); if (isoA(ang)) return;
      const t = ang * Math.PI / 180, u = [Math.cos(t), Math.sin(t)], n = [-u[1], u[0]], s0 = a[0] * u[0] + a[1] * u[1], s1 = b[0] * u[0] + b[1] * u[1];
      S.push({ ang, u, n, off: a[0] * n[0] + a[1] * n[1], s0: Math.min(s0, s1), s1: Math.max(s0, s1) }); });
    S.sort((p, q) => p.ang - q.ang || p.off - q.off || p.s0 - q.s0);
    const M = [];
    S.forEach(l => { const g = M.find(m => angDiff(m.ang, l.ang) < 0.8 && Math.abs(m.off - l.off) < 0.4 && l.s0 <= m.s1 + 16 && l.s1 >= m.s0 - 16); // 플랜지·기호로 끊긴 틈도 이음
      if (g) { g.cov += Math.max(0, Math.min(l.s1, Math.max(g.s1, l.s1)) - Math.max(l.s0, g.s1)); g.s0 = Math.min(g.s0, l.s0); g.s1 = Math.max(g.s1, l.s1); } else M.push(Object.assign({ cov: l.s1 - l.s0 }, l)); });
    const ends = []; pipes.forEach(l => { ends.push({ p: l.a, l }, { p: l.b, l }); });
    const out = [];
    const DBG = findSkews.dbg = [];
    M.forEach((m, i) => {
      const len = m.s1 - m.s0; if (len >= 15) DBG.push({ i, ang: Math.round(m.ang), len: Math.round(len), cov: Math.round(m.cov / len * 100), a: [m.u[0] * m.s0 + m.n[0] * m.off, m.u[1] * m.s0 + m.n[1] * m.off].map(Math.round) });
      if (len < 15 || m.cov / len < 0.6) return; // 점선·짧은 획은 제외
      const Pm = s0 => [m.u[0] * s0 + m.n[0] * m.off, m.u[1] * s0 + m.n[1] * m.off], a = Pm(m.s0), b = Pm(m.s1);
      if ((arrows || []).some(ar => { const s0 = ar.tip[0] * m.u[0] + ar.tip[1] * m.u[1], o = ar.tip[0] * m.n[0] + ar.tip[1] * m.n[1]; return Math.abs(o - m.off) < 1.2 && s0 > m.s0 - 1.5 && s0 < m.s1 + 1.5; })) return; // 화살표 = 치수선·지시선
      const snap = p => { let best = null; ends.forEach(e => { const d = dist(e.p, p); if (d < 7 && (!best || d < best.d)) best = { d, p: e.p, l: e.l }; });
        if (!best) pipes.forEach(l => { const s0 = p[0] * l.u[0] + p[1] * l.u[1], o = p[0] * l.n[0] + p[1] * l.n[1]; if (Math.abs(o - l.off) < 1.5 && s0 > l.s0 + 2 && s0 < l.s1 - 2) { const q = [l.u[0] * s0 + l.n[0] * l.off, l.u[1] * s0 + l.n[1] * l.off]; if (!best || Math.abs(o - l.off) < best.d) best = { d: Math.abs(o - l.off), p: q, l }; } }); // 삼각형 변이 배관에 이어 그려진 경우
        if (!best) pipes.forEach(l => { // 배관 끝이 플랜지·교차선 때문에 조금 앞에서 끊긴 경우: 같은 선 위로 이어 붙임
          const s0 = p[0] * l.u[0] + p[1] * l.u[1], o = p[0] * l.n[0] + p[1] * l.n[1]; if (Math.abs(o - l.off) > 1.5) return;
          const ext = s0 > l.s1 ? s0 - l.s1 : s0 < l.s0 ? l.s0 - s0 : -1; if (ext <= 0 || ext > 40) return;
          if (!best || ext < best.ext) best = { d: Math.abs(o - l.off), ext, p: [l.u[0] * s0 + l.n[0] * l.off, l.u[1] * s0 + l.n[1] * l.off], l, s0 }; });
        /* 늘이기는 경사 배관으로 확정된 뒤에만 (후보 검사 중에 늘이면 경사가 아닌 경우에도 배관이 엉뚱하게 늘어남) */
        if (best && best.ext) best.apply = () => { const l = best.l, sOld = best.s0 > l.s1 ? l.s1 : l.s0;
          const fe = ticks(segs, l.u, l.n, l.off, Math.min(sOld, best.s0) + 1, Math.max(sOld, best.s0) - 3, an0 => !l.ax || angDiff(an0, deg(l.u[0], l.u[1])) > 10);
          if (best.s0 > l.s1) l.s1 = best.s0; else l.s0 = best.s0; l.a = P0(l, l.s0); l.b = P0(l, l.s1); l.len = l.s1 - l.s0;
          l.feats = (l.feats || []).concat(fe).sort((x, y) => x.s - y.s); };
        return best; };
      const ea = snap(a), eb = snap(b); const dd = DBG.find(x => x.i === i); if (dd) dd.snap = [!!ea, !!eb, ea && eb && ea.l === eb.l];
      if (!ea || !eb || ea.l === eb.l) return;
      const A2 = ea.p.slice(), B2 = eb.p.slice(), L = dist(A2, B2); if (L < 12) return;
      const u = [(B2[0] - A2[0]) / L, (B2[1] - A2[1]) / L], n = [-u[1], u[0]], off = A2[0] * n[0] + A2[1] * n[1];
      const roll = rollPlane(segs, A2, B2, null, pipes); if (!roll) return;
      if (!(roll.hatch >= 4 || (L >= 40 && (roll.hatch >= 2 || roll.lc >= 0.5)))) return; // 빗금도 없고 짧으면 기호 획(체크 밸브 사선 등)
      ea.apply && ea.apply(); eb.apply && eb.apply();
      if (roll.sure) { legClean(pipes, A2, roll.C); legClean(pipes, B2, roll.C); triClean(pipes, A2, B2, roll.C); }
      const s0k = A2[0] * u[0] + A2[1] * u[1], s1k = B2[0] * u[0] + B2[1] * u[1];
      const feats = ticks(segs, u, n, off, s0k + 5, s1k - 5, an0 => isoA(an0));
      // 경사 배관을 가로지르는 플랜지 표시(짧은 축 방향 선)가 배관으로 잡힌 것 지우기
      for (let k = pipes.length - 1; k >= 0; k--) { const l = pipes[k]; if (l.len > 16) continue;
        const oa = l.a[0] * n[0] + l.a[1] * n[1] - off, ob = l.b[0] * n[0] + l.b[1] * n[1] - off, sm = ((l.a[0] + l.b[0]) * u[0] + (l.a[1] + l.b[1]) * u[1]) / 2;
        const touch = (oa * ob <= 0 || Math.min(Math.abs(oa), Math.abs(ob)) < 4) && sm > s0k + 3 && sm < s1k - 3;
        if (touch) pipes.splice(k, 1); }
      out.push({ ax: 'K' + i, u, n, off, s0: s0k, s1: s1k, a: A2, b: B2, len: L, cov: L, feats, gaps: [], roll });
    });
    // 아이소 축과 같은 방향으로 보이는 경사: 45° 경사는 다른 축과 겹쳐 보임 (예: X+Y = -Z 방향) → 빗금 삼각형이 있을 때만
    const AXP = { '+X': 'X', '-X': 'X', '+Z': 'Z', '-Z': 'Z', '+Y': 'Y', '-Y': 'Y' };
    pipes.slice().forEach(l => {
      if (l.roll || l.len < 12) return;
      const own = l.ax === '+X' ? 'X' : l.ax === '+Z' ? 'Z' : 'Y', allowed = PAIRS.filter(([p, q]) => p !== own && q !== own).map(x => x[2]);
      const roll = rollPlane(segs, l.a, l.b, allowed, pipes); if (!roll || !(roll.hatch >= 3 && roll.lc >= 0.6)) return;
      // 축 방향 그대로(경사 아님)도 고를 수 있게
      const v = [l.b[0] - l.a[0], l.b[1] - l.a[1]]; let bk = null, bv = -2; Object.entries(AX).forEach(([k, a]) => { const d = (v[0] * a[0] + v[1] * a[1]) / (Math.hypot(v[0], v[1]) || 1); if (d > bv) { bv = d; bk = k; } });
      roll.alts.AX = bk; roll.isoLook = true;
      legClean(pipes, l.a, roll.C); legClean(pipes, l.b, roll.C); triClean(pipes, l.a, l.b, roll.C);
      if (pipes.includes(l)) l.roll = roll;
    });
    return out;
  }
  // 삼각형 안의 빗금이 배관으로 잡힌 것 지우기
  function triClean(pipes, A, B, C) {
    const g = [(A[0] + B[0] + C[0]) / 3, (A[1] + B[1] + C[1]) / 3], f = P0 => [g[0] + (P0[0] - g[0]) * 1.04, g[1] + (P0[1] - g[1]) * 1.04], T = [f(A), f(B), f(C)];
    for (let i = pipes.length - 1; i >= 0; i--) { const l = pipes[i]; if (l.roll) continue; const m = [(l.a[0] + l.b[0]) / 2, (l.a[1] + l.b[1]) / 2];
      if (inTri(m, T[0], T[1], T[2]) && inTri(l.a, T[0], T[1], T[2]) && inTri(l.b, T[0], T[1], T[2]) && !(dist(l.a, A) < 1 && dist(l.b, B) < 1) && !(dist(l.a, B) < 1 && dist(l.b, A) < 1)) pipes.splice(i, 1); }
  }

  /* 3) 배관 선 → 경로표 초안 (거리 d는 비움) */
  // 시작 끝 고르기: 레듀서를 작은 쪽에서 큰 쪽으로 지나가게 되는 시작점은 피한다 (도면 라인 크기 = 큰 쪽)
  /* 끝 플랜지 너머: 같은 선 위에 기호 몸통(스트레이너 등)·스웨지·또 다른 플랜지가 실선으로 이어지면 '인라인 부품'으로 보고
     마지막 실선 플랜지 면(그 너머는 점선 기존 배관이거나 빈 곳)까지 라인을 늘린다. p = 끝점, u = 바깥쪽 단위 방향 */
  function beyond(A, p, u) {
    const n = [-u[1], u[0]], S = A.segs || [];
    const F = S.filter(q => !q.isFill).map(([a, b]) => { const m = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2], len = dist(a, b), c = Math.abs(((b[0] - a[0]) * u[0] + (b[1] - a[1]) * u[1]) / (len || 1));
      return { s: (m[0] - p[0]) * u[0] + (m[1] - p[1]) * u[1], o: (m[0] - p[0]) * n[0] + (m[1] - p[1]) * n[1], len, rel: Math.acos(Math.min(1, c)) * 180 / Math.PI }; })
      .filter(q => q.s > -2 && q.s < 90 && Math.abs(q.o) < 16 && q.len > 0.3);
    const face = F.filter(q => q.rel > 45 && q.len >= 5 && q.len <= 16 && Math.abs(q.o) < 1.5).map(q => q.s).sort((x, y) => x - y);
    if (!face.length || face[0] > 8) return null;
    /* 면 바로 너머가 점선(축 방향 짧은 토막 3개 이상, 긴 실선 없음) = 기존 배관 → 거기서 멈춤 */
    const dashedAfter = s0 => { const ax = F.filter(q => q.rel < 6 && Math.abs(q.o) < 0.6 && q.s > s0 + 0.5 && q.s < s0 + 16); return ax.filter(q => q.len >= 0.8 && q.len <= 3).length >= 3 && !ax.some(q => q.len >= 4); };
    const solid = F.filter(q => q.len >= 2.4 && Math.abs(q.o) < 10 && !(q.rel < 6 && Math.abs(q.o) < 0.6)).map(q => q.s)
      .concat((A.dots || []).map(d => [(d[0] - p[0]) * u[0] + (d[1] - p[1]) * u[1], (d[0] - p[0]) * n[0] + (d[1] - p[1]) * n[1]]).filter(x => Math.abs(x[1]) < 1.5 && x[0] > -2 && x[0] < 90).map(x => x[0])).sort((x, y) => x - y);
    let cur = face[0]; while (face.some(f => f > cur && f < cur + 2)) cur = face.find(f => f > cur && f < cur + 2);
    for (let it = 0; it < 12; it++) {
      if (dashedAfter(cur)) break;
      const nx = face.find(f => f > cur + 2); if (nx == null) break;
      let pv = cur, ok = true; for (const v of solid.filter(v => v > cur + 0.5 && v < nx - 0.5).concat([nx])) { if (v - pv > 9) { ok = false; break; } pv = v; }
      if (!ok) break; cur = nx; while (face.some(f => f > cur && f < cur + 2)) cur = face.find(f => f > cur && f < cur + 2);
    }
    if (cur - face[0] < 10) return null;
    const mid = F.filter(q => q.s > face[0] + 1 && q.s < cur - 1 && q.len >= 2.4 && Math.abs(q.o) < 10);
    const taper = mid.filter(q => q.rel >= 8 && q.rel <= 25 && q.len >= 6 && Math.abs(q.o) < 4), body = mid.filter(q => Math.abs(q.o) > 1.5 && !taper.includes(q));
    if (body.length + taper.length < 3) return null;
    const items = [];
    if (taper.length >= 2) { const s0 = Math.min(...taper.map(q => q.s - q.len / 2)), s1 = Math.max(...taper.map(q => q.s + q.len / 2)); items.push({ k: 'taper', s0, s1, apex: 'out' }); }
    const tk = items[0], bodyR = body.filter(q => !tk || q.s < tk.s0 - 0.5 || q.s > tk.s1 + 0.5);
    if (bodyR.length >= 3) items.push({ k: 'body', s0: Math.min(...bodyR.map(q => q.s)), s1: Math.max(...bodyR.map(q => q.s)) });
    items.sort((a, b) => a.s0 - b.s0);
    return { far: [p[0] + u[0] * cur, p[1] + u[1] * cur], s: Math.round(cur * 10) / 10, items: items.map(x => ({ k: x.k, s0: Math.round(x.s0), s1: Math.round(x.s1) })) };
  }
  function toRoute(A, mmpt, opt) {
    opt = opt || {};
    let r0 = toRoute0(A, mmpt, opt);
    /* 우연히 닿음으로 본 곳을 떼었더니 경로가 끊겨(이어 읽은 배관 길이가 줄어) 버리면 진짜 연결이었던 것 → 떼지 않음. 우연히 닿은 선은 다른 곳으로 이미 이어져 있어 떼어도 끊기지 않음 */
    if (r0 && r0._ghost && !opt.noGhost) { const cov = r => r.runs.reduce((a, x) => { let p = x._p0, t = 0; x.steps.forEach(st => { if (p && st._p) t += dist(p, st._p); if (st._p) p = st._p; }); return a + t; }, 0);
      const rn = toRoute0(A, mmpt, Object.assign({}, opt, { noGhost: true })); if (rn && cov(r0) < 0.97 * cov(rn)) { opt = Object.assign({}, opt, { noGhost: true }); r0 = rn; } }
    if (r0) r0._sups = A.sups || []; if (!r0 || opt.startAt || opt.startNear) return r0;
    // 점수: 커지는 레듀서 ×10 + 시작 끝의 캡 표시(시작 끝은 캡을 나타낼 수 없음)
    /* + 가지 끝에서 시작해 티로 들어감(tee_in) ×3 — 가지 끝에서 시작하면 첫 구간이 본관 크기로 잡혀 가지 크기·끝 플랜지 크기가 틀어지기 쉬움 → 본관 끝에서 시작하는 쪽 우선 */
    const nExp = r => r.runs.reduce((n, x) => n + x.steps.filter(s => s.exp).length * 10 + x.steps.filter(s => s.t === 'tee_in').length * 3, 0) + (r.runs[0] && (A.caps || []).some(c => dist(c, r.runs[0]._p0) < 6) ? 1 : 0);
    const nSt = r => r.runs.reduce((n, x) => n + x.steps.length, 0);
    let best = r0, bn = nExp(r0);
    for (let k = 1; k < Math.min(8, r0.nStarts || 8) && bn > 0; k++) { const r = toRoute0(A, mmpt, Object.assign({}, opt, { startAt: k })); if (!r) continue; const n = nExp(r); if (n < bn && nSt(r) >= nSt(r0)) { best = r; bn = n; best._startAt = k; } }
    best._sups = A.sups || [];
    return best;
  }
  function toRoute0(A, mmpt, opt) {
    mmpt = mmpt || 50; opt = opt || {};
    const P = A.P, pipes = A.pipes.concat(A.skews || []);
    if (!A.pipes.length) return null;
    const pt = (l, s) => P(l, s);
    // 노드: 선 끝점, 다른 선 위에 닿는 끝점(티)
    const keyOf = p => Math.round(p[0] / 2.5) + ',' + Math.round(p[1] / 2.5);
    const nodes = []; const findNode = p => nodes.find(n => dist(n.p, p) < 3.5);
    const addNode = p => { let n = findNode(p); if (!n) { n = { p: p.slice(), edges: [] }; nodes.push(n); } return n; };
    // 각 선을 구간(edge)들로 쪼갬: 끝점 + 다른 선이 닿는 점
    pipes.forEach(l => pipes.forEach(m => { // 엘보 틈(용접점 자리) 메우기: 끝이 교차점 8pt 안이면 교차점까지 연장
      if (m === l || m.ax === l.ax) return; const xi = isect(l, m); if (!xi || xi.sm < m.s0 - 8 || xi.sm > m.s1 + 8) return;
      if (xi.sl < l.s0 && xi.sl > l.s0 - 8) l.s0 = xi.sl; if (xi.sl > l.s1 && xi.sl < l.s1 + 8) l.s1 = xi.sl;
    }));
    pipes.forEach(l => { l.a = P(l, l.s0); l.b = P(l, l.s1); });
    /* 그림상 우연히 닿음: 용접점을 찍는 도면에서 다른 티 자리에는 다 용접점이 있는데 이 닿는 곳 둘레(12pt)에만 없으면 → 연결(티)이 아니라 선 끝이 다른 배관 위에 겹쳐 보이는 것
       (등각 투영에서 앞뒤로 떨어진 배관 끝이 다른 배관 선 위에 놓이는 경우). 도면 전체가 용접점을 쓸 때만 (용접점 있는 티 자리 3곳 이상, 없는 곳의 2배 이상) */
    const DOTS = A.dots || [], dotNear = (p, r) => DOTS.some(d => dist(d, p) < r), tj = [];
    pipes.forEach(l => pipes.forEach(m => { if (m === l) return; [m.a, m.b].forEach(e => { const s = e[0] * l.u[0] + e[1] * l.u[1], o = e[0] * l.n[0] + e[1] * l.n[1]; if (Math.abs(o - l.off) < 1.0 && s > l.s0 + 3 && s < l.s1 - 3) tj.push({ e, dot: DOTS.some(d => dist(d, e) < 12 && Math.abs(d[0] * m.n[0] + d[1] * m.n[1] - m.off) > 1.5) }); }); })); /* 근거 = 본관 쪽 용접점 (가지 선 위의 점은 그 가지 끝 플랜지 등의 것일 수 있음) */
    const nDot = tj.filter(j => j.dot).length, ghost = !opt.noGhost && nDot >= 3 && nDot >= 2 * (tj.length - nDot) ? tj.filter(j => !j.dot).map(j => j.e) : [];
    const isGhost = e => ghost.some(g => dist(g, e) < 0.5);
    pipes.forEach(l => {
      const cuts = [l.s0, l.s1];
      pipes.forEach(m => {
        if (m === l) return;
        [m.a, m.b].forEach(e => { if (isGhost(e)) return; const s = e[0] * l.u[0] + e[1] * l.u[1], o = e[0] * l.n[0] + e[1] * l.n[1]; if (Math.abs(o - l.off) < 1.0 && s > l.s0 + 3 && s < l.s1 - 3) cuts.push(s); });
        if (m.ax !== l.ax) { // 교차점
          const den = l.u[0] * m.u[1] - l.u[1] * m.u[0]; if (Math.abs(den) < 1e-6) return;
          const pl = P(l, 0), pm = P(m, 0), t = ((pm[0] - pl[0]) * m.u[1] - (pm[1] - pl[1]) * m.u[0]) / den, X = [pl[0] + l.u[0] * t, pl[1] + l.u[1] * t];
          const sl = X[0] * l.u[0] + X[1] * l.u[1], sm = X[0] * m.u[0] + X[1] * m.u[1];
          const ml = Math.min(sl - l.s0, l.s1 - sl), mm = Math.min(sm - m.s0, m.s1 - sm);
          /* 그림상 교차(앞뒤로 지나감): 두 선 모두 교차점 너머로 22pt 넘게 이어지거나, 6pt 넘게 이어지면서 교차점에 용접점이 없음 (진짜 티는 가지 선이 본관 선에서 끝남) */
          const crossing = (ml > 22 && mm > 22) || (ml > 6 && mm > 6 && !dotNear(X, 5));
          if (!crossing && ghost.length && [[l, sl], [m, sm]].some(([q, sq]) => { const s0 = Math.abs(sq - q.s0) < Math.abs(sq - q.s1) ? q.s0 : q.s1; return Math.abs(sq - s0) < 2 && isGhost(P(q, s0)); })) return;
          if (!crossing && sl > l.s0 - 2 && sl < l.s1 + 2 && sm > m.s0 - 2 && sm < m.s1 + 2 && sl > l.s0 + 1 && sl < l.s1 - 1) cuts.push(sl);
        }
      });
      cuts.sort((a, b) => a - b);
      for (let i = 0; i < cuts.length - 1; i++) {
        if (cuts[i + 1] - cuts[i] < 1) continue;
        const n0 = addNode(pt(l, cuts[i])), n1 = addNode(pt(l, cuts[i + 1]));
        const e = { l, s0: cuts[i], s1: cuts[i + 1], n0, n1, feats: (l.feats || []).filter(f => f.s > cuts[i] && f.s < cuts[i + 1]) };
        n0.edges.push(e); n1.edges.push(e);
      }
    });
    // 세 갈래 연결점 = 티. 관례: 티와 배관은 선을 이어서(닿게) 그리고, 치수보조선은 배관에서 떨어뜨려 그린다.
    // 연결은 선 끝이 다른 배관에 1pt 안으로 닿을 때만 생기므로(위 cuts), 틈을 둔 보조선은 여기까지 오지 않는다.
    // (예전: 교차점 14pt 안에 용접점이 없으면 가지를 버림 → 실제 비율로 그린 티의 가지를 잃어 없앰)
    // 사용자가 "배관 아님"이라고 한 구간 빼기
    const dSeg = (p, a, b) => { const v = [b[0] - a[0], b[1] - a[1]], L2 = v[0] * v[0] + v[1] * v[1] || 1, t = Math.max(0, Math.min(1, ((p[0] - a[0]) * v[0] + (p[1] - a[1]) * v[1]) / L2)); return dist(p, [a[0] + v[0] * t, a[1] + v[1] * t]); };
    (opt.excl || []).forEach(([a, b]) => nodes.forEach(n => n.edges.slice().forEach(e => {
      if (dSeg(e.n0.p, a, b) < 3 && dSeg(e.n1.p, a, b) < 3) [e.n0, e.n1].forEach(x => { x.edges = x.edges.filter(y => y !== e); });
    })));
    // 꺾임 너머로 튀어나온 짧은 끝(치수 보조선이 이어진 것) 잘라내기
    for (let it = 0; it < 3; it++) nodes.slice().forEach(n => {
      if (n.edges.length !== 1) return;
      const e = n.edges[0], o = e.n0 === n ? e.n1 : e.n0, len = e.s1 - e.s0;
      if (len < 30 && !e.feats.length && o.edges.length >= 3 && !A.dots.some(d => dist(d, n.p) < 3)) { o.edges = o.edges.filter(x => x !== e); n.edges = []; }
    });
    for (let i = nodes.length - 1; i >= 0; i--) if (!nodes[i].edges.length) nodes.splice(i, 1);
    const negD = k => k.replace(/[+-]/g, c => (c === '+' ? '-' : '+'));
    const edgeDir = (e, from, to) => { if (!e.l.roll) return dirOf(from, to); const fw = dist(from, e.l.a) < dist(from, e.l.b); return fw ? e.l.roll.key : negD(e.l.roll.key); };
    const dirOf = (from, to) => { const v = [to[0] - from[0], to[1] - from[1]], L = Math.hypot(v[0], v[1]) || 1; let best = null, bv = -2; Object.entries(AX).forEach(([k, a]) => { const d = (v[0] * a[0] + v[1] * a[1]) / L; if (d > bv) { bv = d; best = k; } }); return best; };
    // 시작점: 차수 1 노드 중 가장 오른쪽 아래(관례상 아무 끝이나 가능)
    const ends = nodes.filter(n => n.edges.length === 1);
    if (!nodes.length) return null;
    const cands = (ends.length ? ends : nodes).slice().sort((a, b) => (b.p[1] + b.p[0] * 0.2) - (a.p[1] + a.p[0] * 0.2));
    let startIdx = ((opt.startAt || 0) % cands.length + cands.length) % cands.length;
    if (opt.startNear) { let bd = 1e9; cands.forEach((n, i) => { const dd = dist(n.p, opt.startNear); if (dd < bd) { bd = dd; startIdx = i; } }); } // 사용자가 도면에서 고른 시작점
    const start = cands[startIdx];
    const used = new Set(), runs = []; let tid = 0;
    const queue = [{ node: start, from: null, start: 'origin', id: 'R1' }];
    while (queue.length) {
      const q = queue.shift();
      let node = q.node, prev = q.from, dir = null; const steps = []; const run = { id: q.id, start: q.start, steps, nps: '', _p0: q.node.p.slice() };
      let last = q.node.p, prevRoll = null, inRoll = null; const put = (st, p) => {
        if (inRoll) { st.rollSeg = true; st.legA = inRoll.legA; } // 경사 구간 위의 지점 (구간이 경사 방향)
        st.d = Math.max(10, Math.round(dist(last, p) * mmpt / 10) * 10); st._p = p.slice(); st.est = true;
        // 이 구간 위 용접점 위치 (0=앞 지점, 1=이 지점) — 엘보·플랜지가 바로 붙은 구간(배관 없음) 판정용
        const L = dist(last, p) || 1, v = [(p[0] - last[0]) / L, (p[1] - last[1]) / L];
        st._wd = (A.dots || []).map(d => { const t = ((d[0] - last[0]) * v[0] + (d[1] - last[1]) * v[1]) / L, o = Math.abs((d[0] - last[0]) * v[1] - (d[1] - last[1]) * v[0]); return o < 1.5 && t > -0.3 && t < 1.3 ? Math.round(t * 100) / 100 : null; }).filter(t => t != null).sort((x, y) => x - y);
        st._pt = Math.round(L * 10) / 10;
        last = p; steps.push(st); };
      let e = node.edges.find(x => !used.has(x) && (!prev || x !== prev));
      while (e) {
        used.add(e);
        const other = e.n0 === node ? e.n1 : e.n0, d = edgeDir(e, node.p, other.p);
        const rl = e.l.roll ? Object.assign({}, e.l.roll, { fw: dist(node.p, e.l.a) < dist(node.p, e.l.b) }) : null;
        if (rl && !rl.fw) { rl.key = negD(rl.key); rl.alts = Object.fromEntries(Object.entries(rl.alts).map(([k, v]) => [k, negD(v)])); rl.pq = Object.fromEntries(Object.entries(rl.pq || {}).map(([k, v]) => [k, Object.assign({}, v, { a: -v.a, b: -v.b })])); }
        if (rl) delete rl.C;
        if (!dir) { dir = d; run.dir = d; if (rl) run.roll = rl; if (q.start === 'origin' && node.edges.length === 1 && (e.l.endFl || []).some(p => dist(p, node.p) < 9)) { run.startFl = true;
          const op = other.p, ul = dist(op, node.p) || 1, bx = beyond(A, node.p, [(node.p[0] - op[0]) / ul, (node.p[1] - op[1]) / ul]);
          if (bx && bx.items.length) { run.startInl = bx; run._p0 = bx.far.slice(); last = bx.far.slice(); } } }
        else if (d !== dir) { const el = { t: 'elbow', to: d, conf: 'low' }; if (rl) el.roll = rl; if (prevRoll || rl) el.e45 = true; put(el, node.p); dir = d; }
        prevRoll = rl; inRoll = rl;
        // 구간 안 기호(진행 방향 순서)
        const fs = e.feats.map(f => ({ f, p: pt(e.l, f.s) })).sort((a, b) => dist(node.p, a.p) - dist(node.p, b.p));
        fs.forEach(({ f, p }) => put(f.t === 'flange' ? { t: 'flange', conf: 'low' } : f.t === 'reducer' ? Object.assign({ t: 'reducer', rt: 'conc', conf: 'low' }, f.big && (other.p[0] - node.p[0]) * e.l.u[0] + (other.p[1] - node.p[1]) * e.l.u[1] !== 0 && Math.sign((other.p[0] - node.p[0]) * e.l.u[0] + (other.p[1] - node.p[1]) * e.l.u[1]) === f.big ? { exp: true } : {}) : Object.assign({ t: 'valve', vt: 'gate', conn: 'flg', conf: 'low' }, f.iso ? { vguess: f.vg || 'gate' } : {}), p));
        node = other;
        const rest = node.edges.filter(x => !used.has(x));
        if (!rest.length) {
          const st = { t: 'end', end: 'open', conf: 'low' };
          if ((A.caps || []).some(c => dist(c, node.p) < 6)) st.guess = 'cap';
          else if ((e.l.endFl || []).some(q => dist(q, node.p) < 9)) { st.guess = 'flange'; st.flTick = true;
            const op = (e.n0 === node ? e.n1 : e.n0).p, ul = dist(op, node.p) || 1, bx = beyond(A, node.p, [(node.p[0] - op[0]) / ul, (node.p[1] - op[1]) / ul]);
            if (bx && bx.items.length) { st.inl = bx; put(st, bx.far); break; } }
          else if ((A.valves || []).some(v => dist(v, node.p) < 14)) st.guess = 'flange'; // 밸브 바로 끝 = 플랜지로 계기·장치에 연결
          put(st, node.p); break;
        }
        // 직진 우선, 나머지는 분기
        const straight = rest.find(x => edgeDir(x, node.p, (x.n0 === node ? x.n1 : x.n0).p) === dir);
        const nextE = straight || rest[0];
        const others = rest.filter(x => x !== nextE);
        if (others.length) {
          const id = 'T' + (++tid), bd = dirOf(node.p, (others[0].n0 === node ? others[0].n1 : others[0].n0).p);
          if (straight) { put({ t: 'tee', id, branch: bd, conf: 'low' }, node.p); }
          else { const nd = dirOf(node.p, (nextE.n0 === node ? nextE.n1 : nextE.n0).p); put({ t: 'tee_in', id, run: nd, conf: 'low' }, node.p); dir = nd; }
          others.forEach((x, k) => { if (k === 0) queue.push({ node, from: nextE, start: { tee: id }, id: 'R' + (runs.length + queue.length + 2), only: x }); });
        }
        e = nextE;
      }
      runs.push(run);
    }
    // 각 run 의 tee 분기 시작은 "only" 구간부터 — 큐 처리에서 첫 edge 선택 보정
    return { line_no: '', title: '', nps: 4, cls: 150, notes: ['선 자동 추출 결과입니다. 거리는 도면상 길이로 어림한 값(노란 줄)이니 도면 치수로 바꿔 입력하세요. 꺾임·플랜지·밸브 위치와 종류, 빠진 티·레듀서도 확인해 주세요.'], runs: runs.filter(r => r.steps.length), auto: true, nStarts: cands.length, startIdx, cands: cands.map(n => n.p.slice()), _ghost: ghost.length };
  }

  async function extract(pdfjs, data) {
    const doc = await pdfjs.getDocument({ data }).promise, page = await doc.getPage(1);
    const pg = await readPage(pdfjs, page);
    const A = analyze(pg);
    const mm = 50 * 842 / pg.W, route = toRoute(A, mm);
    /* 글자가 진짜 글자(텍스트 층)로 들어 있는 PDF: 위치·방향·내용을 그대로 (OCR 불필요) */
    let txt = [];
    try { const tc = await page.getTextContent(); const H = pg.H, vpT = page.getViewport({ scale: 1 }).transform;
      tc.items.forEach(it => { const t = (it.str || '').trim(); if (!t) return; const t0 = it.transform, V = vpT, a = V[0] * t0[0] + V[2] * t0[1], b = V[1] * t0[0] + V[3] * t0[1], c = V[0] * t0[2] + V[2] * t0[3], d = V[1] * t0[2] + V[3] * t0[3], e = V[0] * t0[4] + V[2] * t0[5] + V[4], f = V[1] * t0[4] + V[3] * t0[5] + V[5], n1 = Math.hypot(a, b) || 1, n2 = Math.hypot(c, d) || 1, u = [a / n1, b / n1], up = [-c / n2, -d / n2], fs = n2, w = it.width || t.length * fs * .55;
        const x0 = e, y0 = f, cx = x0 + u[0] * w / 2 - up[0] * fs * .35, cy = y0 + u[1] * w / 2 - up[1] * fs * .35;
        txt.push({ t, x: x0, y: y0, w, h: fs, u, up, ang: Math.atan2(u[1], u[0]) * 180 / Math.PI, cx, cy }); }); } catch (e) { txt = []; }
    const snaps = []; A.pipes.forEach(l => { snaps.push(l.a, l.b); (l.feats || []).forEach(f => snaps.push(A.P(l, f.s))); });
    return { snaps, page: { W: pg.W, H: pg.H }, stats: { segs: pg.segs.length, fills: pg.fills.length, dots: A.dots.length, arrows: A.arrows.length, pipes: A.pipes.length, txt: txt.length }, txt, pipes: A.pipes.map(l => ({ a: l.a, b: l.b, ax: l.ax, feats: (l.feats || []).map(f => ({ t: f.t, p: A.P(l, f.s) })) })), dots: A.dots, route, _A: A, _mm: mm, _pg: pg };
  }

  /* 라인 클래스 경계(스펙 브레이크) 표시: 선 끝에 'Y'(⋎) 갈래가 달린 선 — 양옆에 두 클래스(예: AB34N | AB14N)를 적음.
     이 선 둘레 글자는 치수가 아니고(라벨 글자를 숫자로 잘못 읽지 않게), 선 자체도 배관·보조선이 아님 */
  function specBreaks(segs) {
    const S = segs.filter(q => !q.isFill).map(([a, b]) => ({ a, b, len: dist(a, b) }));
    const L = S.filter(q => q.len >= 10 && q.len <= 80), sh = S.filter(q => q.len >= 2.5 && q.len <= 8), out = [];
    L.forEach(l => [[l.a, l.b], [l.b, l.a]].forEach(([q, o]) => {
      const u = [(q[0] - o[0]) / l.len, (q[1] - o[1]) / l.len];
      const legs = sh.map(m => { const st = dist(m.a, q) < 0.6 ? m.a : dist(m.b, q) < 0.6 ? m.b : null; if (!st) return null; const en = st === m.a ? m.b : m.a, v = [(en[0] - q[0]) / m.len, (en[1] - q[1]) / m.len];
        const c = v[0] * u[0] + v[1] * u[1], side = Math.sign(u[0] * v[1] - u[1] * v[0]), ang = Math.acos(Math.max(-1, Math.min(1, c))) * 180 / Math.PI; return ang >= 12 && ang <= 50 ? side : null; }).filter(x => x);
      if (legs.includes(1) && legs.includes(-1) && !out.some(z => dist(z.q, q) < 2)) out.push({ a: o, b: q, q });
    }));
    return out.map(z => ({ a: z.a, b: z.b }));
  }
  const reroute = (res, opt) => toRoute(res._A, res._mm, opt);
  const API = { _TH: () => analyze.TH, extract, readPage, analyze, toRoute, reroute, AX, specBreaks };
  API._skDbg = () => (findSkews.dbg || []).concat(rollPlane.dbg || []);
  if (typeof module !== 'undefined' && module.exports) module.exports = API; else root.P3DVEC = API;
})(typeof window !== 'undefined' ? window : globalThis);
