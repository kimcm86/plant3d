/* PLANT 3D — ISO 도면 → 3D 변환
   1) AI(Claude API)가 도면 이미지를 읽어 "경로표(JSON)"를 만든다
   2) 사람이 확인표에서 고친다
   3) buildRoute()가 경로표를 3D 부품으로 만든다
   경로표 형식은 아래 SYS 프롬프트의 ROUTE FORMAT 과 같다. */
(function () {
  const P = window.P3D;
  if (!P) return;
  const AIK = 'p3d_ai';
  const API = 'https://api.anthropic.com/v1/messages';
  const MODELS = [
    ['claude-opus-5-5', 'Claude Opus 5.5 (정확도 우선, 권장)'],
    ['claude-sonnet-5-5', 'Claude Sonnet 5.5 (빠르고 저렴)'],
    ['claude-fable-5-2', 'Claude Fable 5.2 (가장 정밀, 비쌈)']
  ];
  const DIRS = ['+X', '-X', '+Y', '-Y', '+Z', '-Z'];
  // 방향 키 → 사람 말 (경사 방향 포함)
  const DN = { '+X': '동', '-X': '서', '+Z': '남', '-Z': '북', '+Y': '위', '-Y': '아래' };
  const dirName = k => (String(k || '').match(/[+-][XYZ]/g) || []).map(x => DN[x]).join('·') + (/[XYZ].*[XYZ]/.test(k) ? ' 사이' : '') || k;
  const DIRL = { '+X': '+X (오른쪽 아래)', '-X': '-X (왼쪽 위)', '+Y': '+Y (위)', '-Y': '-Y (아래)', '+Z': '+Z (왼쪽 아래)', '-Z': '-Z (오른쪽 위·북)' };
  const STEP = {
    elbow: '엘보 (꺾임)', flange: '플랜지 조인트', valve: '밸브', tee: '티 (분기)', tee_in: '티 (분기로 들어옴)',
    reducer: '레듀서', inst: '계기', equip: '장치 연결 (끝)', end: '끝'
  };
  const EQK = [['pump', '펌프'], ['vessel', '수직 베셀'], ['reactor', '반응기'], ['drum', '횡형 드럼'], ['hx', '열교환기']];
  const ENDS = [['open', '열린 끝/용접'], ['cap', '캡'], ['blind', '블라인드 플랜지'], ['flange', '플랜지 면']];
  const SIZES = P.SZ.map(s => s[0]);
  const E = P.EH;
  const cfg = () => { try { return JSON.parse(localStorage.getItem(AIK)) || {}; } catch (e) { return {}; } };
  const setCfg = c => { try { localStorage.setItem(AIK, JSON.stringify(c)); } catch (e) {} };
  const $ = id => document.getElementById(id);
  const nf = v => { const m = { 0.5: '1/2"', 0.75: '3/4"', 1.5: '1-1/2"', 2.5: '2-1/2"' }; return m[v] || (v + '"'); };

  /* ---------------- AI 지시문 ---------------- */
  const SYS = `You convert a piping isometric (ISO) drawing into a route description (JSON). A 3D piping editor builds the model from it automatically, and a person reviews it in a table.

AXES — map screen directions on the drawing to model axes exactly like this (ignore the north arrow):
- along the iso axis toward upper-left = "-X", toward lower-right = "+X"
- along the iso axis toward upper-right = "-Z", toward lower-left = "+Z"
- vertical up = "+Y", vertical down = "-Y"
Only these six directions exist. If something is drawn skewed/diagonal in plan, use the closest axis and explain in a note.

HOW TO READ
- Solid lines = piping of this drawing (existing:false). Dashed lines = existing piping (existing:true).
- Dimension numbers with arrows are lengths in mm between extension lines. Use them exactly. Dimensions are normally center-to-center between line ends / tie-in points, elbow corners (centerline intersections), tee centers, flange joints, valve centers.
- Flange joint symbol: two short parallel strokes or thin parallelograms across the pipe, often with a small ellipse → step "flange".
- Valves: bow-tie (two triangles) = gate unless the BOM says otherwise; globe = bow-tie with a filled dot; ball = bow-tie with a circle; check = triangle with a bar; butterfly = circle with a line; control valve = bow-tie with actuator dome/box (usually with an instrument bubble like LV/1002).
- Reducer: trapezoid, usually labeled like 4"X3" RED.CONC. or RED.ECC.
- "4"X3" RED.TEE." = tee with run 4" and branch 3".
- Black weld dots only mark butt welds; use them to locate fittings.
- Instrument bubble (circle with letters over a number, e.g. FT / 1001) at the end of a small connection → step "inst" with kind "FT" and tag "FT-1001".
- Read the line number (e.g. CW1001-4"-A1A-HC), title, size (from line number or BOM) and pressure class (e.g. 150# in the BOM). Use the BOM to confirm valve types, sizes and fittings.
- Small vents/drains (3/4", 1/2"): tee + short branch run with valve and cap/plug. Their length is usually not dimensioned: estimate 150–300 mm and set "conf":"low".

ROUTE FORMAT
The piping is described as runs. A run starts at a point, has a direction and walks along the pipe through steps. Each step has "d" = distance in mm from the PREVIOUS NODE along the current direction. The previous node is: the run start, the last elbow corner, flange joint center, tee center, valve center or reducer center.

{
 "line_no": "...", "title": "...", "nps": 4, "cls": 150,
 "notes": ["Korean sentences: everything uncertain, assumed or estimated"],
 "runs": [
  {"id":"R1","start":"origin","dir":"+Y","nps":4,"existing":false,"line_no":null,"steps":[ ... ]}
 ]
}
start:
 "origin" — only for the first run; choose a line end (normally the upstream end / tie-in point)
 {"tee":"T1"} — starts at the free side of tee T1 (its branch; for tee_in the other run side). The first d is measured from the tee CENTER.
 {"start_of":"R1"} — starts where run R1 starts, going the other way (e.g. existing pipe continuing below a tie-in point)
 {"end_of":"R1"} — starts where run R1 ends
 {"equip":{"kind":"vessel","tag":"V-101","nozzle":"N1"}} — only for the first run, when the line starts at an equipment nozzle; dir = direction leaving the nozzle
 {"nozzle":{"tag":"P-101A","n":"DIS"}} — starts at a nozzle of equipment already placed by an earlier run (e.g. pump discharge after the suction run ended at the pump)
Steps:
 {"t":"elbow","d":1200,"to":"-X"}  90° elbow, corner at d, new direction "to" (perpendicular)
 {"t":"flange","d":4000}  flange joint (2 flanges + gasket) centered at d
 {"t":"valve","d":500,"vt":"gate","conn":"flg"}  valve centered at d. vt: gate|globe|ball|check|butterfly|plug|ctrl. conn: flg (flanged, mating flanges added) | bw (butt weld, socket weld or threaded small bore). Optional "tag" for control valves, e.g. "LV-1002".
 {"t":"tee","d":150,"id":"T1","branch":"+Z","nps2":0.75}  tee centered at d; run goes straight on; branch direction "branch"
 {"t":"tee_in","d":1500,"id":"T2","run":"-Z","nps_run":6}  we arrive through the tee's branch and continue along "run"; the opposite run side can start another run with {"tee":"T2"}
 {"t":"reducer","d":300,"nps2":3,"rt":"conc"}  reducer centered at d (rt conc|ecc); size becomes nps2
 {"t":"inst","d":150,"kind":"FT","tag":"FT-1001"}  instrument at d (ends the run)
 {"t":"equip","d":1500,"kind":"pump","tag":"P-101A","nozzle":"SUC","nps2":3}  the run ends at an equipment nozzle flange (d = to the nozzle flange face). kind: pump|vessel|reactor|drum|hx. Pump nozzles: SUC (suction, horizontal) and DIS (discharge, vertical up); nps2 = the pump's other nozzle size. Vessels/drums/exchangers: use the nozzle name drawn (N1, N2 ...). Equipment is often drawn as an outline or only named at the line end (e.g. "TO P-101A SUCTION", "FROM V-101 N3") — use that.
 {"t":"end","d":1000,"end":"open"}  end of run at d. end: open (weld/continuation) | cap | blind (flange + blind flange) | flange (open flange face)
Optional on any step: "conf":"low" when estimated, "note":"Korean text".
Sizes are NPS in inches as numbers: 0.5, 0.75, 1, 1.5, 2, 3, 4, 6, 8, 10, 12 ...

RULES
- Every run ends with an "end" or "inst" step.
- Keep the geometry consistent: closed loops must close with the given dimensions.
- Do not invent parts that are not drawn; do not drop drawn parts.
- Existing (dashed) piping: include only what is drawn, existing:true, estimated distances with "conf":"low".
- If a line connects to a pump, vessel, drum, exchanger or reactor, end the run with an "equip" step (or start with "equip"/"nozzle") so the equipment is placed in 3D.
- Answer: first a short Korean summary (3–5 lines), then exactly ONE \`\`\`json block containing the object. Nothing after it.`;

  /* ---------------- 경로표 → 3D 부품 ---------------- */
  /* 플랜지 종류(WN/SW/SO…)를 크기별로: R.fkU[크기](사용자가 고름) → R.fkBy[크기] (도면 BOM에서 읽음) → R.fk(사용자가 정한 이 도면 전체) → 관례(1-1/2" 이하 SW, 그 위 WN) */
  const FKW = { WN: 'wn', 'WELD NECK': 'wn', WELDNECK: 'wn', SW: 'sw', SOCKET: 'sw', SO: 'so', 'SLIP ON': 'so', SLIPON: 'so', LJ: 'lj', 'LAP JOINT': 'lj', THD: 'th', THREAD: 'th', SCRD: 'th', NPT: 'th' };
  function fkOf(R, n) { n = +n; { const u = R && R.fkU || {}, k0 = Object.keys(u).find(z => Math.abs(+z - n) < 0.01); if (k0) return u[k0]; } /* 사용자가 크기별로 고른 것 우선 */ const by = R && R.fkBy || {}; const k = Object.keys(by).find(z => Math.abs(+z - n) < 0.01); if (k) return by[k]; if (R && R.fk) return R.fk; return n <= 1.5 ? 'sw' : 'wn'; }
  function fkFromBom(bom) { const by = {}; ((bom && bom.rows) || []).forEach(x => { if (!/FLANGE/i.test(x.cat || '') || /BLIND|ORIFICE|SPECTACLE/i.test((x.cat || '') + ' ' + (x.desc || ''))) return; const d = ' ' + (x.desc || '').toUpperCase().replace(/[-_.,/]/g, ' ') + ' ';
      let k = null; for (const w of Object.keys(FKW)) if (new RegExp('\\s' + w + '\\s').test(d)) { k = FKW[w]; break; } if (k && x.size) by[+x.size] = k; }); return by; }
  const teeMh = (t, h) => { try { return (t.ce || 'bw') === 'bw' && +t.nps2 && +t.nps2 < +t.nps && P.teeM && P.teeM(t.nps, t.nps2) || h; } catch (e) { return h; } };
  /* 크기별 플랜지 종류 고르기 (검토·질문 끝·일괄 목록 어디서나 같은 단추): data-fks="그림번호|크기|종류" */
  const FKN = { wn: '웰드넥(WN)', sw: '소켓웰드(SW)', so: '슬립온(SO)' }, fkLab = n => ({ 0.5: '1/2"', 0.75: '3/4"', 1.25: '1-1/4"', 1.5: '1-1/2"', 2.5: '2-1/2"' })[+n] || (+n + '"');
  /* 3D에 플랜지가 들어가는 자리 (W === w 일 때): [{ri, si, nps, lab, ph, no, p}] — si −1 = 배관 시작 끝 */
  function fkLocs(w) { if (!w || W !== w) return []; let b = null; try { b = buildRoute(w.R, w.src); } catch (e) { return []; }
    return (b.fls || []).map(z => { const r = w.R.runs[z.ri]; if (!r) return null; const rn = w.R.runs.length > 1 ? (z.ri + 1) + '번 배관 ' : '';
      if (z.si < 0) { const s0 = r.start || {}, eq = !!(s0.equip || s0.nozzle); return Object.assign(z, { lab: rn + (eq ? '시작 (장치 노즐)' : '시작 끝'), ph: null, no: r.startFl && !eq ? 'start' : null, p: r._p0 }); }
      const st = r.steps[z.si]; if (!st) return null; const a = (z.ri + 1) + '-' + (z.si + 1), t = st.t;
      const lab = t === 'end' ? a + ' 배관 끝' : t === 'flange' ? a + ' 플랜지 이음' : t === 'valve' ? a + ' 밸브 양쪽' : t === 'equip' ? a + ' 장치 연결' : a;
      const ph = t === 'end' ? 'end' : t === 'flange' || t === 'valve' ? 'type' : null; return Object.assign(z, { lab, ph, no: ph ? 'q' : null, p: st._p }); }).filter(Boolean); }
  /* 크기별 종류 단추 + 그 크기 플랜지가 있는 자리(누르면 도면에서 보임) + '플랜지 아님' */
  function fkPickHtml(R, ns, bi, fl) { if (!R || !ns || !ns.length) return ''; const by = R.fkBy || {}, u = R.fkU || {}, B0 = bi == null ? '' : bi;
    return `<div class="fkp">${ns.map(n => { const cur = fkOf(R, n), src = Object.keys(u).some(z => Math.abs(+z - n) < 0.01) ? '직접 고름' : Object.keys(by).some(z => Math.abs(+z - n) < 0.01) ? '도면 BOM' : R.fk ? '직접 고름' : '관례';
      const L = (fl || []).map((z, k) => [z, k]).filter(([z]) => Math.abs(z.nps - n) < 0.01);
      return `<div class="fkr"><b>${fkLab(n)}</b>${Object.keys(FKN).map(k => `<button class="${cur === k ? 'on' : ''}" data-fks="${B0}|${n}|${k}">${FKN[k]}</button>`).join('')}<span class="mut">${src}</span></div>${L.length ? `<div class="fkw"><span class="mut">자리</span>${L.map(([z, k]) => `<span class="fkl"><button class="lnk" data-fkl="${B0}|${k}|go" title="도면에서 이 자리 보기">📍 ${E(z.lab)}</button>${z.no ? `<button class="fkn" data-fkl="${B0}|${k}|no" title="${z.no === 'start' ? '플랜지가 아니면 배관 시작 끝을 용접·기존 배관 연결로 바꿉니다' : '그 자리 질문을 열어 플랜지 대신 다른 것(기존 배관 연결·캡·밸브 종류 등)을 고릅니다'}">플랜지 아님${z.no === 'start' ? '' : ' ▸ 다른 것 고르기'}</button>` : ''}</span>`).join('')}</div>` : ''}`; }).join('')}</div>`; }
  /* 일괄 목록: 플랜지 종류 항목 다시 계산 (자리·종류가 바뀐 뒤) */
  function fkRefresh(it, done) { if (!it || !it.W) return; const w0 = W; W = it.W; let f2 = null; try { f2 = review(it.W).find(f => f.fkPick) || null; } catch (e) { } W = w0;
    const j = (it.flags || []).findIndex(f => f.fkPick); if (j < 0) return; if (!f2) { it.flags[j].done = true; it.flags[j].why = '플랜지 없음 (모두 "플랜지 아님"으로 바꿈)'; delete it.flags[j].fkPick; return; }
    Object.assign(it.flags[j], { why: f2.msg, fks: f2.fks, fls: f2.fls, lv: f2.lv }); if (done || f2.lv === 'info') it.flags[j].done = true; }
  function fkApply(R, n, k) { R.fkU = R.fkU || {}; Object.keys(R.fkU).forEach(z => { if (Math.abs(+z - n) < 0.01) delete R.fkU[z]; }); R.fkU[n] = k;
    R.runs.forEach(r => r.steps.forEach(st => { if (st.auto === 'fit') { st.okLen = false; delete st.auto; } })); /* 맞붙은 길이(규격)는 종류에 따라 다시: 소켓·슬립온이면 니플 */ }
  function buildRoute(R, src) {
    const out = [], errs = [], cnt = {}, fls = []; /* fls: 플랜지가 들어간 자리(구간) — 플랜지 종류 안내에 '어디'를 보여 주려고 */
    let id = 1, atS = null;
    const LN = R.line_no || '';
    const R1 = v => v.map(x => Math.round(x * 10) / 10);
    const add3 = (p, k, s) => { const d = P.DIR[k]; return [p[0] + d.x * s, p[1] + d.y * s, p[2] + d.z * s]; };
    const neg = k => P.keyOf(P.DIR[k].clone().negate());
    const perp = (a, b) => Math.abs(P.DIR[a].dot(P.DIR[b])) < 0.01;
    let base = {};
    const mk = (type, ex) => {
      const o = Object.assign({ id: id++, type, status: '미착수', note: '' }, JSON.parse(JSON.stringify(P.DEF[type])), { cls: +R.cls || 150 }, base, ex);
      if (ex.tag) o.tag = ex.tag; else { cnt[type] = (cnt[type] || 0) + 1; o.tag = P.T[type].p + '-' + String(cnt[type]).padStart(3, '0'); }
      if (['elbow', 'tee', 'cap', 'coupling'].includes(type) && o.ce == null) o.ce = [.5, .75, 1, 1.5, 2].includes(+o.nps) ? (R.ceBy && R.ceBy[+o.nps] || R.ce || 'sw') : 'bw'; // 2" 이하 이음 방식
      if (['valve', 'flange', 'tee', 'reducer', 'cap', 'coupling'].includes(type) && ex.len == null) o.len = P.dflen(o);
      if (o.pos) o.pos = R1(o.pos);
      if (src) o.src = src;
      if (type === 'flange' && atS && !fls.some(z => z.ri === atS.ri && z.si === atS.si && Math.abs(z.nps - +o.nps) < 0.01)) fls.push({ ri: atS.ri, si: atS.si, nps: +o.nps });
      out.push(o);
      return o;
    };
    const tees = {}, runs = {}, equips = {};
    /* 도면에서 찾은 서포트 기호 → 놓인 구간(앞 마디 ~ 이 마디)과 그 안의 비율. 구간 거리(mm) × 비율로 3D 위치를 정한다 */
    const supAt = {}, supPend = [];
    (R._sups || []).forEach(u => { let best = null; (R.runs || []).forEach((r, ri) => { let a = r._p0; (r.steps || []).forEach((st, si) => { const b = st._p; if (a && b) { const dx = b[0] - a[0], dy = b[1] - a[1], L2 = dx * dx + dy * dy; if (L2 > 4) { const t = ((u.p[0] - a[0]) * dx + (u.p[1] - a[1]) * dy) / L2, ds = Math.hypot(a[0] + dx * t - u.p[0], a[1] + dy * t - u.p[1]); if (t > 0.01 && t < 0.99 && ds < 4 && (!best || ds < best.ds)) best = { ri, si, t, ds }; } } if (b) a = b; }); }); if (best) (supAt[best.ri + ':' + best.si] = supAt[best.ri + ':' + best.si] || []).push({ t: best.t, k: u.k, mm: u.mm }); });
    const EQT = ['pump', 'vessel', 'reactor', 'drum', 'hx'];
    function placeEquip(q, J, out, npsHere, ri, si) {
      const kind = EQT.includes(q.kind) ? q.kind : 'vessel', tag = q.tag || (P.T[kind].p + '-?');
      const ovv = P.DIR[out], ang = Math.round(Math.atan2(-ovv.z, ovv.x) * 180 / Math.PI);
      let o = equips[tag], name;
      if (o) {
        name = q.nozzle || 'N' + ((o.nz || []).length + 1);
        const pt = P.ports(o).find(x => x.n === name);
        if (!pt || Math.hypot(pt.p[0] - J[0], pt.p[1] - J[1], pt.p[2] - J[2]) > 5) errs.push({ ri, si, msg: tag + ' 는 이미 배치됨: 두 번째 배관은 시작을 "장치 노즐에서"로 하세요' });
        return o;
      }
      const sv = base; base = { ln: '' };
      o = mk(kind, { pos: [0, 0, 0], tag });
      base = sv;
      if (kind === 'pump') {
        const dis = /^d/i.test(q.nozzle || '');
        name = dis ? 'DIS' : 'SUC';
        if (dis) { if (out !== '+Y') errs.push({ ri, si, msg: '펌프 토출(DIS)은 위(+Y)로만 연결할 수 있습니다' }); o.nps2 = npsHere; o.nps = +q.nps2 || npsHere; o.rot = +q.rot || 0; }
        else { if (Math.abs(ovv.y) > .5) errs.push({ ri, si, msg: '펌프 흡입(SUC)은 수평 방향이어야 합니다' }); o.nps = npsHere; o.nps2 = +q.nps2 || (P.SZ[Math.max(0, P.SZ.findIndex(z => z[0] == npsHere) - 1)] || [npsHere])[0]; o.rot = ang; }
      } else if (kind === 'vessel' || kind === 'reactor') {
        name = q.nozzle || 'N1';
        const z = { n: name, nps: npsHere, cls: +R.cls || 150, len: 250 };
        if (out === '+Y') z.k = 'A'; else if (out === '-Y') z.k = 'B'; else { z.k = 'radial'; z.a = Math.round(Math.atan2(ovv.z, ovv.x) * 180 / Math.PI); z.p = Math.round(o.h * 0.5); }
        o.nz = [z];
      } else {
        name = q.nozzle || 'N1';
        const z = { n: name, nps: npsHere, cls: +R.cls || 150, len: 250 };
        if (Math.abs(ovv.y) > .5) { z.k = 'radial'; z.a = ovv.y > 0 ? 0 : 180; z.p = 0; o.rot = 0; } else { z.k = 'A'; o.rot = ang; }
        o.nz = [z];
      }
      const pt = P.ports(o).find(x => x.n === name);
      o.pos = R1([J[0] - pt.p[0], J[1] - pt.p[1], J[2] - pt.p[2]]);
      if (q.note) o.note = q.note;
      equips[tag] = o;
      return o;
    }
    const runsIn = (R.runs || []).filter(r => r && Array.isArray(r.steps));

    function doRun(r, ri) {
      atS = { ri, si: -1 };
      const s = r.start || 'origin';
      let P0, cen, dir = r.dir, nps = +r.nps || +R.nps || 4;
      if (s === 'origin' || (s && s.xyz)) { P0 = (s && s.xyz) || [0, 1000, 0]; cen = P0; }
      else if (s.tee) { const t = tees[s.tee]; if (!t) return false; P0 = t.free; cen = t.center; dir = dir || t.freeDir; if (!r.nps) nps = t.freeNps; }
      else if (s.start_of) { const q = runs[s.start_of]; if (!q) return false; P0 = q.start; cen = P0; }
      else if (s.end_of) { const q = runs[s.end_of]; if (!q) return false; P0 = q.end; cen = P0; }
      else if (s.equip) { P0 = s.equip.xyz || [0, 1000, 0]; cen = P0; }
      else if (s.nozzle) { const o = equips[s.nozzle.tag]; if (!o) return false; const pt = P.ports(o).find(x => x.n === s.nozzle.n); if (!pt) { errs.push({ ri, si: -1, msg: s.nozzle.tag + ' 에 ' + s.nozzle.n + ' 노즐이 없음' }); return true; } P0 = pt.p.slice(); cen = P0; dir = P.keyOf(pt.d); if (!r.nps) nps = pt.nps; }
      else { errs.push({ ri, si: -1, msg: '시작 위치를 알 수 없음' }); return true; }
      if (!P.DIR[dir]) { errs.push({ ri, si: -1, msg: '시작 방향이 없음' }); return true; }
      base = { ln: r.line_no || LN };
      if (r.existing) base.ex = true;
      const st = { cen: (s && s.tee ? cen : P0).slice(), cur: P0.slice(), dir, nps }; // 티에서 갈라진 배관: 거리는 티 중심에서 잰다 (ISO 치수 관례)
      r._c0 = P0.slice(); r._d0 = dir; r._nps0 = nps; // 3D 위치 기록 (장 잇기·좌표 맞춤용)
      if (s.equip || s.nozzle) {
        if (s.equip) placeEquip(s.equip, P0, dir, nps, ri, -1);
        const f = mk('flange', { pos: R1(add3(P0, dir, P.HGx(+R.cls || 150, 'RF', nps))), axis: dir, nps, kind: fkOf(R, nps), face: 'RF' });
        st.cur = add3(f.pos, dir, f.len);
      } else if (r.startFl && !(r.startInlT && r.startInlT.length) && !r.startVTie) { // 시작 끝의 플랜지 (다른 장·장치와 맞대는 면)
        const f = mk('flange', { pos: R1(add3(P0, dir, P.HGx(+R.cls || 150, 'RF', nps))), axis: dir, nps, kind: fkOf(R, nps), face: 'RF', ext: !r.startBlind });
        st.cur = add3(f.pos, dir, f.len);
        if (r.startBlind) { const g = mk('flange', { pos: R1(add3(P0, dir, -P.HGx(+R.cls || 150, 'RF', nps))), axis: neg(dir), nps, kind: 'bl', face: 'RF' }); g.len = P.dflen(g); } // 시작 끝 블라인드
      }
      const pipeTo = (pt, si) => {
        const d = P.DIR[st.dir];
        const L = (pt[0] - st.cur[0]) * d.x + (pt[1] - st.cur[1]) * d.y + (pt[2] - st.cur[2]) * d.z;
        if (L < -1) errs.push({ ri, si, msg: '앞 부품과 ' + Math.round(-L) + 'mm 겹침 (거리를 늘리세요)' });
        if (L > 0.5) mk('pipe', { pos: st.cur, axis: st.dir, len: Math.round(L * 10) / 10, nps: st.nps });
      };
      const flangePair = (J, d, kind2) => {
        const pr = { nps: st.nps, kind: fkOf(R, st.nps), face: 'RF' }, h = P.HGx(+R.cls || 150, 'RF', st.nps);
        const f1 = mk('flange', Object.assign({ pos: [0, 0, 0], axis: neg(d) }, pr));
        f1.pos = R1(add3(J, d, -h));
        const back = add3(f1.pos, neg(d), f1.len);
        const f2 = kind2 === null ? null : mk('flange', Object.assign({ pos: R1(add3(J, d, h)), axis: d }, pr, kind2 ? { kind: kind2 } : {}));
        if (f2 && kind2) f2.len = P.dflen(f2);
        return { back, after: f2 ? add3(f2.pos, d, f2.len) : J };
      };
      /* 끝 너머 인라인 부품(스트레이너·스웨지 등): 바깥 면 F에서 안쪽으로 놓고, 배관이 닿을 안쪽 점·크기를 돌려줌. dOut = 바깥 방향, L = 안→밖 순서 */
      const layInl = (F, dOut, L, nIn, cut) => { /* cut: 스트레이너 면간을 이만큼 줄임 (치수에 맞추기) */
        const cls = +R.cls || 150, nOut = L.reduce((z, x) => x.t === 'reducer' ? +x.n2 : z, nIn), h = P.HGx(cls, 'RF', nOut);
        const f0 = mk('flange', { pos: R1(add3(F, dOut, -h)), axis: neg(dOut), nps: nOut, kind: fkOf(R, nOut), face: 'RF', ext: true });
        let cur = add3(f0.pos, neg(dOut), f0.len), cn = nOut;
        L.slice().reverse().forEach(x => {
          if (x.t === 'reducer') { const rd = mk('reducer', { pos: [0, 0, 0], axis: dOut, nps: +x.n1, nps2: +x.n2, rt: 'conc' }); rd.pos = R1(add3(cur, dOut, -rd.len)); if (x.note) rd.note = x.note; cur = rd.pos.slice(); cn = +x.n1; return; }
          const hh = P.HGx(cls, 'RF', cn), pr = { nps: cn, kind: fkOf(R, cn), face: 'RF' };
          const f2 = mk('flange', Object.assign({ pos: [0, 0, 0], axis: dOut }, pr)); f2.pos = R1(add3(cur, dOut, -f2.len));
          const c = x.t === 'strainer' ? mk('strainer', { pos: [0, 0, 0], axis: dOut, nps: cn, st: 'y', conn: 'flg', face: 'RF' }) : mk('valve', { pos: [0, 0, 0], axis: dOut, nps: cn, vt: x.vt || 'gate', conn: 'flg', face: 'RF' });
          c.len = P.dflen(c); if (cut && x.t === 'strainer') { c.len = Math.round((c.len - cut) * 10) / 10; cut = 0; } c.pos = R1(add3(f2.pos, dOut, -2 * hh - c.len)); if (x.note) c.note = x.note;
          const f1 = mk('flange', Object.assign({ pos: R1(add3(c.pos, dOut, -2 * hh)), axis: neg(dOut) }, pr));
          cur = add3(f1.pos, neg(dOut), f1.len);
        });
        return { cur, nps: cn };
      };
      if (r.startInlT && r.startInlT.length && !(s.equip || s.nozzle)) { /* 시작 끝 너머 인라인: 시작점 = 바깥 면 */
        const q = layInl(P0, neg(dir), r.startInlT, nps); st.cur = q.cur; st.nps = q.nps;
      }
      let ended = false;
      (r.steps || []).forEach((p, si) => {
        const n0 = out.length; atS = { ri, si };
        if (ended) { errs.push({ ri, si, msg: '끝 다음에 있는 항목은 무시됨' }); return; }
        const D = +p.d || 0, d = st.dir, C = add3(st.cen, d, D);
        p._c = C; p._din = d; p._nps = st.nps;
        (supAt[ri + ':' + si] || []).forEach(u => supPend.push({ pos: add3(st.cen, d, u.mm > 0 && u.mm < D ? u.mm : D * u.t), /* 도면 치수로 정한 서포트 자리(mm) 우선 */ axis: d, nps: st.nps, k: u.k, ln: base.ln }));
        switch (p.t) {
          case 'elbow': {
            if (!P.DIR[p.to]) { errs.push({ ri, si, msg: '꺾이는 방향이 없음' }); return; }
            const dt = P.DIR[d].dot(P.DIR[p.to]);
            let t;
            if (Math.abs(dt) < 0.01) t = mk('elbow', { pos: [0, 0, 0], axis: d, turn: p.to, nps: st.nps });
            else if (dt > 0.02 && dt < 0.999) { // 90°가 아닌 꺾임 (경사 배관) — 45°는 45° 엘보, 그 밖은 각도 맞춤 엘보
              const tv = P.DIR[p.to].clone().addScaledVector(P.DIR[d], -dt).normalize(), an = Math.acos(dt) * 180 / Math.PI;
              t = mk('elbow', Object.assign({ pos: [0, 0, 0], axis: d, turn: P.keyOf(tv), nps: st.nps }, Math.abs(an - 45) < 0.3 ? { kind: 'lr45' } : { kind: 'lr90', ang: Math.round(an * 10) / 10 }));
            } else { errs.push({ ri, si, msg: '꺾이는 각도가 90°보다 큼 (되돌아감)' }); return; }
            const e = P.eg(t), k = e.R * Math.tan(e.th / 2);
            t.pos = R1(add3(C, d, -k)); pipeTo(t.pos, si);
            st.cur = add3(C, p.to, k); st.cen = C; st.dir = p.to; break;
          }
          case 'flange': {
            const f = flangePair(C, d); pipeTo(f.back, si);
            st.cur = f.after; st.cen = C; break;
          }
          case 'valve': {
            const vt = p.vt || 'gate', conn = ['bw', 'sw', 'thd'].includes(p.conn) ? p.conn : 'flg'; /* 소구경 소켓웰드(SW)·나사(THD) 밸브도 */
            const vn = +p.vnps || st.nps; // 밸브가 배관보다 작을 수 있음 (예: 3/4" 배관에 1/2" 밸브)
            const ex = { pos: [0, 0, 0], axis: d, nps: vn, vt, conn, face: 'RF' };
            if (p.tag) ex.tag = p.tag;
            const v = mk('valve', ex);
            v.len = P.dflen(v);
            const wafer = ['butterfly', 'wcheck'].includes(vt);
            v.pos = R1(add3(C, d, -v.len / 2));
            if (conn === 'flg') {
              const h = P.HGx(+R.cls || 150, 'RF', vn), pr = { nps: vn, kind: fkOf(R, vn), face: 'RF' };
              const g = wafer ? 0 : h;
              const sTie = si === 0 && r.startVTie; /* 라인 시작이 이 밸브의 면: 블라인드면 밸브에 바로, 아니면 맞대는 플랜지는 기존 것 */
              if (sTie && r.startBlind) { const bl = mk('flange', Object.assign({ pos: R1(add3(v.pos, d, -g - h)), axis: neg(d) }, pr, { kind: 'bl' })); bl.len = P.dflen(bl); }
              else { const f1 = mk('flange', Object.assign({ pos: R1(add3(v.pos, d, -g - h)), axis: neg(d) }, pr, sTie ? { ex: true } : {}));
                if (!sTie) pipeTo(add3(f1.pos, neg(d), f1.len), si); }
              const nx = r.steps[si + 1], tie = nx && nx.t === 'end' && nx.vTie; /* 밸브 면이 라인 끝: 블라인드면 밸브에 바로 블라인드, 아니면 맞대는 플랜지는 기존(점선) 것 */
              if (tie && (nx.end || 'flange') === 'blind') { const bl = mk('flange', Object.assign({ pos: R1(add3(v.pos, d, v.len + g + h)), axis: d }, pr, { kind: 'bl' })); bl.len = P.dflen(bl); st.cur = add3(v.pos, d, v.len); }
              else { const f2 = mk('flange', Object.assign({ pos: R1(add3(v.pos, d, v.len + g + h)), axis: d }, pr, tie ? { ex: true } : {})); st.cur = add3(f2.pos, d, f2.len); }
            } else { pipeTo(v.pos, si); st.cur = add3(v.pos, d, v.len); }
            st.cen = C; break;
          }
          case 'tee': {
            const bd = p.branch;
            if (!DIRS.includes(bd) || !perp(d, bd)) { errs.push({ ri, si, msg: '분기 방향이 현재 방향과 직각이 아님' }); return; }
            const n2 = +p.nps2 || st.nps;
            if (p.olet) { /* 올렛(소콜렛·웰돌렛 등): 본관은 끊지 않고 지나가며, 가지는 올렛 출구에서 시작 */
              const o = mk('olet', { pos: C, axis: d, branch: bd, nps: st.nps, nps2: n2, kind: p.olet }); let fr = add3(C, bd, 60);
              try { const q = P.ports(o).find(x => x.n === '분기') || P.ports(o)[0]; if (q) fr = q.p.slice(); } catch (e) { }
              if (p.id) tees[p.id] = { center: C, free: fr, freeDir: bd, freeNps: n2, olet: true }; break; }
            const t = mk('tee', { pos: [0, 0, 0], axis: d, branch: bd, nps: st.nps, nps2: n2 });
            const h = t.len / 2; t.pos = R1(add3(C, d, -h)); pipeTo(t.pos, si);
            st.cur = add3(C, d, h); st.cen = C;
            const hm = teeMh(t, h); /* 레듀싱 티 가지 끝 = ASME B16.9 M */
            if (p.id) tees[p.id] = { center: C, free: add3(C, bd, hm), freeDir: bd, freeNps: n2 };
            break;
          }
          case 'tee_in': {
            const rd = p.run;
            if (!DIRS.includes(rd) || !perp(d, rd)) { errs.push({ ri, si, msg: '티 진행 방향이 현재 방향과 직각이 아님' }); return; }
            const nr = +p.nps_run || st.nps;
            const t = mk('tee', { pos: [0, 0, 0], axis: rd, branch: neg(d), nps: nr, nps2: st.nps });
            const h = t.len / 2; t.pos = R1(add3(C, rd, -h));
            pipeTo(add3(C, d, -teeMh(t, h)), si);
            st.cur = add3(C, rd, h); st.cen = C; st.dir = rd; st.nps = nr;
            if (p.id) tees[p.id] = { center: C, free: add3(C, rd, -h), freeDir: neg(rd), freeNps: nr };
            break;
          }
          case 'reducer': {
            const n2 = +p.nps2 || st.nps;
            const rd = mk('reducer', { pos: [0, 0, 0], axis: d, nps: st.nps, nps2: n2, rt: p.rt === 'ecc' ? 'fob' : 'conc' });
            rd.pos = R1(add3(C, d, -rd.len / 2)); pipeTo(rd.pos, si);
            const ep = P.ports(rd)[0].p, ax = add3(rd.pos, d, rd.len), sh = [ep[0] - ax[0], ep[1] - ax[1], ep[2] - ax[2]];
            st.cur = ep.slice(); st.cen = [C[0] + sh[0], C[1] + sh[1], C[2] + sh[2]]; st.nps = n2; break;
          }
          case 'inst': {
            pipeTo(C, si);
            mk('inst', { pos: C, axis: d, nps: st.nps, kind: p.kind || 'FT', tag: p.tag || ((p.kind || 'FT') + '-?') });
            st.cur = C; st.cen = C; ended = true; break;
          }
          case 'equip': {
            const h = P.HGx(+R.cls || 150, 'RF', st.nps);
            const f1 = mk('flange', { pos: R1(add3(C, d, -h)), axis: neg(d), nps: st.nps, kind: fkOf(R, st.nps), face: 'RF' });
            pipeTo(add3(f1.pos, neg(d), f1.len), si);
            placeEquip(p, C, neg(d), st.nps, ri, si);
            st.cur = C; st.cen = C; ended = true; break;
          }
          case 'end': {
            const en = p.end || 'open';
            if (p.vTie) { st.cur = C; st.cen = C; ended = true; break; } /* 앞 밸브의 면이 끝 (플랜지는 밸브 쪽에서 이미 놓음) */
            if (p.inlT && p.inlT.length && en !== 'blind' && en !== 'cap') {
              const dv = P.DIR[d], along = (u, v) => (u[0] - v[0]) * dv.x + (u[1] - v[1]) * dv.y + (u[2] - v[2]) * dv.z, sv = { n: out.length, id, cnt: Object.assign({}, cnt) };
              let q = layInl(C, d, p.inlT, st.nps), L = along(q.cur, st.cur);
              if (L < -1) { /* 규격 길이로 놓으니 치수보다 김 → 앞 부품(티·엘보)과 떨어지지 않게:
                  ① 스트레이너가 있으면 면간(제조사마다 다름, 표준 없음)을 줄여 치수에 맞춤 ② 그래도 안 되면 앞 부품에 붙이고 끝을 그만큼 밖으로 */
                const nm = p.inlT.map(x => x.t === 'strainer' ? '스트레이너' : x.t === 'reducer' ? '스웨지' : '밸브').join('·'), ov = -L;
                const sr = p.inlT.some(x => x.t === 'strainer') ? P.dflen(Object.assign({ type: 'strainer' }, JSON.parse(JSON.stringify(P.DEF.strainer)), { nps: q.nps, cls: +R.cls || 150, st: 'y', conn: 'flg', face: 'RF' })) : 0;
                out.length = sv.n; id = sv.id; Object.keys(cnt).forEach(k => delete cnt[k]); Object.assign(cnt, sv.cnt);
                if (sr && sr - ov >= 20) { /* 도면 치수가 우선 — 스트레이너 길이는 항상 줄여 맞춤 (현장도 스트레이너에 맞춰 배관 길이를 조절) */ q = layInl(C, d, p.inlT, st.nps, ov); errs.push({ ri, si, lv: 'info', msg: '끝 너머 ' + nm + ': 도면 치수 ' + D + 'mm 우선 — 스트레이너 면간을 ' + Math.round(sr) + ' → ' + Math.round(sr - ov) + ' mm로 맞춤' }); }
                else { q = layInl(add3(C, d, ov), d, p.inlT, st.nps); errs.push({ ri, si, msg: '끝 너머 부품(' + nm + ')을 규격 길이로 놓으니 치수 ' + D + 'mm보다 ' + Math.round(ov) + 'mm 깁니다 — 앞 부품에 붙이고 끝을 ' + Math.round(ov) + 'mm 밖으로 놓음, 실제 길이 확인' }); }
                L = along(q.cur, st.cur);
              }
              if (L >= -1) pipeTo(q.cur, si);
              st.cur = C; st.cen = C; ended = true; break; }
            if (en === 'blind' || en === 'flange') {
              const h = P.HGx(+R.cls || 150, 'RF', st.nps), pr = { nps: st.nps, kind: fkOf(R, st.nps), face: 'RF' };
              const f1 = mk('flange', Object.assign({ pos: R1(add3(C, d, -h)), axis: neg(d) }, pr, en === 'flange' ? { ext: true } : {}));
              pipeTo(add3(f1.pos, neg(d), f1.len), si);
              if (en === 'blind') { const b = mk('flange', Object.assign({ pos: R1(add3(C, d, h)), axis: d }, pr, { kind: 'bl' })); b.len = P.dflen(b); }
            } else {
              pipeTo(C, si);
              if (en === 'cap') mk('cap', Object.assign({ pos: C, axis: d, nps: st.nps }, [.5, .75, 1, 1.5, 2].includes(+st.nps) ? { ce: 'thd' } : {})) /* 소구경 캡 마감 = 나사 캡(벤트·드레인), 앞 니플은 POE */;
            }
            st.cur = C; st.cen = C; ended = true; break;
          }
          default: errs.push({ ri, si, msg: '알 수 없는 종류: ' + p.t });
        }
        if (p.note) out.slice(n0).filter(o => o.type !== 'pipe' && !EQT.includes(o.type)).forEach(o => { o.note = p.note; });
      });
      if (!ended) errs.push({ ri, si: -1, msg: '끝(end) 항목이 없어 마지막 부품에서 끝남' });
      runs[r.id || ('R' + (ri + 1))] = { start: P0, end: st.cur };
      return true;
    }
    let left = runsIn.map((r, i) => i), guard = 0;
    while (left.length && guard++ < 50) {
      const next = left.filter(i => !doRun(runsIn[i], i));
      if (next.length === left.length) break;
      left = next;
    }
    left.forEach(i => errs.push({ ri: i, si: -1, msg: '시작점(티/다른 라인)을 찾지 못해 만들지 못함' }));
    /* 서포트: 그 자리를 지나는 직관에 붙임 (직관 위가 아니면 놓지 않음) */
    supPend.forEach(u => { const pp = out.find(o => o.type === 'pipe' && (() => { const a = P.DIR[o.axis]; if (!a || Math.abs(a.dot(P.DIR[u.axis])) < 0.99) return false; const v = [u.pos[0] - o.pos[0], u.pos[1] - o.pos[1], u.pos[2] - o.pos[2]], t = v[0] * a.x + v[1] * a.y + v[2] * a.z, off = Math.hypot(v[0] - a.x * t, v[1] - a.y * t, v[2] - a.z * t); return off < 2 && t > -1 && t < +o.len + 1; })());
      if (!pp) return; base = { ln: u.ln || pp.ln || LN }; const sp = mk('support', { pos: u.pos, axis: pp.axis, nps: pp.nps, sk: u.k || 'shoe', h: 100 }); sp.host = pp.id; });
    if (supPend.length) errs.push({ lv: 'info', msg: '도면의 서포트 기호 ' + supPend.length + '개를 배관에 놓았습니다 (종류는 기호 모양으로 추정)' });
    const dm = { title: R.title || '', nt: (R.notes || []).join(' ') };
    return { name: R.title || R.line_no || 'ISO 변환 모델', ln: LN, objs: out, cnt, dm, fls, errs: errs.filter(e => e.lv !== 'info'), notes: errs.filter(e => e.lv === 'info') };
  }

  /* ---------------- 도면 이미지 준비 (전체 1장 + 4등분 확대 4장) ---------------- */
  async function pageCanvas(f, width) {
    const cv = document.createElement('canvas');
    if (f.type.startsWith('image/')) {
      const im = new Image(), u = URL.createObjectURL(f.blob);
      await new Promise((a, b) => { im.onload = a; im.onerror = b; im.src = u; });
      cv.width = Math.round(im.width * Math.min(2, width / im.width));
      cv.height = Math.round(im.height * cv.width / im.width);
      const g = cv.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, cv.width, cv.height); g.drawImage(im, 0, 0, cv.width, cv.height);
      URL.revokeObjectURL(u);
    } else {
      const L = await P.pdfLib(), pdf = await L.getDocument({ data: new Uint8Array(await f.blob.arrayBuffer()) }).promise;
      const pg = await pdf.getPage(1), v0 = pg.getViewport({ scale: 1 }), v = pg.getViewport({ scale: width / v0.width });
      cv.width = Math.round(v.width); cv.height = Math.round(v.height);
      const g = cv.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, cv.width, cv.height);
      await pg.render({ canvasContext: g, viewport: v }).promise;
    }
    return cv;
  }
  function crop(src, x, y, w, h, maxEdge) {
    const k = Math.min(1, maxEdge / Math.max(w, h)), c = document.createElement('canvas');
    c.width = Math.round(w * k); c.height = Math.round(h * k);
    const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height);
    g.drawImage(src, x, y, w, h, 0, 0, c.width, c.height);
    return c.toDataURL('image/png').split(',')[1];
  }
  async function tiles(f) {
    const big = await pageCanvas(f, 5152), W = big.width, H = big.height, tw = Math.round(W * 0.54), th = Math.round(H * 0.54);
    const out = [crop(big, 0, 0, W, H, 2576)];
    [[0, 0], [W - tw, 0], [0, H - th], [W - tw, H - th]].forEach(([x, y]) => out.push(crop(big, x, y, tw, th, 2576)));
    return out;
  }

  /* ---------------- AI 호출 ---------------- */
  async function aiRead(f, say) {
    const c = cfg();
    if (!c.key) throw new Error('NOKEY');
    say('도면 이미지를 준비하는 중…');
    const imgs = await tiles(f);
    say('AI가 도면을 읽는 중… (보통 1~3분 걸립니다)');
    const content = [{ type: 'text', text: '이미지 1: 도면 전체. 이미지 2~5: 같은 도면을 4등분해 확대한 것 (왼쪽 위, 오른쪽 위, 왼쪽 아래, 오른쪽 아래 순서, 서로 조금씩 겹침). 작은 치수 글자는 확대 이미지에서 읽으세요.' }]
      .concat(imgs.map(b => ({ type: 'image', source: { type: 'base64', media_type: 'image/png', data: b } })))
      .concat([{ type: 'text', text: '이 ISO 도면을 규칙에 맞는 JSON 경로표로 변환해 주세요. 파일명: ' + f.name }]);
    const res = await fetch(API, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-api-key': c.key, 'anthropic-version': '2023-06-01', 'anthropic-dangerous-direct-browser-access': 'true' },
      body: JSON.stringify({ model: c.model || MODELS[0][0], max_tokens: 32000, system: SYS, messages: [{ role: 'user', content }] })
    });
    const txt0 = await res.text();
    if (!res.ok) {
      let m = txt0; try { m = JSON.parse(txt0).error.message; } catch (e) {}
      throw new Error('API 오류 ' + res.status + ': ' + m);
    }
    const j = JSON.parse(txt0);
    const txt = (j.content || []).filter(b => b.type === 'text').map(b => b.text).join('\n');
    const m = txt.match(/```json\s*([\s\S]*?)```/) || txt.match(/(\{[\s\S]*\})\s*$/);
    if (!m) throw new Error('AI 응답에서 경로표(JSON)를 찾지 못했습니다.');
    const route = JSON.parse(m[1]);
    route.summary = txt.split('```')[0].trim();
    route.usage = j.usage || null;
    route.model = j.model || c.model;
    return route;
  }

  /* ---------------- 화면: AI 설정 ---------------- */
  function settings() {
    const c = cfg();
    P.ov('AI 설정 (도면 자동 판독)', `<div style="max-width:640px">
<p>ISO 도면을 자동으로 읽으려면 Anthropic API 키가 필요합니다. 키는 <b>이 기기의 이 브라우저에만</b> 저장되고, 도면 이미지는 판독할 때만 Anthropic API로 직접 전송됩니다. 사용량만큼 요금이 나옵니다 (도면 1장 대략 수백 원 수준, 모델에 따라 다름).</p>
<p class="mut">키 발급: console.anthropic.com → API Keys. 회사 도면을 외부 AI 서비스로 보내도 되는지 사내 규정을 먼저 확인하세요.</p>
<div class="f"><label>API 키</label><input id="aik" type="password" autocomplete="off" placeholder="sk-ant-..." value="${E(c.key || '')}" style="width:100%"></div>
<div class="f"><label>모델</label><select id="aim">${MODELS.map(([k, l]) => `<option value="${k}"${(c.model || MODELS[0][0]) === k ? ' selected' : ''}>${l}</option>`).join('')}</select></div>
<div class="row"><button class="pri" id="aisv">저장</button><button id="aidel">키 지우기</button><button data-att="back">← 첨부 목록</button></div><div id="aims" class="mut"></div></div>`);
    $('iso3').hidden = true; $('isop').hidden = true;
    $('aisv').onclick = () => { setCfg({ key: $('aik').value.trim(), model: $('aim').value }); $('aims').textContent = '저장했습니다.'; };
    $('aidel').onclick = () => { setCfg({ model: $('aim').value }); $('aik').value = ''; $('aims').textContent = '키를 지웠습니다.'; };
  }

  /* ---------------- 화면: 변환 진행 ---------------- */
  let busy = false;
  async function convert(fid) {
    if (busy) return;
    const f = (await P.fAll()).find(x => x.id === fid);
    if (!f) return;
    if (!cfg().key) { settings(); $('aims').textContent = '먼저 API 키를 저장해 주세요.'; return; }
    P.ov('AI 판독 — ' + f.name, `<div class="row"><b id="aist">준비 중…</b></div><p class="mut">창을 닫지 마세요. 판독이 끝나면 확인표가 열립니다.</p>`);
    $('iso3').hidden = true; $('isop').hidden = true;
    busy = true;
    try {
      const route = await aiRead(f, t => { const el = $('aist'); if (el) el.textContent = t; });
      f.route = route; f.routeAt = Date.now();
      await P.fPut(f);
      P.lg('AI 도면 판독: ' + f.name + ' (' + (route.runs || []).length + '개 구간)');
      table(fid);
    } catch (e) {
      const msg = e.message === 'NOKEY' ? 'API 키가 없습니다.' : e.message;
      P.ov('AI 판독 실패 — ' + f.name, `<p>${E(msg)}</p><p class="mut">네트워크, API 키, 사용량 한도를 확인해 주세요. 확인표에 직접 입력해서 만들 수도 있습니다.</p><div class="row"><button data-att="back">← 첨부 목록</button><button id="tryman">이 도면으로 빈 확인표 열기</button></div>`);
      $('iso3').hidden = true; $('isop').hidden = true;
      const b = $('tryman'); if (b) b.onclick = () => { f.route = blank(); P.fPut(f).then(() => table(fid)); };
    } finally { busy = false; }
  }

  /* ---------------- 화면: 확인표 ---------------- */
  const blank = () => ({ line_no: '', title: '', nps: 4, cls: 150, notes: [], runs: [{ id: 'R1', start: 'origin', dir: '+Y', nps: 4, existing: false, steps: [{ t: 'end', d: 1000, end: 'open' }] }] });
  let T = null; // {fid, f, R}
  const opt = (arr, v) => arr.map(a => { const [k, l] = Array.isArray(a) ? a : [a, a]; return `<option value="${E(k)}"${String(k) === String(v) ? ' selected' : ''}>${E(l)}</option>`; }).join('');
  const startVal = s => !s || s === 'origin' ? 'origin' : s.equip ? 'equip' : s.nozzle ? 'nozzle:' + s.nozzle.tag : s.tee ? 'tee:' + s.tee : s.start_of ? 'start_of:' + s.start_of : s.end_of ? 'end_of:' + s.end_of : 'origin';
  const parseStart = (v, old) => { if (v === 'origin') return 'origin'; if (v === 'equip') return { equip: (old && old.equip) || { kind: 'vessel', tag: 'V-001', nozzle: 'N1' } }; const [k, x] = v.split(':'); if (k === 'nozzle') return { nozzle: { tag: x, n: (old && old.nozzle && old.nozzle.n) || 'DIS' } }; return { [k]: x }; };

  function rowHtml(ri, si, p, err) {
    const t = p.t, c = (k, html) => `<td>${html}</td>`, inp = (k, v, w) => `<input data-s="${ri}.${si}.${k}" value="${E(v == null ? '' : v)}" style="width:${w || 70}px">`;
    const sel = (k, arr, v) => `<select data-s="${ri}.${si}.${k}">${opt(arr, v)}</select>`;
    let extra = '';
    if (t === 'elbow') extra = '새 방향 ' + sel('to', DIRS.map(d => [d, DIRL[d]]), p.to);
    else if (t === 'valve') extra = sel('vt', Object.entries(P.VT), p.vt || 'gate') + ' ' + sel('conn', [['flg', '플랜지'], ['bw', '용접/소구경']], p.conn || 'flg') + ' 태그 ' + inp('tag', p.tag, 80);
    else if (t === 'tee') extra = 'ID ' + inp('id', p.id, 40) + ' 분기 ' + sel('branch', DIRS.map(d => [d, DIRL[d]]), p.branch) + ' 분기 사이즈 ' + sel('nps2', SIZES.map(v => [v, nf(v)]), p.nps2);
    else if (t === 'tee_in') extra = 'ID ' + inp('id', p.id, 40) + ' 진행 ' + sel('run', DIRS.map(d => [d, DIRL[d]]), p.run) + ' 주관 사이즈 ' + sel('nps_run', SIZES.map(v => [v, nf(v)]), p.nps_run);
    else if (t === 'reducer') extra = sel('rt', [['conc', '동심(CONC)'], ['ecc', '편심(ECC)']], p.rt || 'conc') + ' → ' + sel('nps2', SIZES.map(v => [v, nf(v)]), p.nps2);
    else if (t === 'inst') extra = sel('kind', P.IK, p.kind || 'FT') + ' 태그 ' + inp('tag', p.tag, 90);
    else if (t === 'end') extra = sel('end', ENDS, p.end || 'open');
    else if (t === 'equip') extra = sel('kind', EQK, p.kind || 'pump') + ' 태그 ' + inp('tag', p.tag, 80) + ' 노즐 ' + inp('nozzle', p.nozzle || (p.kind === 'pump' || !p.kind ? 'SUC' : 'N1'), 50) + (p.kind === 'pump' || !p.kind ? ' 다른 노즐 ' + sel('nps2', [['', '(자동)']].concat(SIZES.map(v => [v, nf(v)])), p.nps2 || '') : '');
    return `<tr class="${p.conf === 'low' ? 'low' : ''}${err ? ' err' : ''}"><td>${si + 1}</td>${c('t', sel('t', Object.entries(STEP), t))}${c('d', inp('d', p.d, 64))}<td>${extra}</td>${c('note', inp('note', p.note, 140))}<td class="nw"><button data-tr="up" data-ri="${ri}" data-si="${si}" title="위로">↑</button><button data-tr="dn" data-ri="${ri}" data-si="${si}" title="아래로">↓</button><button data-tr="ins" data-ri="${ri}" data-si="${si}" title="아래에 추가">＋</button><button data-tr="del" data-ri="${ri}" data-si="${si}" title="삭제">✕</button></td></tr>${err ? `<tr class="err"><td></td><td colspan="5">⚠ ${E(err)}</td></tr>` : ''}`;
  }

  function render(errs) {
    const ob = $('isoback'); if (ob) ob.remove();
    const R = T.R, em = {};
    if (!Array.isArray(R.runs)) R.runs = [];
    R.runs.forEach(r => { if (!Array.isArray(r.steps)) r.steps = []; });
    (errs || []).forEach(e => { em[e.ri + '.' + e.si] = (em[e.ri + '.' + e.si] ? em[e.ri + '.' + e.si] + ' / ' : '') + e.msg; });
    const teeIds = [], runIds = R.runs.map(r => r.id);
    const eqTags = [];
    R.runs.forEach(r => { if (r.start && r.start.equip && r.start.equip.tag) eqTags.push(r.start.equip.tag); r.steps.forEach(p => { if ((p.t === 'tee' || p.t === 'tee_in') && p.id) teeIds.push(p.id); if (p.t === 'equip' && p.tag && !eqTags.includes(p.tag)) eqTags.push(p.tag); }); });
    const startOpts = [['origin', '원점 (첫 구간)'], ['equip', '장치에서 시작 (첫 구간)']].concat(eqTags.map(t => ['nozzle:' + t, t + ' 노즐에서'])).concat(teeIds.map(i => ['tee:' + i, '티 ' + i + ' 에서'])).concat(runIds.flatMap(i => [['start_of:' + i, i + ' 시작점에서 (반대 방향)'], ['end_of:' + i, i + ' 끝점에서']]));
    const lowN = R.runs.reduce((a, r) => a + r.steps.filter(p => p.conf === 'low').length, 0);
    const h = `
  <div class="row"><button data-att="back">← 첨부 목록</button><span style="flex:1"></span><button data-tr="build" class="pri">3D에 반영</button><button data-tr="iso">ISO 보기</button><button data-tr="show">3D에서 보기</button></div>
  <div id="tbmsg" class="mut"></div>
  ${R.summary ? `<details open><summary>AI 판독 요약${R.model ? ' (' + E(R.model) + ')' : ''}</summary><div class="mut" style="white-space:pre-wrap">${E(R.summary)}</div></details>` : ''}
  ${(R.notes || []).length ? `<div class="notes"><b>확인이 필요한 부분</b><ul>${R.notes.map(n => `<li>${E(n)}</li>`).join('')}</ul></div>` : ''}
  ${lowN ? `<div class="mut">노란 줄 ${lowN}개는 추정값(AI 판독·자동 추출·클릭 어림)입니다. 도면 치수와 비교해 고쳐 주세요.</div>` : ''}
  <div class="row tbh"><label>라인 번호 <input data-h="line_no" value="${E(R.line_no || '')}" style="width:220px"></label><label>제목 <input data-h="title" value="${E(R.title || '')}" style="width:220px"></label><label>기본 사이즈 <select data-h="nps">${opt(SIZES.map(v => [v, nf(v)]), R.nps || 4)}</select></label><label>Class <select data-h="cls">${opt([150, 300, 400, 600, 900, 1500, 2500], R.cls || 150)}</select></label></div>
  ${R.runs.map((r, ri) => `<div class="run${r.existing ? ' exr' : ''}">
   <div class="row"><b>${E(r.id || 'R' + (ri + 1))}</b>
    <label>시작 <select data-r="${ri}.start">${opt(startOpts, startVal(r.start))}</select></label>${r.start && r.start.equip ? `<label>장치 <select data-r="${ri}.start.kind">${opt(EQK, r.start.equip.kind)}</select></label><label>태그 <input data-r="${ri}.start.tag" value="${E(r.start.equip.tag || '')}" style="width:80px"></label><label>노즐 <input data-r="${ri}.start.nozzle" value="${E(r.start.equip.nozzle || '')}" style="width:50px"></label>` : ''}${r.start && r.start.nozzle ? `<label>노즐 <input data-r="${ri}.start.n" value="${E(r.start.nozzle.n || '')}" style="width:50px"></label>` : ''}
    <label>방향 <select data-r="${ri}.dir">${opt([['', '(티 방향 따름)']].concat(DIRS.map(d => [d, DIRL[d]])), r.dir || '')}</select></label>
    <label>사이즈 <select data-r="${ri}.nps">${opt([['', '(이어받음)']].concat(SIZES.map(v => [v, nf(v)])), r.nps || '')}</select></label>
    <label><input type="checkbox" data-r="${ri}.existing"${r.existing ? ' checked' : ''}> 기존 배관</label>
    <label>라인번호 <input data-r="${ri}.line_no" value="${E(r.line_no || '')}" placeholder="(위와 같음)" style="width:170px"></label>
    <span style="flex:1"></span><button data-tr="rdel" data-ri="${ri}">구간 삭제</button></div>
   ${em[ri + '.-1'] ? `<div class="errm">⚠ ${E(em[ri + '.-1'])}</div>` : ''}
   <table class="tbt"><tr><th>#</th><th>종류</th><th>거리 mm</th><th>내용</th><th>메모</th><th></th></tr>
   ${r.steps.map((p, si) => rowHtml(ri, si, p, em[ri + '.' + si])).join('')}</table>
   <div class="row"><button data-tr="add" data-ri="${ri}">＋ 항목 추가</button></div></div>`).join('')}
  <div class="row"><button data-tr="radd">＋ 구간(Run) 추가</button></div>
  <details><summary>거리 입력 규칙</summary><div class="mut">각 항목의 거리는 <b>바로 앞 기준점</b>(구간 시작점, 앞 엘보 꺾이는 점, 플랜지 조인트 중심, 티 중심, 밸브 중심, 레듀서 중심)부터 잰 값입니다. 도면 치수를 그대로 넣으면 됩니다. 방향은 도면 화면 기준: 왼쪽 위 = -X, 오른쪽 아래 = +X, 오른쪽 위 = -Z, 왼쪽 아래 = +Z, 위 = +Y, 아래 = -Y.</div></details>`;
    const key = T.src;
    if (!$('tbr') || T.shown !== key || !document.getElementById('iso') || document.getElementById('iso').hidden) {
      const tools = [['start', '① 시작점'], ['elbow', '꺾임'], ['flange', '플랜지'], ['valve', '밸브'], ['tee', '티'], ['reducer', '레듀서'], ['inst', '계기'], ['equip', '장치'], ['end', '끝']];
      const left = T.f ? `<div class="tbimg">
  <div class="row tbtools">${T.f.type === 'application/pdf' ? '<button data-tr="auto" class="pri">선 자동 추출</button>' : ''}${tools.map(([k, l]) => `<button data-tool="${k}"${T.tool === k ? ' class="on"' : ''}>${l}</button>`).join('')}<select id="tbvt">${opt(Object.entries(P.VT), T.vt || 'gate')}</select><button data-tr="undo">↶ 취소</button><button data-tr="zoom">확대/축소</button></div>
  <div class="mut" id="tbhint"></div>
  <div class="tbcv"><div class="cvw"><canvas id="tbcv"></canvas><canvas id="tbov"></canvas><div id="tbin" hidden><input type="number" id="tbinv" step="10"><span class="mut">mm · Enter</span></div></div></div></div>`
        : `<div class="tbimg"><p class="mut">직접 입력 모드입니다. 도면 위에서 클릭으로 그리려면 "ISO 첨부"에서 도면을 올린 뒤 그 도면의 "확인표 열기"를 쓰세요.</p></div>`;
      P.ov('확인표 — ' + (T.f ? T.f.name : '직접 입력'), `<div class="tbw">${left}<div class="tbr" id="tbr"></div></div>`);
      $('iso3').hidden = true; $('isop').hidden = true;
      T.shown = key;
      $('tbr').innerHTML = h;
      if (T.f) { drawRef(); bindTrace(); }
    } else $('tbr').innerHTML = h;
    hint(); drawOv();
    if (T.lastMsg && $('tbmsg')) $('tbmsg').textContent = T.lastMsg;
  }
  let zoomBig = false;
  async function drawRef() {
    const cv = $('tbcv'); if (!cv || !T.f) return;
    const w = zoomBig ? 2600 : 1500;
    cv.parentElement.style.width = zoomBig ? w + 'px' : '100%';
    await P.drawFile(T.f, cv, w);
    if (!T.pageW) T.pageW = T.f.type === 'application/pdf' ? await pdfPageW(T.f) : cv.width;
    const ov = $('tbov'); if (ov) { ov.width = cv.width; ov.height = cv.height; }
    drawOv();
  }
  async function pdfPageW(f) { try { const L = await P.pdfLib(), d = await L.getDocument({ data: new Uint8Array(await f.blob.arrayBuffer()) }).promise, pg = await d.getPage(1); return pg.getViewport({ scale: 1 }).width; } catch (e) { return 842; } }

  /* ---------------- 도면 위 클릭으로 따라 그리기 ---------------- */
  const SCR = { '+X': [0.866, 0.5], '-X': [-0.866, -0.5], '+Z': [-0.866, 0.5], '-Z': [0.866, -0.5], '+Y': [0, -1], '-Y': [0, 1] };
  const TOOLHINT = {
    start: '배관이 시작하는 점(기존 배관 연결점, 장치 노즐 등)을 클릭하세요. 티 위를 클릭하면 그 티에서 분기가 시작됩니다.',
    elbow: '꺾이는 점(엘보 모서리)을 클릭하세요. 방향은 자동으로 정해집니다.', flange: '플랜지 기호 위치를 클릭하세요.', valve: '밸브 중심을 클릭하세요. 종류는 옆 목록에서 고릅니다.',
    tee: '티(분기점)를 클릭하세요. 분기는 나중에 "① 시작점"으로 이 티를 클릭해 그립니다.', reducer: '레듀서 중심을 클릭하세요.', inst: '계기 위치(구간 끝)를 클릭하세요.', equip: '장치 노즐(구간 끝)을 클릭하세요.', end: '배관이 끝나는 점을 클릭하세요.'
  };
  function hint() {
    const el = $('tbhint'); if (!el) return;
    const r = T.R.runs[T.cur];
    el.textContent = T.tool ? (TOOLHINT[T.tool] + (T.tool !== 'start' && !(r && r._p0) ? ' — 먼저 "① 시작점"을 찍으세요.' : '')) : (T.f && T.f.type === 'application/pdf' ? '"선 자동 추출"로 표를 채우거나, 도구를 고른 뒤 도면을 클릭해 배관을 따라 그리세요. 클릭할 때마다 치수 입력칸이 뜹니다.' : '도구를 고른 뒤 도면을 클릭해 배관을 따라 그리세요. 클릭할 때마다 치수 입력칸이 뜹니다.');
  }
  const unit = () => (T.pageW || 842) / 842;              // 도면 단위 보정(이미지일 때)
  const toPage = (cv, e) => { const b = cv.getBoundingClientRect(), k = (T.pageW || cv.width) / cv.width; return [(e.clientX - b.left) * cv.width / b.width * k, (e.clientY - b.top) * cv.height / b.height * k]; };
  const pdist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
  function runDirAt(r) { let d = r.dir || ''; (r.steps || []).forEach(p => { if (p.t === 'elbow' && p.to) d = p.to; if (p.t === 'tee_in' && p.run) d = p.run; }); return d; }
  function lastPt(r) { for (let i = r.steps.length - 1; i >= 0; i--) if (r.steps[i]._p) return r.steps[i]._p; return r._p0; }
  function nearestDir(v) { let best = null, bv = -2; const L = Math.hypot(v[0], v[1]) || 1; Object.entries(SCR).forEach(([k, a]) => { const d = (v[0] * a[0] + v[1] * a[1]) / L; if (d > bv) { bv = d; best = k; } }); return best; }
  function snapPt(p) {
    const tol = 7 * unit(); let best = null, bd = tol;
    const cand = (T.ext ? T.ext.snaps : []).concat(T.R.runs.flatMap(r => [r._p0].concat(r.steps.map(s => s._p))).filter(Boolean));
    cand.forEach(q => { const d = pdist(p, q); if (d < bd) { bd = d; best = q; } });
    return best ? best.slice() : p;
  }
  function bindTrace() {
    const ov = $('tbov'); if (!ov) return;
    ov.onclick = e => traceClick(toPage(ov, e));
    const inp = $('tbinv');
    inp.onkeydown = e => { if (e.key === 'Enter') { setD(inp.value); } else if (e.key === 'Escape') { $('tbin').hidden = true; } };
    $('tbvt').onchange = e => { T.vt = e.target.value; };
  }
  function setD(v) {
    const b = $('tbin'); b.hidden = true;
    const st = T.pending; T.pending = null;
    if (st && v !== '' && +v > 0) { st.d = +v; delete st.conf; delete st.est; }
    persist(); render(T.lastErrs);
  }
  function traceClick(p0) {
    const R = T.R, tool = T.tool;
    if (!tool) { msg('위쪽 도구 버튼을 먼저 고르세요.'); return; }
    let p = snapPt(p0);
    if (tool === 'start') {
      const teeHit = R.runs.flatMap(r => r.steps.filter(s => (s.t === 'tee' || s.t === 'tee_in') && s._p && s.id)).find(s => pdist(s._p, p) < 8 * unit());
      let ri = R.runs.findIndex(r => !r.steps.length && !r._p0);
      if (ri < 0) { if (R.runs.length === 1 && !R.runs[0]._p0 && R.runs[0].steps.length <= 1 && R.runs[0].steps.every(s => !s._p)) { R.runs[0].steps = []; ri = 0; } else { let n = R.runs.length + 1; while (R.runs.some(r => r.id === 'R' + n)) n++; R.runs.push({ id: 'R' + n, steps: [] }); ri = R.runs.length - 1; } }
      const r = R.runs[ri];
      r._p0 = teeHit ? teeHit._p.slice() : p; r.start = teeHit ? { tee: teeHit.id } : (R.runs.some((x, i) => i !== ri && (x.start === 'origin' || !x.start) && x._p0) ? 'origin' : 'origin');
      if (teeHit) delete r.dir;
      T.cur = ri; T.tool = 'elbow';
      msg(teeHit ? '티 ' + teeHit.id + ' 에서 분기를 시작합니다. 이어서 다음 점을 클릭하세요.' : '시작점을 찍었습니다. 이어서 꺾이는 점·플랜지·밸브 등을 차례로 클릭하세요.');
      persist(); render(T.lastErrs); return;
    }
    const r = R.runs[T.cur];
    if (!r || !r._p0) { msg('먼저 "① 시작점"을 찍으세요.'); return; }
    const last = lastPt(r), v = [p[0] - last[0], p[1] - last[1]];
    if (Math.hypot(v[0], v[1]) < 2 * unit()) { msg('앞 점과 너무 가깝습니다.'); return; }
    const dir = nearestDir(v), a = SCR[dir], L = v[0] * a[0] + v[1] * a[1];
    if (p === p0 || pdist(p, p0) > 0.01) {} // snapped point kept
    const onAxis = [last[0] + a[0] * L, last[1] + a[1] * L];
    if (pdist(onAxis, p) > 4 * unit()) p = onAxis; // 축에서 벗어난 클릭은 축 위로
    let cur = runDirAt(r);
    const lastStep = r.steps[r.steps.length - 1];
    if (lastStep && lastStep.t === 'elbow' && !lastStep.to) {
      if (Math.abs(SCR[cur] ? (SCR[cur][0] * a[0] + SCR[cur][1] * a[1]) : 0) > 0.9) { msg('엘보 다음은 방향이 꺾여야 합니다. 다른 방향의 점을 클릭하세요.'); return; }
      lastStep.to = dir; cur = dir;
    }
    if (!r.steps.length && !cur) {
      r.dir = dir; cur = dir;
      if (r.start && r.start.tee) { const ts = R.runs.flatMap(x => x.steps).find(s => s.id === r.start.tee); if (ts && ts.t === 'tee' && !ts.branch) ts.branch = dir; }
    } else if (!r.steps.length && r.dir !== dir && !(r.start && r.start.tee)) { r.dir = dir; cur = dir; }
    if (cur && dir !== cur) { msg('진행 방향(' + DIRL[cur] + ')과 다른 방향입니다. 방향이 바뀌는 곳은 "꺾임" 도구로 먼저 찍으세요.'); return; }
    const est = Math.max(10, Math.round(Math.abs(L) * 50 / unit() / 10) * 10);
    const nps = +r.nps || +R.nps || 4;
    const st = { t: tool, d: est, conf: 'low', est: true, _p: p };
    if (tool === 'valve') Object.assign(st, { vt: T.vt || 'gate', conn: 'flg' });
    if (tool === 'tee') { let n = 1; const ids = R.runs.flatMap(x => x.steps.map(s => s.id)).filter(Boolean); while (ids.includes('T' + n)) n++; Object.assign(st, { id: 'T' + n, branch: '', nps2: nps }); }
    if (tool === 'reducer') { const i = SIZES.indexOf(nps); Object.assign(st, { nps2: SIZES[Math.max(0, i - 1)], rt: 'conc' }); }
    if (tool === 'end') st.end = 'open';
    if (tool === 'inst') Object.assign(st, { kind: 'FT', tag: 'FT-?' });
    if (tool === 'equip') Object.assign(st, { kind: 'pump', tag: 'P-?', nozzle: 'SUC' });
    r.steps.push(st);
    if (tool === 'end' || tool === 'inst' || tool === 'equip') T.tool = 'start';
    T.pending = st;
    persist(); render(T.lastErrs);
    // 치수 입력칸
    const ov = $('tbov'), box = $('tbin'), inp = $('tbinv');
    if (ov && box) { const k = ov.getBoundingClientRect().width / ((T.pageW || ov.width)); box.style.left = (p[0] * k + 8) + 'px'; box.style.top = (p[1] * k - 14) + 'px'; box.hidden = false; inp.value = est; inp.select(); inp.focus(); }
    msg(STEP[tool] + ' 추가: 도면 치수를 입력하고 Enter (어림값 ' + est + 'mm). Esc는 어림값 유지.');
  }
  function drawOv() {
    const ov = $('tbov'); if (!ov || !ov.width) return;
    const g = ov.getContext('2d'), k = ov.width / (T.pageW || ov.width);
    g.clearRect(0, 0, ov.width, ov.height);
    const X = p => [p[0] * k, p[1] * k];
    if (T.ext) { g.strokeStyle = 'rgba(37,99,235,.35)'; g.lineWidth = Math.max(3, 5 * k / 2); T.ext.pipes.forEach(l => { const a = X(l.a), b = X(l.b); g.beginPath(); g.moveTo(a[0], a[1]); g.lineTo(b[0], b[1]); g.stroke(); }); }
    T.R.runs.forEach((r, ri) => {
      if (!r._p0) return;
      const on = ri === T.cur, col = r.existing ? '#64748b' : on ? '#dc2626' : '#ea580c';
      let a = X(r._p0);
      g.fillStyle = col; g.beginPath(); g.arc(a[0], a[1], 7, 0, 7); g.fill();
      g.font = 'bold 18px sans-serif'; g.fillText(r.id || '', a[0] + 9, a[1] - 9);
      r.steps.forEach((s, i) => {
        if (!s._p) return; const b = X(s._p);
        g.strokeStyle = col; g.lineWidth = on ? 4 : 3; g.setLineDash(r.existing ? [10, 6] : []); g.beginPath(); g.moveTo(a[0], a[1]); g.lineTo(b[0], b[1]); g.stroke(); g.setLineDash([]);
        g.fillStyle = s.conf === 'low' ? '#ca8a04' : col; g.strokeStyle = '#fff'; g.lineWidth = 2;
        g.beginPath(); if (s.t === 'flange') g.rect(b[0] - 6, b[1] - 6, 12, 12); else g.arc(b[0], b[1], s.t === 'elbow' ? 6 : 8, 0, 7); g.fill(); g.stroke();
        g.fillStyle = '#111'; g.font = '15px sans-serif'; g.fillText((i + 1) + ({ elbow: '', flange: 'F', valve: 'V', tee: 'T', tee_in: 'T', reducer: 'R', inst: 'I', equip: 'E', end: '■' }[s.t] || ''), b[0] + 9, b[1] + 16);
        a = b;
      });
    });
  }
  async function autoExtract() {
    if (!T.f || T.f.type !== 'application/pdf') return;
    if (!window.P3DVEC) { msg('자동 추출 모듈을 불러오지 못했습니다.'); return; }
    msg('도면의 선을 분석하는 중…');
    try {
      const L = await P.pdfLib(), res = await window.P3DVEC.extract(L, new Uint8Array(await T.f.blob.arrayBuffer()));
      T.ext = res; T.pageW = res.page.W;
      if (!res.route || !res.route.runs.length) { msg('배관 선을 찾지 못했습니다. 이 도면은 클릭으로 따라 그려 주세요. (스캔본·이미지는 자동 추출이 안 됩니다)'); drawOv(); return; }
      const hasWork = T.R.runs.some(r => r.steps.some(s => s._p) || r.steps.length > 1);
      if (hasWork && !confirm('지금 표 내용을 자동 추출 결과로 바꿀까요?')) { drawOv(); return; }
      const keep = { line_no: T.R.line_no, title: T.R.title, nps: T.R.nps, cls: T.R.cls };
      T.R = Object.assign(res.route, Object.fromEntries(Object.entries(keep).filter(([, v]) => v)));
      T.cur = 0; T.tool = null;
      persist(); render();
      const n = T.R.runs.reduce((a, r) => a + r.steps.length, 0);
      msg('자동 추출: 구간 ' + T.R.runs.length + '개, 항목 ' + n + '개. 거리는 어림값(노란 줄)이니 도면 치수로 고치고, 빠진 티·레듀서·장치를 추가한 뒤 "3D에 반영"을 누르세요.');
    } catch (e) { msg('자동 추출 실패: ' + e.message); }
  }

  async function persist() { if (T.f) { T.f.route = T.R; await P.fPut(T.f); } }
  function setPath(obj, k, v) {
    if (['d', 'nps', 'nps2', 'nps_run', 'cls'].includes(k)) v = v === '' ? '' : +v;
    if (v === '' && k !== 'note') delete obj[k]; else obj[k] = v;
  }
  function onChange(e) {
    const t = e.target, ds = t.dataset;
    if (!T || !(ds.s || ds.r || ds.h)) return;
    const R = T.R, v = t.type === 'checkbox' ? t.checked : t.value;
    if (ds.h) setPath(R, ds.h, v);
    else if (ds.r) { const [ri, k] = ds.r.split('.'); const r = R.runs[+ri]; if (k === 'start') { const k2 = ds.r.split('.')[2]; if (k2) { const o = r.start.equip || r.start.nozzle; o[k2] = v; } else { r.start = parseStart(v, r.start); render(T.lastErrs); } } else setPath(r, k, v); }
    else { const [ri, si, k] = ds.s.split('.'); const p = R.runs[+ri].steps[+si]; setPath(p, k, v); if (k !== 'note') delete p.conf; if (k === 't') { render(); } }
    persist();
  }
  function onClick(e) {
    const tb = e.target.closest('[data-tool]');
    if (tb && T) { T.tool = T.tool === tb.dataset.tool ? null : tb.dataset.tool; document.querySelectorAll('[data-tool]').forEach(x => x.classList.toggle('on', x.dataset.tool === T.tool)); hint(); return; }
    const b = e.target.closest('[data-tr]');
    if (!b || !T) return;
    const a = b.dataset.tr, R = T.R, ri = +b.dataset.ri, si = +b.dataset.si;
    const steps = R.runs[ri] && R.runs[ri].steps;
    if (a === 'up' && si > 0) [steps[si - 1], steps[si]] = [steps[si], steps[si - 1]];
    else if (a === 'dn' && si < steps.length - 1) [steps[si + 1], steps[si]] = [steps[si], steps[si + 1]];
    else if (a === 'ins') steps.splice(si + 1, 0, { t: 'flange', d: 1000 });
    else if (a === 'del') steps.splice(si, 1);
    else if (a === 'add') steps.push({ t: 'end', d: 1000, end: 'open' });
    else if (a === 'rdel') { if (!confirm('이 구간을 삭제할까요?')) return; R.runs.splice(ri, 1); }
    else if (a === 'radd') { let n = R.runs.length + 1; while (R.runs.some(r => r.id === 'R' + n)) n++; R.runs.push({ id: 'R' + n, start: 'origin', dir: '+X', steps: [{ t: 'end', d: 1000, end: 'open' }] }); }
    else if (a === 'zoom') { zoomBig = !zoomBig; drawRef(); return; }
    else if (a === 'auto') { autoExtract(); return; }
    else if (a === 'undo') { const r = R.runs[T.cur] || R.runs[R.runs.length - 1]; if (!r) return; if (r.steps.length) r.steps.pop(); else if (r._p0) { delete r._p0; if (R.runs.length > 1) R.runs.splice(R.runs.indexOf(r), 1); T.cur = Math.max(0, R.runs.length - 1); } $('tbin') && ($('tbin').hidden = true); }
    else if (a === 'build') { apply(); return; }
    else if (a === 'iso' || a === 'show') { const ids = P.getObjs().filter(o => o.src === T.src && !o.ex).map(o => o.id); if (!ids.length) { msg('먼저 "3D에 반영"을 눌러 주세요.'); return; } if (a === 'iso') { P.showIso(ids[0]); backBtn(); } else P.focus(P.getObjs().filter(o => o.src === T.src).map(o => o.id)); return; }
    else return;
    persist(); render(T.lastErrs);
  }
  function backBtn() {
    const bar = document.querySelector('#iso .isobar');
    if (!bar || $('isoback')) return;
    const b = document.createElement('button');
    b.id = 'isoback'; b.textContent = '← 확인표';
    b.onclick = () => { b.remove(); if (T) render(T.lastErrs); };
    bar.insertBefore(b, bar.firstChild);
    const cl = $('isoc'); if (cl) cl.addEventListener('click', () => b.remove(), { once: true });
  }
  function msg(t) { if (T) T.lastMsg = t; const el = $('tbmsg'); if (el) el.textContent = t; }
  function apply() {
    const R = T.R;
    const b = buildRoute(R, T.src);
    T.lastErrs = b.errs;
    const removed = P.removeWhere(o => o.src === T.src);
    if (b.objs.length) P.loadModel(b);
    persist();
    render(b.errs);
    msg(`3D에 ${b.objs.length}개 부품을 ${removed ? '다시 ' : ''}만들었습니다.` + (b.errs.length ? ` 확인할 항목 ${b.errs.length}개가 표에 빨간색으로 표시됩니다.` : ' "ISO 보기"로 원본 도면과 비교해 보세요.'));
  }
  async function table(fid) {
    const f = (await P.fAll()).find(x => x.id === fid);
    if (!f) return;
    if (!f.route) f.route = { line_no: '', title: '', nps: 4, cls: 150, notes: [], runs: [{ id: 'R1', start: 'origin', dir: '', nps: 4, existing: false, steps: [] }] };
    T = { fid, f, R: f.route, src: 'iso:' + fid, lastErrs: null, cur: 0, tool: null, vt: 'gate', shown: null };
    render();
    if (f.type === 'application/pdf' && window.P3DVEC) { try { const L = await P.pdfLib(); const res = await window.P3DVEC.extract(L, new Uint8Array(await f.blob.arrayBuffer())); if (T && T.fid === fid) { T.ext = res; T.pageW = res.page.W; drawOv(); } } catch (e) {} }
  }
  function manual() {
    T = { fid: null, f: null, R: blank(), src: 'manual:' + Date.now(), lastErrs: null, cur: 0, tool: null, shown: null };
    render();
  }


  /* ================= 질문식 3D 변환 (한 번에 하나씩) ================= */
  let W = null;
  const QS = [0.5, 0.75, 1, 1.5, 2, 3, 4, 6, 8, 10, 12, 14, 16, 18, 20, 24];
  const phasesOf = s => (s.roll && !s.okRoll ? ['roll'] : []).concat(s.roll && s.okRoll && s.roll.pl !== 'AX' && !s.okSlope ? ['slope'] : []).concat(['flange', 'valve'].includes(s.t) && !s.okType ? ['type'] : []).concat(s.t === 'valve' && s.okType && !s.okVsize ? ['vsize'] : []).concat(s.t === 'reducer' && !s.okRed ? ['rsize'] : []).concat(s.t === 'tee' && !s.okBranch ? ['branch'] : []).concat(s.okLen ? [] : ['len']).concat(s.t === 'end' && !s.okEnd ? ['end'] : []);
  // 이 지점에서의 배관 크기 (런 크기 → 앞쪽 레듀서 반영)
  // 도면 BOM에서 남는 캡·블라인드·플랜지로 배관 끝 처리 추정
  function bomEndGuess(ri, si) {
    const bm = W.bom; if (!bm || !bm.rows || !bm.rows.length) return null;
    const z = +npsAt(ri, si), eq = a => a != null && Math.abs(+a - z) < 0.01;
    const q = re => bm.rows.filter(r => re.test(r.cat) && eq(r.size)).reduce((a, r) => a + (+r.qty || 0), 0);
    let cap = 0, bl = 0, fl = 0;
    W.R.runs.forEach((r, i) => { if (r.startFl && eq(npsAt(i, 0))) fl++; r.steps.forEach((s, j) => {
      if (i === ri && j === si) return; if (!eq(npsAt(i, j))) return;
      if (s.t === 'flange') fl += 2; else if (s.t === 'valve' && (s.conn || 'flg') === 'flg') fl += 2;
      else if (s.t === 'end' && (s.okEnd || s.guess)) { const en = s.okEnd ? s.end : s.guess; if (en === 'cap') cap++; else if (en === 'blind') { bl++; fl++; } else if (en === 'flange') fl++; }
    }); });
    if (q(/^CAP$/) > cap && !W.R.runs[ri].steps[si].flTick) return 'cap'; // 플랜지 표시가 있는 끝은 캡이 아님
    const me = W.R.runs[ri].steps[si];
    const startTick = !me.flTick && W.R.runs[0] && W.R.runs[0].startFl && eq(npsAt(0, 0)); // 시작 끝 플랜지 표시 — 남은 블라인드는 그쪽 몫
    const tkN = me.flTick ? 0 : W.R.runs.reduce((n, r, i) => n + r.steps.filter((x, j) => (i !== ri || j !== si) && x.t === 'end' && !x.okEnd && x.flTick && (eq(npsAt(i, j)) || (r.start && r.start.tee))).length, 0) + (startTick ? 1 : 0);
    if (q(/^BLIND FLANGE$/) - bl > tkN) return 'blind'; // 블라인드는 끝에 플랜지 표시가 있는 쪽에 먼저
    // 표시 없는 끝: 아직 안 정한 다른 끝 중 플랜지 표시가 보이는 곳(크기 미확정 가지 포함)이 먼저 가져감
    const oth = me.flTick ? 0 : W.R.runs.reduce((n, r, i) => n + r.steps.filter((x, j) => (i !== ri || j !== si) && x.t === 'end' && !x.okEnd && x.flTick && !eq(npsAt(i, j)) && r.start && r.start.tee && !r.steps.some(y => y.okBranch)).length, 0);
    if (q(/^FLANGE$/) - fl - oth >= 1) return 'flange';
    return null;
  }
  // 도면 BOM에 있는 더 작은 크기 (가지·레듀서 크기 추정)
  function bomSmaller(cur, red) {
    const bm = W.bom; if (!bm || !bm.rows) return null;
    const eq = (a, b) => Math.abs(+a - +b) < 0.01;
    if (red) { const r = bm.rows.find(r => r.cat === 'REDUCER' && r.size2 && eq(r.size, cur) && +r.size2 < cur); if (r) return +r.size2; }
    else { const t = bm.rows.find(r => r.cat === 'TEE' && r.size2 && eq(r.size, cur) && +r.size2 < cur); if (t) return +t.size2;
      { const o = bm.rows.find(r => r.cat === 'OLET' && r.size2 && eq(r.size, cur) && +r.size2 < cur); if (o) return +o.size2; } /* 올렛(4"X1") → 가지 1" */
      if (bm.rows.some(r => r.cat === 'TEE' && eq(r.size, cur) && !(r.size2 && +r.size2 < cur)) && !bm.rows.some(r => /SWAGE|NIPPLE/.test(r.cat) && eq(r.size, cur))) return cur; } // 같은 지름 티만 있음 → 가지도 같은 크기 (가지 뒤 레듀서는 따로)
    const zs = [...new Set(bm.rows.filter(r => r.size && +r.size < cur - 0.01 && !/^(PIPE|GASKET|STUD\/BOLT)$/.test(r.cat)).map(r => +r.size))];
    return zs.length === 1 ? zs[0] : null;
  }
  function bomBigger(cur) { const bm = W.bom; if (!bm || !bm.rows) return null; const r = bm.rows.find(r => r.cat === 'REDUCER' && r.size2 && Math.abs(+r.size2 - cur) < 0.01 && +r.size > cur); return r ? +r.size : null; }
  // 도면 BOM에 이 크기의 밸브가 한 종류뿐이면 그 종류
  function bomVt(nps) {
    const rows = (W && W.bom && W.bom.rows) || [], M = { 'GATE V/V': 'gate', 'GLOBE V/V': 'globe', 'CHECK V/V': 'check', 'BALL V/V': 'ball', 'BFLY V/V': 'butterfly', 'PLUG V/V': 'plug', 'CONTROL V/V': 'ctrl' };
    const ks = [...new Set(rows.filter(r => M[r.cat] && r.size != null && Math.abs(r.size - nps) < 0.01).map(r => M[r.cat]))];
    return ks.length === 1 ? ks[0] : null;
  }
  /* 질문 끝 화면: 이 도면 플랜지 종류(크기별) — 바로 바꿀 수 있게 */
  function wFkSec() { const fl = fkLocs(W); if (!fl.length) return ''; const ns = [...new Set(fl.map(z => z.nps))].sort((a, b) => a - b);
    return `<div class="fks"><div><b>플랜지 종류</b> <span class="mut">— 도면 BOM에 없으면 관례(1-1/2" 이하 소켓웰드, 2" 이상 웰드넥). 📍 자리를 누르면 도면에 보입니다. 다르면 종류를 고르거나 "플랜지 아님"</span></div>${fkPickHtml(W.R, ns, null, fl)}</div>`; }
  function npsAt(ri, si) {
    const R = W.R, r = R.runs[ri]; let n = +r.nps || +R.nps || 4;
    r.steps.slice(0, si).forEach(x => { if (x.t === 'reducer' && +x.nps2) n = +x.nps2; });
    return n;
  }
  function wRemain() { let n = W.q.phase === 'size' ? 1 : 0; W.R.runs.forEach(r => r.steps.forEach(s => { n += phasesOf(s).length; })); return n; }
  // 엘보·티가 플랜지나 용접점에 바로 붙은 짧은 구간(사이에 배관 용접점 없음)은
  // 배관이 없는 '부품 맞붙임' 구간 → ASME B16.9(엘보·티 중심~끝) + B16.5(플랜지) 치수로 길이를 자동으로 넣는다
  // 이 구간이 경사(롤링) 구간인가 → 그 경사 정보
  // 이 구간이 속한 경사의 시작 엘보(roll 정보가 있는 지점) 찾기
  function rollStart(ri, si) { const r = W.R.runs[ri]; if (!r.steps[si] || !r.steps[si].rollSeg) return null; for (let i = si - 1; i >= 0; i--) { const x = r.steps[i]; if (x.roll) return { el: x, i }; if (!x.rollSeg) return null; } return r.roll ? { el: r, i: -1 } : null; }
  function rollOf(ri, si) { const z = rollStart(ri, si); return z && z.el.roll.pl !== 'AX' ? z.el.roll : null; }
  // 경사 구간의 지점들 (시작 엘보 다음부터 경사가 끝나는 곳까지)
  function rollSteps(ri, ei) { const r = W.R.runs[ri], out = []; for (let j = ei + 1; j < r.steps.length; j++) { if (!r.steps[j].rollSeg) break; out.push(j); } return out; }
  // 롤링: 면(pl)과 두 변 길이로 3D 방향 벡터
  const AXE = { X: '+X', Y: '+Y', Z: '+Z' }, AXW = { X: '동서', Y: '위아래', Z: '남북' };
  function rollVec(rl, pl, legs) { const g = rl.pq && rl.pq[pl]; if (!g) return null; const la = legs ? legs[0] : Math.abs(g.a), lb = legs ? legs[1] : Math.abs(g.b);
    return P.DIR[AXE[g.p]].clone().multiplyScalar(Math.sign(g.a || 1) * la).add(P.DIR[AXE[g.q]].clone().multiplyScalar(Math.sign(g.b || 1) * lb)); }
  const angOf = (k, v) => { const a = P.DIR[k], u = v.clone().normalize(); return Math.round(Math.acos(Math.max(-1, Math.min(1, a.dot(u)))) * 1800 / Math.PI) / 10; };
  /* 배관 끝에서 다른 축 방향으로 이어지는 선(다음 장 점선·기존 배관)이 있으면 그 방향 = 끝 엘보가 꺾이는 쪽 */
  /* 배관 끝 너머로 이어지는 점선(다음 장·기존 배관)이 다른 축으로 가면 그 방향 = 끝 엘보가 꺾이는 쪽. 짧은 점선 조각만 셈(치수 보조선 같은 긴 선은 빼기) */
  function elbGuess(ri, si) { const s = W.R.runs[ri].steps[si]; if (!s || !s._p) return null; const segs = (W.ext && W.ext._pg && W.ext._pg.segs) || [], own = dirBefore(ri, si).slice(1), sc = {}, p = s._p;
    const AXS = { '+X': [0.866, 0.5], '-X': [-0.866, -0.5], '+Z': [-0.866, 0.5], '-Z': [0.866, -0.5], '+Y': [0, -1], '-Y': [0, 1] };
    segs.forEach(q => { if (q.isFill) return; const Lq = Math.hypot(q[1][0] - q[0][0], q[1][1] - q[0][1]); if (Lq < 1.5 || Lq > 9) return; const m = [(q[0][0] + q[1][0]) / 2, (q[0][1] + q[1][1]) / 2], v = [m[0] - p[0], m[1] - p[1]]; if (Math.hypot(v[0], v[1]) > 45) return;
      const u = [(q[1][0] - q[0][0]) / Lq, (q[1][1] - q[0][1]) / Lq]; DIRS.forEach(D => { if (D.slice(1) === own) return; const A = AXS[D]; if (Math.abs(u[0] * A[0] + u[1] * A[1]) < 0.985) return; const pr = v[0] * A[0] + v[1] * A[1], pp = Math.abs(v[0] * A[1] - v[1] * A[0]); if (pr > 3 && pp < 15) sc[D] = (sc[D] || 0) + 1; }); });
    const best = Object.keys(sc).sort((x, y) => sc[y] - sc[x])[0]; return best && sc[best] >= 2 ? best : null; }
  function dirBefore(ri, si) { const r = W.R.runs[ri]; let d = r.dir; for (let i = 0; i < si; i++) { const x = r.steps[i]; if (x.t === 'elbow' && x.to) d = x.to; if (x.t === 'tee_in' && x.run) d = x.run; } return d; }
  const elbName = a => (Math.abs(a - 90) < 1 ? '90° 엘보' + ' (롤링)' : Math.abs(a - 45) < 1 ? '45° 엘보' : '약 ' + Math.round(a) + '° 엘보');
  // 도면 BOM의 엘보 각도별 개수
  function bomElb() { if (!W.bom) return null; const c = { 90: 0, 45: 0 }; W.bom.rows.forEach(x => { if (x.cat !== 'ELBOW') return; const a = /45/.test((x.code || '') + ' ' + (x.desc || '')) ? 45 : 90; c[a] += +x.qty || 0; }); return c; }
  // 롤 구간 방향이 정해지면 앞뒤 엘보 각도 갱신
  // 경사 방향이 정해지면: 시작 엘보의 방향·각도, 경사가 끝나는 엘보의 각도 갱신 (ei = 시작 엘보 번호, -1이면 배관 시작)
  function rollApply(ri, ei, vec) {
    const r = W.R.runs[ri], key = P.keyOf(vec);
    if (ei >= 0) { const el = r.steps[ei]; el.to = key; const din = dirBefore(ri, ei); if (din) el.eang = angOf(din, vec); } else r.dir = key;
    const js = rollSteps(ri, ei), last = js.length ? r.steps[js[js.length - 1]] : null;
    if (last && last.t === 'elbow' && last.to) last.eang = angOf(last.to, vec);
  }
  function fitHalf(kind, n, eang, x, r0, si0) {
    const R = W.R, cls = +R.cls || 150;
    const ce = [.5, .75, 1, 1.5, 2].includes(+n) ? (R.ceBy && R.ceBy[+n] || R.ce || 'sw') : 'bw';
    if (kind === 'elbow') { const e = P.eg({ type: 'elbow', kind: 'lr90', nps: n, ce, axis: '+X', turn: '+Y', pos: [0, 0, 0] }); const a = +eang || 90; return Math.abs(a - 90) < 0.5 ? e.R : (Math.abs(a - 45) < 0.5 ? P.eg({ type: 'elbow', kind: 'lr45', nps: n, ce, axis: '+X', turn: '+Y', pos: [0, 0, 0] }).R : e.R) * Math.tan(a * Math.PI / 360); }
    if (kind === 'teeb') { /* 가지 라인의 시작 = 티 가지 끝: 레듀싱 티면 ASME B16.9 가지 M (런 크기 × 가지 크기) */
      let rn = null; R.runs.forEach((rr, rj) => rr.steps.forEach((st, sj) => { if (st.t === 'tee' && r0 && r0.start && st.id === r0.start.tee) rn = npsAt(rj, sj); }));
      const M = rn && +rn > +n && ce === 'bw' && P.teeM ? P.teeM(rn, n) : null; return M || P.dflen({ type: 'tee', nps: n, ce }) / 2; }
    if (kind === 'tee' || kind === 'tee_in') return P.dflen({ type: 'tee', nps: n, ce }) / 2;
    const fk = fkOf(R, n), NIP = 50; /* 소켓웰드·슬립온 플랜지는 엘보·티와 바로 붙지 않고 사이에 니플(짧은 배관)이 들어감 → 니플 최소 길이(약 50mm)로 추정하고 검토에 '확인' 표시 */
    const flL = P.HGx(cls, 'RF', n) + P.dflen({ type: 'flange', nps: n, kind: fk === 'wn' ? 'wn' : fk, cls }) + (fk === 'wn' ? 0 : NIP);
    if (kind === 'flange') return flL;
    if (kind === 'weld') return 0;
    if (kind === 'valve' && x) { const L = stdVLen(r0, si0, x); if (!L) return null; return L / 2 + P.HGx(cls, 'RF', n) + flL; } /* 밸브 면 ~ 플랜지 면(가스켓 절반) + 플랜지 면 ~ 이음면(절반)… 3D 만들 때와 같은 가스켓 2번 */ /* 플랜지 밸브: 면간 절반 + 가스켓 + 맞대는 WN 플랜지 */
    return null;
  }
  function autoLen() {
    const R = W.R; if (!R.nps) return;
    R.runs.forEach((r, ri) => r.steps.forEach((s, si) => {
      if ((s.okLen && s.auto !== 'fit') || !s._wd) return; /* 규격으로 정한 길이는 크기·플랜지 종류가 바뀌면 다시 계산 */
      /* 플랜지 밸브가 끼면(티·엘보 → 플랜지 → 밸브 맞붙음) 그림 길이가 길어도 규격으로 계산 — 치수가 없고, 사이 용접점이 1개 이하(피팅-플랜지 용접뿐, 배관 없음)일 때 */
      const pvx = si > 0 ? r.steps[si - 1] : null, fV = x => x && x.t === 'valve' && x.okType && (x.conn === 'flg' || +npsAt(ri, si) >= 2) && !['butterfly', 'wcheck'].includes(x.vt);
      /* 밸브에 붙은 구간의 치수가 밸브 규격 길이 절반보다도 작으면(예: 라벨 글자를 '14'로 잘못 읽음) 있을 수 없는 값 → 버림 */
      if (s.ocr && !s.okLen && (fV(s) || fV(pvx))) { const vx = fV(s) ? s : pvx, VL0 = stdVLen(r, fV(s) ? si : si - 1, vx); if (VL0 && +s.ocr.v < VL0 / 2 - 1) { s.ocrBad = s.ocr; delete s.ocr; } }
      const vInv = (fV(s) || fV(pvx)) && !s.ocr && !!W.nums && !W.ocrRun; /* 도면 치수를 다 읽은 뒤에만 */
      const pv0 = si > 0 ? r.steps[si - 1] : null;
      /* 피팅(엘보·티) 둘이 바로 맞붙음: 사이 용접점 1개 = 둘 사이 맞대기 용접(배관 없음). 배관이 있으면 용접점이 2개 */
      const FIT = k => ['elbow', 'tee', 'tee_in'].includes(k), e0b = Math.max(0.12, 4 / (s._pt || 1)), e1b = Math.min(0.88, 1 - 4 / (s._pt || 1)), inW = s._wd.filter(t => t > e0b && t < e1b);
      const ff = si > 0 && FIT(pv0.t) && FIT(s.t) && inW.length === 1 && inW[0] > 0.25 && inW[0] < 0.75;
      if (!(s._pt < 15) && !vInv && !(ff && s._pt < 30)) return;
      if (s.rollSeg || (s.e45 && s.eang == null) || (pv0 && pv0.e45 && pv0.eang == null)) return; // 경사 구간 각도가 정해진 뒤에
      /* 끝 용접점: 비율 12% 또는 끝에서 4pt 안 (짧은 토막 끝의 ⋎ 표시는 점이 선 끝보다 조금 안쪽에 찍힘) */
      const e0 = Math.max(0.12, 4 / (s._pt || 1)), e1 = Math.min(0.88, 1 - 4 / (s._pt || 1));
      if (s._wd.filter(t => t > e0 && t < e1).length > (vInv || ff ? 1 : 0)) return; /* 사이에 용접점이 있으면 배관이 있음 → 물어봄 (밸브 맞붙음은 피팅-플랜지 용접 1개까지) */
      if (['flange', 'valve'].includes(s.t) && !s.okType) return;
      const n = npsAt(ri, si);
      /* 라인 끝 짧은 토막 + 끝 용접점 + 엘보 = 엘보 자체(다음 장·기존 배관과 그 용접점에서 맞대기) → 엘보 중심-끝 길이 */
      const a = si === 0 ? (r.start && r.start.tee ? 'teeb' : r.startFl ? 'flange' : (s._wd.some(t => t <= e0) ? 'weld' : null)) : r.steps[si - 1].t;
      const b = s.t === 'end' ? (s._wd.some(t => t >= e1) ? 'weld' : null) : s.t;
      /* 플랜지 밸브 바로 뒤가 라인 끝(배관·용접점 없음) = 밸브 면이 기존 배관·다음 장과 맞대는 곳 → 밸브 중심-끝 = 면간 절반 + 가스켓 절반 */
      if (s.t === 'end' && a === 'valve' && vInv && !s._wd.some(t => t > 0.12 && t < 0.88) && (s.guess === 'flange' || s.end === 'flange')) {
        const VL = stdVLen(r, si - 1, pvx); if (VL) { s.d = Math.round((VL / 2 + P.HGx(+W.R.cls || 150, 'RF', n)) * 10) / 10; s.vTie = true; s.okLen = true; s.auto = 'fit'; delete s.est; delete s.conf; } return; }
      /* 반대로, 라인 시작이 플랜지 밸브 면(시작 플랜지 표시, 사이 용접점 없음)이면 시작-밸브 중심도 같은 값 */
      if (si === 0 && s.t === 'valve' && (r.startFl || s._pt < 12) && !(r.start && r.start.tee) && vInv && !s._wd.some(t => t > 0.12 && t < 0.88)) {
        const VL = stdVLen(r, si, s); if (VL) { s.d = Math.round((VL / 2 + P.HGx(+W.R.cls || 150, 'RF', n)) * 10) / 10; r.startVTie = true; s.okLen = true; s.auto = 'fit'; delete s.est; delete s.conf; } return; }
      if (![a, b].some(k => k === 'elbow' || k === 'tee' || k === 'teeb' || k === 'tee_in')) return;
      if ((a === 'valve' || b === 'valve') && !vInv) return;
      const pa = si > 0 ? r.steps[si - 1] : null, ha = fitHalf(a, n, pa && pa.eang, pa, r, si - 1), hb = fitHalf(b, n, s.eang, s, r, si); if (ha == null || hb == null) return;
      s.d = Math.round((ha + hb) * 10) / 10; s.okLen = true; s.auto = 'fit'; delete s.est; delete s.conf;
      s.nip = ['flange', 'valve'].some(k => (a === k || b === k)) && fkOf(W.R, n) !== 'wn' ? 1 : 0; /* 소켓·슬립온: 니플 길이를 추정함 */
    }));
  }
  // 치수선이 밸브 면에서 끝나는지: 숫자에 딸린 치수선(화살표 있는 선)의 끝과 밸브 중심(_p) 비교
  //  side 'in' = a→밸브(b) 구간 치수, 'out' = 밸브(a)→b 구간 치수
  function faceDim(a, b, oc, side) {
    const A = W.ext && W.ext._A; if (!A || !a || !b || !oc || !oc.p) return false;
    const L = Math.hypot(b[0] - a[0], b[1] - a[1]); if (L < 2) return false; const u = [(b[0] - a[0]) / L, (b[1] - a[1]) / L], pr = q => q[0] * u[0] + q[1] * u[1];
    const PL = (W.ext.pipes || []), onPipe = q => PL.some(l => { const v = [l.b[0] - l.a[0], l.b[1] - l.a[1]], lv = Math.hypot(v[0], v[1]) || 1, t = ((q[0] - l.a[0]) * v[0] + (q[1] - l.a[1]) * v[1]) / (lv * lv); return t > -0.02 && t < 1.02 && Math.abs((q[0] - l.a[0]) * v[1] - (q[1] - l.a[1]) * v[0]) / lv < 1.2; });
    const ML = (A.merged || []).filter(l => !(onPipe(l.a) && onPipe(l.b)));
    // 숫자 바로 옆, 배관과 나란한 선 = 치수선
    let best = null;
    ML.forEach(l => { const v = [l.b[0] - l.a[0], l.b[1] - l.a[1]], lv = Math.hypot(v[0], v[1]); if (lv < 3) return;
      if (Math.abs((v[0] * u[1] - v[1] * u[0]) / lv) > 0.1) return;
      const t = ((oc.p[0] - l.a[0]) * v[0] + (oc.p[1] - l.a[1]) * v[1]) / (lv * lv), dd = Math.abs((oc.p[0] - l.a[0]) * v[1] - (oc.p[1] - l.a[1]) * v[0]) / lv;
      if (t < -0.05 || t > 1.05 || dd > 14) return; if (!best || dd < best.dd) best = { dd, l }; });
    if (!best) return false;
    /* 치수선이 배관을 지나며 끊겨 그려졌으면(배관 우선 표기) 한 줄로 이어진 토막들을 합쳐 치수선 전체로 */
    { const v0 = [best.l.b[0] - best.l.a[0], best.l.b[1] - best.l.a[1]], vl = Math.hypot(v0[0], v0[1]), uu = [v0[0] / vl, v0[1] / vl], pj = q => (q[0] - best.l.a[0]) * uu[0] + (q[1] - best.l.a[1]) * uu[1], off = q => Math.abs((q[0] - best.l.a[0]) * uu[1] - (q[1] - best.l.a[1]) * uu[0]);
      let lo = 0, hi = vl, ch = true; for (let it = 0; it < 6 && ch; it++) { ch = false; ML.forEach(l => { if (l === best.l || off(l.a) > 0.8 || off(l.b) > 0.8) return; const a0 = Math.min(pj(l.a), pj(l.b)), b0 = Math.max(pj(l.a), pj(l.b)); if (b0 > hi && a0 < hi + 12 && a0 > lo) { hi = b0; ch = true; } if (a0 < lo && b0 > lo - 12 && b0 < hi) { lo = a0; ch = true; } }); }
      if (lo < 0 || hi > vl) best = { dd: best.dd, l: { a: [best.l.a[0] + uu[0] * lo, best.l.a[1] + uu[1] * lo], b: [best.l.a[0] + uu[0] * hi, best.l.a[1] + uu[1] * hi] } }; }
    // 밸브 쪽 치수선 끝 → 그 끝의 보조선을 따라 배관 위 점으로
    const e = [best.l.a, best.l.b].sort((p, q) => side === 'in' ? pr(q) - pr(p) : pr(p) - pr(q))[0];
    // 그 끝 근처(±8pt)에서 치수선과 만나는 보조선 (화살표 때문에 치수선 끝과 보조선이 몇 pt 떨어질 수 있음)
    const X = (p1, d1, p2, d2) => { const den = d1[0] * d2[1] - d1[1] * d2[0]; if (Math.abs(den) < 0.2) return null; const t = ((p2[0] - p1[0]) * d2[1] - (p2[1] - p1[1]) * d2[0]) / den; return [p1[0] + d1[0] * t, p1[1] + d1[1] * t]; };
    const du = [best.l.b[0] - best.l.a[0], best.l.b[1] - best.l.a[1]], dl = Math.hypot(du[0], du[1]); du[0] /= dl; du[1] /= dl;
    let w = null;
    ML.forEach(l => { if (l === best.l) return; const v = [l.b[0] - l.a[0], l.b[1] - l.a[1]], lv = Math.hypot(v[0], v[1]); if (lv < 4) return;
      const vn = [v[0] / lv, v[1] / lv]; if (Math.abs(vn[0] * u[1] - vn[1] * u[0]) < 0.3) return;
      const x = X(l.a, vn, best.l.a, du); if (!x) return; const de = Math.hypot(x[0] - e[0], x[1] - e[1]); if (de > 8) return;
      const t = ((x[0] - l.a[0]) * v[0] + (x[1] - l.a[1]) * v[1]) / (lv * lv); if (t < -0.3 || t > 1.3) return;
      if (!w || de < w.de) w = { de, v: vn, x }; });
    if (!w) return false;
    const den = w.v[0] * u[1] - w.v[1] * u[0]; if (Math.abs(den) < 0.2) return false;
    const tt = ((a[0] - w.x[0]) * u[1] - (a[1] - w.x[1]) * u[0]) / den, hit = [w.x[0] + w.v[0] * tt, w.x[1] + w.v[1] * tt];
    return side === 'in' ? pr(b) - pr(hit) > 3 : pr(hit) - pr(a) > 3;
  }
  function stdVLen(r, si, x) {
    try { const vt = x.vt || x.vguess || 'gate'; if (['butterfly', 'wcheck'].includes(vt)) return 0;
      const o = Object.assign({ type: 'valve' }, JSON.parse(JSON.stringify(P.DEF.valve || {})), { nps: +x.vnps || npsAt(W.R.runs.indexOf(r), si), vt, conn: 'flg', face: 'RF', cls: +W.R.cls || 150 });
      return +P.dflen(o) || 0; } catch (e) { return 0; }
  }
  /* 플랜지 밸브와 맞대는 플랜지 사이 가스켓: 도면 치수 끝 = 플랜지 이음(가스켓 중심, 3D 이음점·다시 그린 ISO 치수와 같은 기준) → 밸브 중심까지 = 치수 + 가스켓 절반 + 밸브 길이 절반 */
  function vGas(r, si, x) { try { if (['butterfly', 'wcheck'].includes(x.vt || x.vguess || 'gate')) return 0; return P.HGx(+W.R.cls || 150, 'RF', +x.vnps || npsAt(W.R.runs.indexOf(r), si)); } catch (e) { return 0; } }
  // 도면에서 읽은 치수: 확신이 높고 헷갈릴 숫자가 없으면 묻지 않고 넣음 (끝에 표에서 확인·수정)
  function ocrApply() {
    W.R.runs.forEach(r => r.steps.forEach((s, si) => {
      if (s.okLen || !s.ocr || s.ocr.c < 90 || s.ocr.amb) return;
      if (s.ocr.off) return; // 빗금 삼각형 변 치수는 기울기 질문에서 확인
      // 밸브 면간 치수가 따로 있으면 앞뒤 치수는 밸브 면까지 → 밸브 중심까지로 바꿈
      // 면간 치수가 없어도, 치수선 끝(화살표)이 밸브 중심 앞에서 끝나면 밸브 면까지 잰 것 → 규격 밸브 길이(B16.10) 절반을 더함
      const pv = si > 0 ? r.steps[si - 1] : null, p0 = si === 0 ? r._p0 : pv && pv._p;
      const hf = (x, xi, side) => { if (!x || x.t !== 'valve') return 0; if (x.f2f && x.f2f.c >= 90) return x.f2f.v / 2 + vGas(r, xi, x);
        const g = s.ocr.gap; /* 보조선을 따라 찾은 측정 구간이 있으면 그것으로: 밸브 쪽 끝이 밸브 중심에서 3pt 넘게 떨어짐 = 면까지 잰 치수 */
        if (g ? !(g[side === 'in' ? 1 : 0] > 3) : !faceDim(side === 'in' ? p0 : x._p, side === 'in' ? x._p : s._p, s.ocr, side)) return 0;
        const L = stdVLen(r, xi, x); if (L) { const a = L / 2 + vGas(r, xi, x); s.faceAdd = (s.faceAdd || 0) + a; (s.faceStd = s.faceStd || []).push(side); return a; } return 0; };
      s.faceAdd = 0; delete s.faceStd;
      s.d = Math.round((+s.ocr.v + hf(s, si, 'in') + hf(pv, si - 1, 'out')) * 10) / 10;
      s.okLen = true; s.auto = 'ocr'; delete s.est; delete s.conf;
    }));
  }
  async function wOcr() {
    const O = window.P3DOCR;
    if (!O || !W || !W.ext._pg) return;
    const w0 = W, segs = w0.ext._pg.segs, page = w0.ext.page; w0.ocrRun = true;
    const say = t => { w0.ocrMsg = t; if (W !== w0) return; const el = $('wzocr'); if (el) el.textContent = t; };
    const live = () => W === w0 && !$('iso').hidden && !!$('wzcv') && !!$('wzq0'); // 질문 화면이 지금 열려 있을 때만 다시 그림
    const banner = t => { const bn = document.querySelector('.wzocrb'); if (bn && W === w0) bn.textContent = t; };
    const hasTxt = (w0.ext.txt || []).length >= 6; O.setText && O.setText(hasTxt ? w0.ext.txt : null); w0.txtMode = hasTxt;
    try {
      // 1) 똑바른 글자 → 표제란 (라인 번호·크기·장 번호)
      say(hasTxt ? 'PDF 글자 그대로 읽는 중…' : '표제란 읽는 중…');
      const words = await O.readWords(segs, page); w0.words = words;
      const tt = await O.readTitle(segs, words); w0.title = tt;
      if (live() && W.q.phase === 'size') {
        const ln = $('wzln'); if (ln && ln.value) W.R.line_no = ln.value.trim();
        if (tt.line_no && !W.R.line_no) W.R.line_no = tt.line_no;
        wRender();
      }
      // 2) 치수 숫자
      const near = (w0.ext.pipes || []).map(l => [l.a, l.b]);
      let nums = await O.readNumbers(segs, page, { near, progress: say });
      /* 라인 클래스 경계 표시(⋎ 달린 선) 둘레의 숫자 = 'AB14N' 같은 클래스 글자를 잘못 읽은 것 → 치수에서 뺌 */
      try { const sb = window.P3DVEC.specBreaks ? window.P3DVEC.specBreaks(segs) : []; w0.specBreaks = sb;
        if (sb.length) nums = nums.filter(n => !sb.some(z => { const L = Math.hypot(z.b[0] - z.a[0], z.b[1] - z.a[1]) || 1, u = [(z.b[0] - z.a[0]) / L, (z.b[1] - z.a[1]) / L], v = [n.p[0] - z.a[0], n.p[1] - z.a[1]], t = v[0] * u[0] + v[1] * u[1], d = Math.abs(v[0] * u[1] - v[1] * u[0]); return t > -12 && t < L + 12 && d < 14; })); } catch (e) { }
      w0.nums = nums;
      if (W === w0) {
        O.assign(W.R, nums, W.ext && W.ext._A && W.ext._A.arrows, W.ext._pg && W.ext._pg.segs);
        const typing = $('wzd') && $('wzd').value;
        if (W.q.phase !== 'size' && W.q.phase !== 'done') { W.q.phase = null; wFirstPhase(); if (live() && !typing) wRender(); }
      }
      // 3) 도면 BOM 표
      try { w0.bom = await O.readBOM(segs, page, words, say); } catch (e) { w0.bom = null; }
      /* BOM 플랜지 설명(WN/SW/SO…)으로 크기별 플랜지 종류 — 소켓이면 맞붙은 길이 자동 계산을 다시(니플이 들어가므로 묻거나 치수로) */
      try { if (w0.bom && !w0.R.fk) { const by = fkFromBom(w0.bom); if (Object.keys(by).length) { w0.R.fkBy = by; w0.R.runs.forEach(r => r.steps.forEach(st => { if (st.auto === 'fit') { st.okLen = false; delete st.auto; } })); if (W === w0) autoLen(); } } } catch (e) { }
      /* BOM의 엘보·티 설명에 BW/SW가 있으면 이음 방식으로 씀 (2" 이하 기본값 SW 대신) → 맞붙은 피팅 길이(ASME 자동) 다시 계산 */
      try { if (w0.bom && !w0.R.ce) { /* 2" 이하 줄만 셈 (큰 관은 늘 BW라 작은 관 이음 방식 판단에 끼면 안 됨) + 크기별로도 기록 */
        const ROWS = w0.bom.rows.filter(x => /ELBOW|TEE|CAP/i.test(x.cat || '') && !(+x.size > 2)), isB = d => /\bBW\b|BUTT/.test(d), isS = d => /\bSW\b|SOCKET|3000#|6000#|3000F|6000F/.test(d), F = ROWS.map(x => (x.desc || '').toUpperCase()), bw = F.filter(isB).length, sw = F.filter(isS).length;
        const by = {}; ROWS.forEach(x => { const d = (x.desc || '').toUpperCase(); if (+x.size && isB(d) !== isS(d)) by[+x.size] = isB(d) ? 'bw' : 'sw'; }); if (Object.keys(by).length) w0.R.ceBy = by;
        if (bw !== sw || Object.keys(by).length) { if (bw !== sw) w0.R.ce = bw > sw ? 'bw' : 'sw'; w0.R.ceBom = 1; w0.R.runs.forEach(r => r.steps.forEach(st => { if (st.auto === 'fit') { st.okLen = false; delete st.auto; } })); if (W === w0) autoLen(); } } } catch (e) { }
      // 4) 아이소 방향 글자: 다른 장 표시(SEE DWG SHT 2/3)·좌표(E/N/EL) — 힌트로만 사용
      try { say('다른 장 표시·좌표 찾는 중…'); const iso = await O.readIsoText(segs, page, { vars: [[-30, -0.577], [30, 0.577], [-30, 0.577], [30, -0.577]], wl: 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789./()-+:=#" ' }); w0.isoTxt = iso; w0._szl = null; w0.see = O.seeSheets(iso); w0.coords = O.coordsOf(iso); } catch (e) { w0.see = []; w0.coords = []; }
      w0.ocrRun = false; O.setText && O.setText(null);
      if (W !== w0) return;
      /* 다른 장에서 이어지는 끝(이 장보다 앞 장을 가리키는 'SEE DWG SHT 1/2')이 있으면 그 끝에서 시작 — 아직 사용자가 답하기 전일 때만 */
      try { const me = +((w0.title || {}).sht) || 0, prv = (w0.see || []).filter(o => me ? o.sht < me : false);
        if (prv.length && !w0.startNear && !w0.hist.length && w0.q.phase === 'size') {
          const ends = []; w0.R.runs.forEach((r, ri) => { if (!r.start || r.start === 'origin') ends.push({ p: r._p0, first: ri === 0 }); r.steps.forEach(st => { if (st.t === 'end' && st._p) ends.push({ p: st._p }); }); });
          let best = null, bd = 160; prv.forEach(m => ends.forEach(e => { const d = Math.hypot(e.p[0] - m.p[0], e.p[1] - m.p[1]); if (d < bd) { bd = d; best = e; } }));
          if (best && !best.first) { const sv = { R: w0.R, q: w0.q }; w0.startNear = best.p.slice(); if (!wReroute()) { w0.R = sv.R; w0.q = sv.q; w0.startNear = null; } else w0.autoStart = 1; } } } catch (e) { }
      /* 치수를 다 읽은 뒤 규격으로 정해지는 길이(밸브 맞붙음 등) 다시 계산 → 지금 묻는 질문이 필요 없어졌으면 넘김 */
      if (w0.q.phase && w0.q.phase !== 'done' && w0.q.phase !== 'size') { const b4 = JSON.stringify(w0.q); w0.q.phase = null; wFirstPhase(); if (JSON.stringify(w0.q) !== b4 && live()) wRender(); }
      if (W.q.phase === 'done') { if (live()) wRender(); }
      else banner('✓ 도면 치수 ' + nums.length + '개' + (w0.bom ? ', BOM ' + w0.bom.rows.length + '줄' : '') + '을 읽었습니다.');
    } catch (e) { O.setText && O.setText(null); w0.ocrRun = false; w0.ocrErr = e.message; say('자동 읽기를 못 했습니다 (' + e.message + '). 직접 입력해 주세요.'); }
  }
  function wFirstPhase() {
    if (W.q.phase !== 'size') ocrApply();
    autoLen();
    while (W.q.ri < W.R.runs.length) {
      const r = W.R.runs[W.q.ri];
      while (W.q.si < r.steps.length) { const ph = phasesOf(r.steps[W.q.si]); if (ph.length) { W.q.phase = ph[0]; return true; } W.q.si++; }
      W.q.ri++; W.q.si = 0;
    }
    // 앞쪽에 남은 질문(건너뛴 것)이 있으면 그리로
    for (let ri = 0; ri < W.R.runs.length; ri++) for (let si = 0; si < W.R.runs[ri].steps.length; si++) { const ph = phasesOf(W.R.runs[ri].steps[si]); if (ph.length) { W.q = { ri, si, phase: ph[0] }; return true; } }
    W.q.phase = 'done'; return false;
  }
  function wAdvance() { if (W.q.phase === 'size') W.q = { ri: 0, si: 0, phase: null }; else W.q.phase = null; wFirstPhase(); }
  const wSnap = () => W.hist.push(JSON.stringify({ R: W.R, q: W.q, excl: W.excl, startAt: W.startAt, startNear: W.startNear }));
  // 배관 선을 다시 찾기 (빼기로 한 구간·시작점 반영). 답한 크기·라인번호는 유지
  function wReroute() {
    const old = W.R, nr = window.P3DVEC.reroute(W.ext, { excl: W.excl, startAt: W.startAt, startNear: W.startNear });
    if (!nr || !nr.runs.length) return false;
    nr.runs.forEach(r => r.steps.forEach(s => { if (s.t === 'valve') delete s.vt; }));
    ['nps', 'line_no', 'cls'].forEach(k => { if (old[k] != null && old[k] !== '') nr[k] = old[k]; });
    W.R = nr; W.q = { ri: 0, si: 0, phase: 'size' };
    if (W.nums && window.P3DOCR) window.P3DOCR.assign(W.R, W.nums, W.ext && W.ext._A && W.ext._A.arrows, W.ext._pg && W.ext._pg.segs);
    return true;
  }
  // 갈라진 배관(run)을 통째로 지우고, 그 갈래가 나온 티를 일반 배관으로 되돌림
  function wDropRun(ri) {
    const R = W.R, r = R.runs[ri]; R.runs.splice(ri, 1);
    r.steps.forEach(s => { if (s.id) for (let k = R.runs.length - 1; k >= 0; k--) if (R.runs[k].start && R.runs[k].start.tee === s.id) wDropRun(k); });
    const tid = r.start && r.start.tee; if (!tid) return;
    R.runs.forEach(pr => { const pi = pr.steps.findIndex(s => s.id === tid); if (pi < 0) return;
      const st = pr.steps[pi], nx = pr.steps[pi + 1];
      if (R.runs.some(x => x.start && x.start.tee === tid)) return; // 다른 갈래가 남아 있으면 티 유지
      if (st.t === 'tee') { if (nx) { nx.d = (+nx.d || 0) + (+st.d || 0); nx.okLen = false; } pr.steps.splice(pi, 1); }
      else if (st.t === 'tee_in') { st.t = 'elbow'; delete st.id; delete st.run; }
    });
  }
  async function wizard(fid) {
    const f = (await P.fAll()).find(x => x.id === fid); if (!f) return;
    P.ov('3D로 바꾸기 — ' + f.name, `<div class="wz"><p><b>도면을 살펴보는 중…</b></p></div>`);
    $('iso3').hidden = true; $('isop').hidden = true;
    if (f.type !== 'application/pdf' || !window.P3DVEC) return wFail(f, '이 파일은 이미지라서 선을 자동으로 찾을 수 없습니다.');
    let res;
    try { const L = await P.pdfLib(); res = await window.P3DVEC.extract(L, new Uint8Array(await f.blob.arrayBuffer())); } catch (e) { return wFail(f, '도면을 읽지 못했습니다 (' + e.message + ').'); }
    if (!res.route || !res.route.runs.length) return wFail(f, '이 도면에서는 배관 선을 자동으로 찾지 못했습니다. (스캔본이거나 그리는 방식이 다른 도면)');
    const big = document.createElement('canvas');
    await P.drawFile(f, big, 3200);
    W = { f, fid, R: res.route, ext: res, big, k: big.width / res.page.W, q: { ri: 0, si: 0, phase: 'size' }, hist: [], src: 'iso:' + fid, excl: [], startAt: 0 };
    W.R.runs.forEach(r => r.steps.forEach(s => { if (s.t === 'valve') { delete s.vt; } }));
    wRender();
    wOcr();
  }
  function wFail(f, why) {
    P.ov('3D로 바꾸기 — ' + f.name, `<div class="wz"><p><b>${E(why)}</b></p><p>이럴 때는 이렇게 해 주세요.</p><ul><li><b>Claude 대화</b>에 이 도면을 올리고 "3D로 바꿔줘"라고 하면 모델 파일을 만들어 드립니다 → 앱에서 <b>데이터 저장/불러오기 → 모델 파일 추가</b>.</li><li>또는 <b>고급 편집</b>에서 직접 입력할 수 있습니다.</li></ul><div class="row"><button data-att="back">← 첨부 목록</button><button data-att="table">고급 편집</button></div></div>`);
    $('iso3').hidden = true; $('isop').hidden = true;
    const b = document.querySelector('.wz [data-att=table]'); if (b) b.onclick = e => { e.stopPropagation(); table(f.id); };
  }
  /* 도면 크게 보기: 원본 PDF를 화면 크기에 맞춰 그때그때 선명하게 다시 그림 (확대해도 깨지지 않음). 휠 = 확대·축소(마우스 자리 기준), 끌기 = 이동, 두 손가락 = 확대
     '읽은 결과 겹쳐 보기'를 켜면 읽은 엘보(E)·티(T)·밸브(V)·플랜지(F)·레듀서(R) 자리에 번호를 붙여 도면과 개수·위치를 맞춰 볼 수 있음 */
  async function wBig(at0) {
    const w = W; if (!w || !w.f || w.f.type !== 'application/pdf') return;
    const L = await P.pdfLib(), doc = await L.getDocument({ data: new Uint8Array(await w.f.blob.arrayBuffer()) }).promise, page = await doc.getPage(1), v1 = page.getViewport({ scale: 1 });
    document.getElementById('pvw') && document.getElementById('pvw').remove();
    const box = document.createElement('div'); box.id = 'pvw';
    box.innerHTML = `<div class="pvbar"><b style="margin-right:8px">${E(w.f.name || '도면')}</b><button data-pv="in">＋</button><button data-pv="out">－</button><button data-pv="fit">화면 맞춤</button><span id="pvz" class="mut" style="min-width:52px"></span><button data-pv="ov" class="on">읽은 결과 겹쳐 보기</button><span id="pvn" class="mut"></span><span style="flex:1"></span><span class="mut">휠: 확대·축소 · 끌기: 이동 · Esc: 닫기</span><button data-pv="x">닫기</button></div><canvas></canvas>`;
    document.body.appendChild(box);
    const cv = box.querySelector('canvas'), g = cv.getContext('2d'), dpr = Math.min(2, window.devicePixelRatio || 1);
    let z = 1, ox = 0, oy = 0, ov = true, task = null, last = null, tmr = null;
    /* 읽은 결과의 부품 자리 (도면 좌표 pt) */
    const KN = { elbow: 'E', tee: 'T', tee_in: 'T', valve: 'V', flange: 'F', reducer: 'R', inst: 'I' }, cnt = {}, mk = [];
    (w.R && w.R.runs || []).forEach(r => r.steps.forEach(st => { const k = KN[st.t]; if (!k || !st._p || st.t === 'tee_in') return; cnt[k] = (cnt[k] || 0) + 1; mk.push({ p: st._p, k, n: cnt[k] }); }));
    const segsR = []; (w.R && w.R.runs || []).forEach(r => { let a = r._p0; r.steps.forEach(st => { if (a && st._p) segsR.push([a, st._p]); if (st._p) a = st._p; }); });
    box.querySelector('#pvn').textContent = '읽은 부품: ' + [['E', '엘보'], ['T', '티'], ['V', '밸브'], ['F', '플랜지'], ['R', '레듀서']].filter(([k]) => cnt[k]).map(([k, n]) => n + ' ' + cnt[k]).join(' · ');
    const size = () => { const r = cv.getBoundingClientRect(); cv.width = Math.round(r.width * dpr); cv.height = Math.round(r.height * dpr); };
    const fit = () => { const r = cv.getBoundingClientRect(); z = Math.min(r.width / v1.width, r.height / v1.height) * 0.98; ox = (r.width - v1.width * z) / 2; oy = (r.height - v1.height * z) / 2; };
    const S = p => [(p[0] * z + ox) * dpr, (p[1] * z + oy) * dpr];
    const overlay = () => { if (!ov) return; g.save(); g.lineCap = 'round';
      g.strokeStyle = 'rgba(37,99,235,.35)'; g.lineWidth = Math.max(3, 2.2 * z * dpr); segsR.forEach(([a, b]) => { const A = S(a), B = S(b); g.beginPath(); g.moveTo(A[0], A[1]); g.lineTo(B[0], B[1]); g.stroke(); });
      const rr = Math.max(9, 7 * z) * dpr, fs = Math.max(10, Math.min(16, 6 * z)) * dpr; g.font = `bold ${fs}px sans-serif`; g.textAlign = 'center'; g.textBaseline = 'middle';
      mk.forEach(m => { const q = S(m.p), col = m.k === 'E' ? '#16a34a' : m.k === 'T' ? '#2563eb' : m.k === 'V' ? '#dc2626' : m.k === 'F' ? '#9333ea' : '#ea580c'; g.strokeStyle = col; g.lineWidth = 2 * dpr; g.beginPath(); g.arc(q[0], q[1], rr, 0, 7); g.stroke();
        const lb = m.k + m.n, tw = g.measureText(lb).width + 8 * dpr; g.fillStyle = col; g.fillRect(q[0] + rr * 0.7, q[1] - rr * 1.6 - fs * 0.6, tw, fs * 1.25); g.fillStyle = '#fff'; g.fillText(lb, q[0] + rr * 0.7 + tw / 2, q[1] - rr * 1.6); });
      g.restore(); };
    /* 움직이는 동안: 지난 그림을 늘려 보여 주고, 멈추면 그 배율로 선명하게 다시 그림 */
    const quick = () => { g.fillStyle = '#fff'; g.fillRect(0, 0, cv.width, cv.height); if (last) { const k = z / last.z; g.drawImage(last.c, (ox - last.ox * k) * dpr, (oy - last.oy * k) * dpr, last.c.width * k, last.c.height * k); } overlay(); };
    const sharp = async () => { if (task) { try { task.cancel(); } catch (e) { } } const off = document.createElement('canvas'); off.width = cv.width; off.height = cv.height; { const og = off.getContext('2d'); og.fillStyle = '#fff'; og.fillRect(0, 0, off.width, off.height); } const vp = page.getViewport({ scale: z * dpr, offsetX: ox * dpr, offsetY: oy * dpr });
      const zz = z, x = ox, y = oy; task = page.render({ canvasContext: off.getContext('2d'), viewport: vp, background: '#fff' }); try { await task.promise; } catch (e) { return; } task = null; last = { c: off, z: zz, ox: x, oy: y }; if (zz === z && x === ox && y === oy) { g.drawImage(off, 0, 0); overlay(); } else quick(); };
    const redraw = () => { box.querySelector('#pvz').textContent = Math.round(z / (Math.min(cv.width / dpr / v1.width, cv.height / dpr / v1.height)) * 100) + '%'; quick(); clearTimeout(tmr); tmr = setTimeout(sharp, 140); };
    const zoomAt = (k, cx, cy) => { const nz = Math.max(0.2, Math.min(40, z * k)); k = nz / z; ox = cx - (cx - ox) * k; oy = cy - (cy - oy) * k; z = nz; redraw(); };
    const at = e => { const r = cv.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
    size(); fit();
    if (at0) { /* 작은 그림에서 누른 자리를 가운데로, 그 배율에서 시작 */ const r = cv.getBoundingClientRect(); z = z * (at0.k || 3); ox = r.width / 2 - at0.p[0] * z; oy = r.height / 2 - at0.p[1] * z; }
    redraw();
    cv.addEventListener('wheel', e => { e.preventDefault(); const [x, y] = at(e); zoomAt(Math.exp(-Math.max(-80, Math.min(80, e.deltaY)) * 0.0022), x, y); }, { passive: false });
    const P0 = new Map(); let pin = null;
    cv.onpointerdown = e => { cv.setPointerCapture(e.pointerId); P0.set(e.pointerId, at(e)); cv.style.cursor = 'grabbing'; if (P0.size === 2) { const [a, b] = [...P0.values()]; pin = { d: Math.hypot(a[0] - b[0], a[1] - b[1]), z }; } };
    cv.onpointermove = e => { if (!P0.has(e.pointerId)) return; const p = at(e), q = P0.get(e.pointerId);
      if (P0.size === 2 && pin) { P0.set(e.pointerId, p); const [a, b] = [...P0.values()], d = Math.hypot(a[0] - b[0], a[1] - b[1]); zoomAt(pin.z * d / pin.d / z, (a[0] + b[0]) / 2, (a[1] + b[1]) / 2); return; }
      ox += p[0] - q[0]; oy += p[1] - q[1]; P0.set(e.pointerId, p); redraw(); };
    cv.onpointerup = cv.onpointercancel = e => { P0.delete(e.pointerId); if (P0.size < 2) pin = null; cv.style.cursor = 'grab'; };
    cv.ondblclick = e => { const [x, y] = at(e); zoomAt(2, x, y); };
    const close = () => { removeEventListener('keydown', key, true); removeEventListener('resize', rs); box.remove(); try { doc.destroy(); } catch (e) { } };
    const key = e => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close(); } else if (e.key === '+' || e.key === '=') zoomAt(1.25, cv.clientWidth / 2, cv.clientHeight / 2); else if (e.key === '-') zoomAt(0.8, cv.clientWidth / 2, cv.clientHeight / 2); };
    const rs = () => { size(); redraw(); };
    addEventListener('keydown', key, true); addEventListener('resize', rs);
    box.querySelector('.pvbar').onclick = e => { const b = e.target.closest('[data-pv]'); if (!b) return; const k = b.dataset.pv, c = [cv.clientWidth / 2, cv.clientHeight / 2];
      if (k === 'x') close(); else if (k === 'in') zoomAt(1.4, ...c); else if (k === 'out') zoomAt(1 / 1.4, ...c); else if (k === 'fit') { fit(); redraw(); } else if (k === 'ov') { ov = !ov; b.classList.toggle('on', ov); redraw(); } };
  }
  /* 도면 틀 안에서 확대·축소·이동 (질문 표시·고르기 그대로). W.vz = 사용자가 정한 보기 영역(큰 그림 px), 없으면 질문 자리 자동 맞춤.
     확대하면 원본 PDF를 그 영역만 다시 그려 선명하게 (W._sharp) */
  const wzC = e => { const cv = $('wzcv'), b = cv.getBoundingClientRect(); return [(e.clientX - b.left) * cv.width / b.width, (e.clientY - b.top) * cv.height / b.height]; };
  const wzRe = () => { if (W && W._vargs) wView(...W._vargs); };
  function wzZoom(k, c) { if (!W || !W.vcur) return; const cv = $('wzcv'), v = W.vcur, VW = cv.width, VH = cv.height; c = c || [VW / 2, VH / 2];
    const bx = v.x0 + c[0] / VW * v.w, by = v.y0 + c[1] / VH * v.h, nw = Math.max(VW * 0.08, Math.min(W.big.width * 1.6, v.w * k)), nh = nw * VH / VW;
    W.vz = { x0: bx - c[0] / VW * nw, y0: by - c[1] / VH * nh, w: nw, h: nh }; wzRe(); }
  document.addEventListener('wheel', e => { if (!e.target || e.target.id !== 'wzcv' || !W || !W.vcur) return; e.preventDefault(); wzZoom(Math.exp(Math.max(-80, Math.min(80, e.deltaY)) * 0.0022), wzC(e)); }, { passive: false, capture: true });
  let wzPan = null;
  document.addEventListener('pointerdown', e => { if (!e.target || e.target.id !== 'wzcv' || !W || !W.vcur || e.button !== 0) return;
    /* 시작점 고르기 질문에서 빨간 원을 잡으면 그건 원 옮기기 */ if (W.q && W.q.phase === 'size' && W.vt && W.R.runs[0] && W.R.runs[0]._p0) { const s0 = W.vt.T2(W.R.runs[0]._p0), c = wzC(e); if (Math.hypot(s0[0] - c[0], s0[1] - c[1]) < 30) return; }
    wzPan = { c: wzC(e), v: Object.assign({}, W.vcur), moved: false, id: e.pointerId }; }, true);
  document.addEventListener('pointermove', e => { if (!wzPan || e.pointerId !== wzPan.id) return; const cv = $('wzcv'); if (!cv) { wzPan = null; return; } const c = wzC(e), dx = c[0] - wzPan.c[0], dy = c[1] - wzPan.c[1];
    if (!wzPan.moved && Math.hypot(dx, dy) < 4) return; wzPan.moved = true; cv.style.cursor = 'grabbing'; const v = wzPan.v, k = v.w / cv.width; W.vz = { x0: v.x0 - dx * k, y0: v.y0 - dy * k, w: v.w, h: v.h }; wzRe(); e.stopImmediatePropagation(); }, true);
  document.addEventListener('pointerup', e => { if (!wzPan || e.pointerId !== wzPan.id) return; const m = wzPan.moved; wzPan = null; const cv = $('wzcv'); if (cv) cv.style.cursor = W && W._pick ? 'crosshair' : ''; if (m) { e.stopImmediatePropagation(); e.preventDefault(); return; }
    if (W && W._pick && W.vt && e.target && e.target.id === 'wzcv') { /* 자리 찍어 넣기: 누른 점(도면 좌표)에 부품 넣고 3D 다시 만들기 */ e.stopImmediatePropagation(); const c = wzC(e), pk = W._pick; let pt = [(c[0] / W.vt.sc + W.vt.x0) / W.vt.K, (c[1] / W.vt.sc + W.vt.y0) / W.vt.K], snap = false;
      (pk.cands || []).forEach(q => { const t = W.vt.T2(q); if (Math.hypot(t[0] - c[0], t[1] - c[1]) < 30) { pt = q; snap = true; } }); /* 빨간 원(후보)을 누르면 그 자리 */
      if (pk.c === 'ELBEND') { let e = null; W.R.runs.forEach((rr, ri) => rr.steps.forEach((st, si) => { if (st.t !== 'end' || !st._p) return; const d = Math.hypot(st._p[0] - pt[0], st._p[1] - pt[1]); if (d < 80 && (!e || d < e.d)) e = { ri, si, d }; }));
        if (!e) { const mm = $('wzbmm'); if (mm) { mm.textContent = '배관 끝(빨간 원) 가까이를 눌러 주세요'; mm.className = 'bad'; } return; } W._pick = null; W._fkNo = null; W._elbHint = e.ri + ':' + e.si; rvJump({ ri: e.ri, si: e.si, ph: 'end' }); return; }
      let r; try { r = bmAddAt(pk.c, pk.z, pt, snap); } catch (er) { r = { err: '넣지 못했습니다: ' + er.message }; } if (r.err) { const mm = $('wzbmm'); if (mm) { mm.textContent = r.err; mm.className = 'bad'; } return; }
      W._pick = null; (W.userAdds = W.userAdds || []).push(r.msg); wBuild(); } }, true);
  document.addEventListener('click', e => { const b = e.target.closest && e.target.closest('[data-wzz]'); if (!b || !W) return; e.preventDefault(); e.stopPropagation(); const k = b.dataset.wzz;
    if (k === 'in') wzZoom(1 / 1.4); else if (k === 'out') wzZoom(1.4); else if (k === 'fit') { W.vz = null; wzRe(); } else if (k === 'all') { const cv = $('wzcv'), bw = W.big.width, bh = W.big.height, asp = cv.width / cv.height; let w = bw, h = bh; if (w / h > asp) h = w / asp; else w = h * asp; W.vz = { x0: (bw - w) / 2, y0: (bh - h) / 2, w, h }; wzRe(); } }, true);
  async function wzSharp(w0, key, v) { try { if (!w0._pdfP) { const L = await P.pdfLib(); w0._pdfP = L.getDocument({ data: new Uint8Array(await w0.f.blob.arrayBuffer()) }).promise.then(d => d.getPage(1)); }
      const page = await w0._pdfP, cv = $('wzcv'); if (!cv || W !== w0 || !w0.vcur || w0.vcur.key !== key) return; const VW = cv.width, VH = cv.height, s = VW / (v.w / w0.k), off = document.createElement('canvas'); off.width = VW; off.height = VH;
      const og = off.getContext('2d'); og.fillStyle = '#fff'; og.fillRect(0, 0, VW, VH); await page.render({ canvasContext: og, viewport: page.getViewport({ scale: s, offsetX: -v.x0 / w0.k * s, offsetY: -v.y0 / w0.k * s }) }).promise;
      if (W !== w0 || !w0.vcur || w0.vcur.key !== key) return; w0._sharp = { key, c: off }; wzRe(); } catch (e) { } }
  function wView(pts, mode, marks, drag) {
    // 질문 대상 부분을 확대해서 그린다 (표시는 옅게)
    const cv = $('wzcv'), mini = $('wzmini'); if (!cv) return;
    const K = W.k, all = pts.concat(marks || []), xs = all.map(p => p[0] * K), ys = all.map(p => p[1] * K);
    let x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
    const m = Math.max(70 * K, (Math.max(x1 - x0, y1 - y0)) * 0.45);
    x0 -= m; x1 += m; y0 -= m; y1 += m;
    const VW = cv.width, VH = cv.height, asp = VW / VH;
    let w = x1 - x0, h = y1 - y0; if (w / h > asp) { const nh = w / asp; y0 -= (nh - h) / 2; h = nh; } else { const nw = h * asp; x0 -= (nw - w) / 2; w = nw; }
    if (!drag) W._vargs = [pts, mode, marks];
    if (W.vz) ({ x0, y0, w, h } = W.vz);
    const key = [x0, y0, w].map(v => Math.round(v * 10)).join(','); W.vcur = { x0, y0, w, h, key };
    const g = cv.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, VW, VH);
    if (W._sharp && W._sharp.key === key) g.drawImage(W._sharp.c, 0, 0); else { g.drawImage(W.big, x0, y0, w, h, 0, 0, VW, VH); if (W.vz && w < VW * 1.6 && W.f && W.f.type === 'application/pdf') { clearTimeout(W._stm); const w0 = W, v = { x0, y0, w, h }; W._stm = setTimeout(() => wzSharp(w0, key, v), 160); } }
    { const zp = $('wzzp'); if (zp) zp.textContent = Math.round(W.big.width / w * 100) + '%'; /* 도면 전체 = 100% */ }
    const sc = VW / w, T2 = p => [(p[0] * K - x0) * sc, (p[1] * K - y0) * sc];
    W.vt = { x0, y0, sc, K, T2 };
    (marks || []).forEach(p0 => { const p = T2(p0); g.fillStyle = 'rgba(22,163,74,.18)'; g.strokeStyle = 'rgba(22,163,74,.85)'; g.lineWidth = 2; g.beginPath(); g.arc(p[0], p[1], 11, 0, 7); g.fill(); g.stroke(); });
    if (mode === 'seg' && pts.length >= 2) {
      const a = T2(pts[0]), b = T2(pts[1]);
      g.strokeStyle = 'rgba(37,99,235,.22)'; g.lineWidth = 16; g.lineCap = 'round'; g.beginPath(); g.moveTo(a[0], a[1]); g.lineTo(b[0], b[1]); g.stroke();
      [a, b].forEach(p => { g.strokeStyle = 'rgba(220,38,38,.9)'; g.lineWidth = 2.5; g.beginPath(); g.arc(p[0], p[1], 13, 0, 7); g.stroke(); });
    } else pts.forEach(p0 => { const p = T2(p0); g.strokeStyle = 'rgba(220,38,38,.9)'; g.lineWidth = 3; g.beginPath(); g.arc(p[0], p[1], 26, 0, 7); g.stroke(); });
    if (W.ocrMark) { const o = W.ocrMark, p = T2(o.p), hh = Math.max(14, (o.h || 3) * K * sc * 1.6), ww = hh * String(o.v).length * 0.75 + 10; g.strokeStyle = 'rgba(234,88,12,.95)'; g.lineWidth = 2.5; g.strokeRect(p[0] - ww / 2 - 4, p[1] - hh / 2 - 3, ww + 8, hh + 6); g.fillStyle = 'rgba(234,88,12,.95)'; g.font = 'bold 15px sans-serif'; g.fillText('읽은 값 ' + o.v, p[0] - ww / 2 - 4, p[1] + hh / 2 + 20); }
    if (drag) { g.strokeStyle = 'rgba(220,38,38,.95)'; g.lineWidth = 3; g.setLineDash([5, 4]); g.beginPath(); g.arc(drag[0], drag[1], 15, 0, 7); g.stroke(); g.setLineDash([]); }
    if (mini) { const mg = mini.getContext('2d'), ms = mini.width / W.big.width; mini.height = Math.round(W.big.height * ms); mg.drawImage(W.big, 0, 0, mini.width, mini.height); mg.strokeStyle = '#dc2626'; mg.lineWidth = 2; mg.strokeRect(x0 * ms, y0 * ms, w * ms, h * ms); }
  }
  function wRender() {
    { const qk = W.q ? [W.q.ri, W.q.si, W.q.phase].join('.') : ''; if (W._qk !== qk) { W._qk = qk; W.vz = null; W._sharp = null; } } /* 질문이 바뀌면 그 질문 자리로 다시 맞춤 */
    if (W.fixAt != null && W.hist.length > W.fixAt) { if (W.q.phase !== 'done') W.q = { ri: 0, si: 0, phase: 'done' }; W.fixAt = null;
      if (W.batchI != null && B && !B.run) { const w = W; setTimeout(async () => { if (W !== w) return; try { await wBuild(); } catch (e) { } if (W === w) bBack(); }, 0); return; } /* 일괄 변환 확인 항목: 답하면 그 장만 다시 만들고 목록으로 (완료 표시) */ }
    const R = W.R, q = W.q, r = R.runs[q.ri], s = r && r.steps[q.si];
    const done0 = W.hist.length, total = done0 + wRemain(), idx = Math.min(total, done0 + 1);
    const btn = (v, l, cls) => `<button data-wz="${E(String(v))}"${cls ? ` class="${cls}"` : ''}>${l}</button>`;
    let title = '', body = '', pts = [], mode = 'pt';
    const branchNote = r && r.start && r.start.tee ? '<span class="wzt">갈라진 배관</span> ' : '';
    if (q.phase === 'size') {
      { const r0 = R.runs[0], s0 = r0.steps[0]; pts = s0 && s0._p ? [r0._p0, s0._p] : [r0._p0]; if (pts.length > 1) mode = 'seg'; }
      title = '빨간 원에서 배관이 시작합니다 (파란 띠 = 첫 구간). 맞으면 배관 크기를 고르세요.<br><span class="wzt">틀리면 도면에서 초록 원(배관 끝) 중 진짜 시작점을 누르거나, 빨간 원을 끌어다 놓으세요</span>';
      const hint = !W.sizeAns && W.title && W.title.nps;
      if (hint) title += `<br><span class="wzt wzto">표제란 라인 번호 ${E(W.title.line_no)} → ${nf(hint)} 로 보입니다</span>`;
      body = `<div class="wzb">${QS.map(v => btn('size:' + v, nf(v), ((hint ? hint === v : +R.nps === v) ? 'on' : ''))).join('')}</div>
        <div class="row wzs"><label>라인 번호 (선택) <input id="wzln" value="${E(R.line_no || '')}" placeholder="예: SW06002-4&quot;-B01A"></label><label>압력 등급 <select id="wzcls">${opt([150, 300, 400, 600, 900, 1500, 2500].map(v => [v, v + '#']), R.cls || 150)}</select></label><label>2" 이하 이음 <select id="wzce">${opt([['sw', 'SW 소켓 용접'], ['bw', 'BW 맞대기'], ['thd', '나사 (THD)']], R.ce || 'sw')}</select></label></div>
        <div class="wzno"><span>시작점이 틀렸나요?</span>${btn('notpipe', '✕ 파란 띠는 배관이 아님 (점선·치수선 등)', 'warn')}${(R.nStarts || 1) > 1 ? btn('nextstart', '↻ 다른 끝에서 시작 (' + ((R.startIdx || 0) + 1) + ' / ' + R.nStarts + ')', 'ghost') : ''}</div>`;
    } else if (q.phase === 'done') {
      const n = R.runs.reduce((a, x) => a + x.steps.length, 0);
      title = '질문이 끝났습니다.';
      const na = R.runs.reduce((a, x) => a + x.steps.filter(y => y.auto === 'fit').length, 0);
      body = wElbCheck() + wFkSec() + wReview() + `${na ? '<p>엘보·티가 플랜지나 용접점에 바로 붙은 구간 <b>' + na + '곳</b>은 길이를 묻지 않고 ASME B16.9/B16.5 치수로 넣었습니다.</p>' : ''}<p>답하신 내용으로 3D를 만듭니다. 도면에 있는데 빠진 부품(티, 레듀서 등)은 나중에 3D 편집기에서 추가하거나 "고급 편집"에서 넣을 수 있습니다.</p><div class="wzb">${btn('build', '3D로 만들기', 'pri big')}</div>`;
      pts = R.runs.flatMap(x => [x._p0].concat(x.steps.map(y => y._p))).filter(Boolean);
    } else if (s) {
      const prev = q.si === 0 ? r._p0 : r.steps[q.si - 1]._p;
      if (q.phase === 'roll') {
        const r0 = W.R.runs[q.ri], nx = r0.steps[q.si + 1], rl = s.roll;
        pts = [s._p, nx && nx._p].filter(Boolean); mode = 'seg';
        const PLK = { H: '수평 경사 — 바닥면에서 비스듬히 (동서↔남북)', VX: '수직 경사 — 동서 방향으로 비스듬히 오르내림', VZ: '수직 경사 — 남북 방향으로 비스듬히 오르내림', AX: '경사 아님 — 축 방향 그대로' };
        const why = rl.isoLook ? '선은 축 방향처럼 보이지만 옆에 빗금 삼각형이 있어 45° 경사로 봅니다' : rl.sure ? '빗금 삼각형으로 보아 "' + PLK[rl.pl].split(' —')[0] + '" 같습니다' : '빗금 삼각형을 못 찾았습니다 — 도면을 보고 골라 주세요';
        const din = dirBefore(q.ri, q.si), ea = {};
        Object.keys(rl.pq || {}).forEach(k => { const v = rollVec(rl, k); if (v && din) ea[k] = angOf(din, v); });
        const be = bomElb(); let pick = rl.pl, bnote = '';
        if (be && !s.rollPick) { // 도면 BOM에 45° 엘보가 없으면 90° 엘보(롤링)가 되는 면을 우선
          if (!be[45] && ea[pick] != null && Math.abs(ea[pick] - 90) > 1) { const k90 = Object.keys(ea).find(k => Math.abs(ea[k] - 90) < 1); if (k90) { pick = k90; bnote = ` · 도면 BOM에 45° 엘보가 없어 90° 엘보(롤링)가 되는 면을 골라 두었습니다`; } }
          else if (be[45] && !rl.sure) { const k45 = Object.keys(ea).find(k => Math.abs(ea[k] - 45) < 8); if (k45) pick = k45; }
          s.rollPick = pick;
        } else if (s.rollPick) pick = s.rollPick;
        title = branchNote + '파란 띠 구간이 비스듬한 배관(경사·롤링)입니다. 어느 면에서 기울었나요? <span class="wzt wzto">' + why + bnote + '</span>';
        body = `<div class="wzb">${Object.keys(rl.alts).map(k => btn('roll:' + k, PLK[k] + ' <span class="mut">(' + E(dirName(rl.alts[k])) + (ea[k] != null ? ' · ' + elbName(ea[k]) : '') + ')</span>', pick === k ? 'on' : (k === 'AX' ? 'ghost' : ''))).join('')}</div>
<p class="mut">빗금 삼각형: 바닥에 눕힌 삼각형 = 수평 경사, 세운 삼각형 = 수직 경사. 들어오는 배관과 직각인 면이면 <b>90° 엘보를 돌려서(롤링)</b> 붙이고, 같은 면이면 45° 등 각도 엘보입니다. 다음 질문에서 삼각형 두 변 길이를 넣으면 정확한 각도로 만듭니다.${be ? `<br>도면 BOM 엘보: 90° ${be[90]}개 · 45° ${be[45]}개` : ''}</p>`;
      } else if (q.phase === 'slope') {
        const rl = s.roll, g = rl.pq[rl.pl], js = rollSteps(q.ri, q.si), r0 = W.R.runs[q.ri];
        pts = [s._p, js.length ? r0.steps[js[js.length - 1]]._p : s._p]; mode = 'seg';
        const pa = Math.round(Math.atan2(Math.abs(g.b), Math.abs(g.a)) * 1800 / Math.PI) / 10;
        title = branchNote + `비스듬한 구간의 기울기: 빗금 삼각형의 두 변 길이(또는 각도)를 알면 넣어 주세요`;
        body = `<div class="row wzs"><label>${AXW[g.p]} 변 <input id="wzl1" type="number" inputmode="numeric" value="${s.rollLegs ? s.rollLegs[0] : ''}" style="font-size:20px;width:130px"></label><label>${AXW[g.q]} 변 <input id="wzl2" type="number" inputmode="numeric" value="${s.rollLegs ? s.rollLegs[1] : ''}" style="font-size:20px;width:130px"></label><span class="mut">또는</span><label>각도 <input id="wzla" type="number" inputmode="decimal" placeholder="°" value="${s.rollDeg || ''}" style="font-size:20px;width:90px"></label><button data-wz="slope" class="pri big">다음 ▶</button></div>
<div class="wzb">${btn('slope:45', '45° (두 변이 같음)')}${btn('slope:fig', '모름 — 그림 비율대로 (약 ' + pa + '°)', 'ghost')}</div>
<p class="mut">각도는 ${AXW[g.p]} 방향에서 ${AXW[g.q]} 쪽으로 기운 각도입니다. 한 변만 알면 그 칸만 넣으세요(두 변이 같다고 봄). ${js.length > 1 ? '이 경사 구간에는 플랜지 등 지점이 ' + js.length + '개 있어서, 다음 질문에서 배관을 따라 잰 길이를 하나씩 묻습니다.' : '두 변을 넣으면 대각 길이도 자동으로 계산합니다.'}</p>`;
      } else if (q.phase === 'type') {
        pts = [s._p];
        const lg = symGuess(q.ri, q.si, 'type'), bv = bomVt(npsAt(q.ri, q.si)), gv = lg ? lg.v : s.t === 'flange' ? 'flange' : s.vguess === 'check' ? 'check' : (bv || s.vguess);
        title = branchNote + '빨간 원 안의 표시는 무엇인가요?' + (lg ? ' <span class="wzt wzto">지난번 비슷한 모양을 "' + E(TYPEK[lg.v] || lg.v) + '"(으)로 고르셨습니다</span>' : s.vguess ? ' <span class="wzt">' + (s.vguess === 'check' ? '플랜지 ─ 체크 밸브 ─ 플랜지 모양으로 보임' : '밸브 모양으로 보임') + '</span>' : '');
        const on = v => (gv === v ? 'on' : '');
        body = `<div class="wzb">${btn('type:flange', '플랜지 연결', on('flange'))}${btn('type:gate', '게이트 밸브' + (s.vguess === 'gate' ? ' (플랜지형)' : ''), on('gate'))}${btn('type:globe', '글로브 밸브', on('globe'))}${btn('type:check', '체크 밸브' + (s.vguess === 'check' ? ' (플랜지형)' : ''), on('check'))}${btn('type:ball', '볼 밸브', on('ball'))}${btn('type:butterfly', '버터플라이 밸브', on('butterfly'))}${btn('type:ctrl', '제어 밸브', on('ctrl'))}${btn('type:none', '아무것도 아님', gv === 'none' ? 'on' : 'ghost')}</div>`;
      } else if (q.phase === 'vsize') {
        pts = [s._p];
        const cur = npsAt(q.ri, q.si);
        title = branchNote + `밸브 크기는 몇 인치인가요? (배관 ${nf(cur)})`;
        body = `<div class="wzb">${btn('vs:' + cur, '배관과 같음 (' + nf(cur) + ')', s.vnps && +s.vnps !== cur ? '' : 'on')}${QS.filter(v => v < cur).reverse().map(v => btn('vs:' + v, nf(v), +s.vnps === v ? 'on' : '')).join('')}</div>
        <p class="mut">도면 BOM이나 밸브 옆 크기 표시(예: 1/2")를 보고 고르세요. 밸브 앞뒤 플랜지도 이 크기로 들어갑니다.</p>`;
      } else if (q.phase === 'rsize') {
        pts = [s._p];
        const cur = npsAt(q.ri, q.si);
        title = branchNote + `레듀서로 보입니다. ${nf(cur)}에서 몇 인치로 바뀌나요?`;
        const smaller = QS.filter(v => v < cur).reverse(), bigger = QS.filter(v => v > cur).slice(0, 3), rl = labelsOnSegs(W).filter(L => L.b != null && L.ri === q.ri && Math.abs(L.si - q.si) <= 1 && s._p).sort((x, y) => Math.hypot(x.p[0] - s._p[0], x.p[1] - s._p[1]) - Math.hypot(y.p[0] - s._p[0], y.p[1] - s._p[1]))[0], rlz = rl ? (!s.exp && Math.abs(rl.a - cur) < 0.01 ? rl.b : s.exp && Math.abs(rl.b - cur) < 0.01 ? rl.a : null) : null, bz = rlz != null ? rlz : s.exp ? bomBigger(cur) : bomSmaller(cur, true), pick = s.exp ? (bz != null ? bz : bigger[0]) : bz != null && smaller.includes(bz) ? bz : smaller[0];
        if (bz != null) title += ` <span class="wzt">${rlz != null ? '도면 표기' : '도면 BOM'}: ${nf(Math.max(cur, bz))} × ${nf(Math.min(cur, bz))} 레듀서</span>`;
        if (s.exp) title += ' <span class="wzt">그림 모양: 진행 방향으로 커짐</span>';
        body = `<div class="wzb">${smaller.map(v => btn('rs:' + v, nf(cur) + ' → ' + nf(v), v === pick ? 'on' : '')).join('')}${bigger.map(v => btn('rs:' + v, nf(cur) + ' → ' + nf(v) + ' (커짐)', v === pick ? 'on' : 'ghost')).join('')}</div>
        <div class="wzb">${btn('rt:conc', '동심 (CONC)', (s.rt || 'conc') === 'conc' ? 'on' : 'ghost')}${btn('rt:ecc', '편심 (ECC)', s.rt === 'ecc' ? 'on' : 'ghost')}${btn('rs:none', '레듀서 아님', 'ghost')}</div>`;
      } else if (q.phase === 'branch') {
        pts = [s._p];
        title = branchNote + '여기서 배관이 갈라집니다. 갈라지는 쪽 배관 크기는?';
        const cur = npsAt(q.ri, q.si), lz = labelBranch(s.id), bz = lz != null && lz <= cur ? lz : teeEqGuess(cur) ? cur : bomSmaller(cur, false);
        if (lz != null && lz <= cur) title += ` <span class="wzt wzto">도면의 가지 배관에 ${nf(lz)} 표기가 있습니다</span>`;
        else if (bz != null) title += ` <span class="wzt">도면 BOM에 ${nf(bz)} 자재가 있습니다</span>`;
        body = `<div class="wzb">${btn('br:' + cur, '같은 크기 (' + nf(cur) + ')', bz == null || Math.abs(bz - cur) < 0.01 ? 'on' : '')}${QS.filter(v => v < cur).reverse().map(v => btn('br:' + v, nf(v), v === bz ? 'on' : '')).join('')}${btn('br:none', '갈라지는 곳 아님', 'ghost')}</div>`;
      } else if (q.phase === 'len') {
        pts = [prev, s._p]; mode = 'seg';
        const what = { elbow: '꺾이는 곳', flange: '플랜지', valve: '밸브 중심', tee: '갈라지는 곳', tee_in: '만나는 곳', reducer: '레듀서', end: '배관 끝', equip: '장치 노즐', inst: '계기' }[s.t] || '다음 지점';
        const rlg = rollOf(q.ri, q.si);
        const oc0 = s.ocr, rr = W.R.runs[q.ri], pv0 = q.si > 0 ? rr.steps[q.si - 1] : null, p00 = q.si === 0 ? rr._p0 : pv0 && pv0._p, hf0 = (x, xi, side) => { if (!x || x.t !== 'valve') return 0; if (x.f2f) return x.f2f.v / 2 + vGas(rr, xi, x); if (!oc0 || !faceDim(side === 'in' ? p00 : x._p, side === 'in' ? x._p : s._p, oc0, side)) return 0; const L = stdVLen(rr, xi, x); return L ? L / 2 + vGas(rr, xi, x) : 0; }, adj = Math.round((hf0(s, q.si, 'in') + hf0(pv0, q.si - 1, 'out')) * 10) / 10;
        const oc = oc0 && adj ? Object.assign({}, oc0, { v: Math.round((+oc0.v + adj) * 10) / 10 }) : oc0;
        title = branchNote + `두 빨간 원 사이(→ ${what}) 길이는 몇 mm 인가요?` + (rlg ? ' <span class="wzt">비스듬한 구간 — 배관을 따라 잰 길이</span>' : '') + (oc ? ` <span class="wzt wzto">도면에서 읽은 값 <b>${oc.v}</b>${adj ? ` (도면 ${oc0.v}은 플랜지 면까지 + 밸브 길이 절반·가스켓 ${adj})` : ''} (확신 ${oc.c}%)${oc.amb ? ' · 근처에 다른 숫자도 있음' : ''} — 맞으면 다음, 틀리면 고치세요</span>` : '');
        body = `<div class="row wzs"><input id="wzd" type="number" inputmode="numeric" placeholder="도면 치수 (예: ${s.d})" value="${oc ? oc.v : ''}" style="font-size:22px;width:300px"><button data-wz="len" class="pri big">다음 ▶</button>${btn('len:skip', '치수가 안 보임 (어림값 ' + s.d + ' 사용)', 'ghost')}</div>
        <div class="wzno"><span>파란 띠가 배관이 아닌가요?</span>${btn('cut', '✕ 이 구간은 배관이 아님 (점선·치수선 등)', 'warn')}</div>`;
      } else if (q.phase === 'end') {
        pts = [s._p];
        // 도면에 보이는 근거(플랜지 표시·캡 모양)가 지난번 고른 값보다 우선
        const le0 = symGuess(q.ri, q.si, 'end'), FLK = ['flange', 'blind', 'pump', 'vessel', 'drum', 'hx'];
        const le = le0 && !(s.flTick && !FLK.includes(le0.v)) && !(s.guess === 'cap' && le0.v !== 'cap') ? le0 : null;
        const seeN = s._p && (W.see || []).find(m => m.p && Math.hypot(m.p[0] - s._p[0], m.p[1] - s._p[1]) < 160);
        const bg0 = !le && s.guess !== 'cap' ? bomEndGuess(q.ri, q.si) : null, bg = bg0 && (!s.guess || (s.flTick && bg0 === 'blind')) && !(seeN && bg0 === 'blind') ? bg0 : null, ge = le ? le.v : bg || s.guess || (seeN ? 'open' : null);
        const eg = le ? '지난번 비슷한 모양을 "' + (ENDK[le.v] || le.v) + '"(으)로 고르셨습니다' : bg ? '도면 BOM에 아직 안 쓴 ' + ({ cap: '캡', blind: '블라인드 플랜지', flange: '플랜지' }[bg]) + '가 있습니다' : s.flTick && seeN ? '다른 장' + (seeN.sht ? '(' + seeN.sht + ')' : '') + '으로 이어지는 끝 — 플랜지 표시가 보여 열린 플랜지로 맞댑니다' : s.flTick ? '끝에 플랜지 표시가 보입니다 — 다른 장·장치와 맞대는 면' : seeN ? '다른 장' + (seeN.sht ? '(' + seeN.sht + ')' : '') + '으로 이어지는 끝 — 플랜지 표시는 안 보입니다' : { cap: '캡 모양(ㄷ)이 보입니다', flange: '밸브 바로 끝 — 플랜지로 계기·장치에 연결될 가능성' }[s.guess];
        title = branchNote + '배관이 여기서 끝납니다. 끝은 어떻게 되나요?' + (eg ? ' <span class="wzt' + (le ? ' wzto' : '') + '">' + E(eg) + '</span>' : '');
        const eo = v => (ge === v ? 'on' : '');
        body = `<div class="wzb">${btn('end:open', '기존 배관에 연결 / 용접', eo('open'))}${btn('end:cap', '캡', eo('cap'))}${btn('end:blind', '블라인드 플랜지', eo('blind'))}${btn('end:flange', '플랜지 (열림)', eo('flange'))}${btn('end:pump', '펌프', eo('pump'))}${btn('end:vessel', '베셀·탑', eo('vessel'))}${btn('end:drum', '드럼', eo('drum'))}${btn('end:hx', '열교환기', eo('hx'))}</div>${(() => { const own = dirBefore(q.ri, q.si).slice(1), g = elbGuess(q.ri, q.si); return `<div class="wzb wzelb"><span class="mut">꺾여서 끝남 (끝이 엘보 — 그 너머는 다음 장·기존 배관):</span>${DIRS.filter(D => D.slice(1) !== own).map(D => btn('end:elbow:' + D + (D === g ? ':g' : ''), '엘보 → ' + DIRL[D], D === g ? 'wzg' : '')).join('')}</div>`; })()}<div class="row wzs"><label>장치 번호 (장치일 때) <input id="wztag" placeholder="예: P-101A"></label></div>`;
      }
    }
    const pct = Math.round(idx / total * 100);
    P.ov('3D로 바꾸기 — ' + W.f.name, `<div class="wz">
 <div class="wzhd"><div class="wzbar"><i style="width:${q.phase === 'done' ? 100 : pct}%"></i></div><span class="mut">${q.phase === 'done' ? '완료' : idx + ' / ' + total}</span></div>
 <div class="wzmain"><div class="wzzb"><button data-wzz="in" title="확대">＋</button><button data-wzz="out" title="축소">－</button><button data-wzz="fit" title="질문 자리 맞춤">맞춤</button><button data-wzz="all" title="도면 전체">전체</button><span id="wzzp"></span><span class="wzzh">휠: 확대·축소 · 끌기: 이동</span></div><canvas id="wzcv" width="1100" height="560"></canvas><canvas id="wzmini" width="220" height="150"></canvas></div>
 <h3 class="wzq" id="wzq0">${title}</h3>${W._elbHint && q.phase === 'end' && W._elbHint === q.ri + ':' + q.si ? '<p class="wzfkn">빠진 엘보: 아래 <b>"엘보 → 방향"</b> 중 이 끝에서 꺾여 나가는 쪽을 고르세요 (도면에서 끝 너머 점선·다음 장 표시가 가는 방향).</p>' : ''}${W._fkNo && W._fkNo === q.ri + ':' + q.si + ':' + q.phase ? '<p class="wzfkn">플랜지가 아니라면 아래에서 맞는 것을 고르세요 (예: 기존 배관에 연결 / 용접, 캡, 소켓·나사 밸브). 고르면 그 자리 3D를 다시 만듭니다.</p>' : ''}${W.ocrRun ? `<p class="wzocrb">⏳ <span id="wzocr">${E(W.ocrMsg || '도면 치수 읽는 중…')}</span> — 다 읽으면 길이가 자동으로 채워집니다.</p>` : ''}${body}
 <div class="row wzft"><button data-wz="back"${W.hist.length ? '' : ' disabled'}>← 이전</button><span style="flex:1"></span>${B && !B.run && W.batchI != null ? '' /* 목록으로 = 오른쪽 위 '← 확인 목록' (같은 단추 두 개 두지 않음) */ : '<button data-att="back">그만두기</button>'}<button data-wz="adv" class="ghost">고급 편집</button></div>
 <div id="wzmsg" class="mut"></div></div>`);
    $('iso3').hidden = true; $('isop').hidden = true;
    const marks = q.phase === 'size' ? (R.cands || []).filter(c => dist2(c, R.runs[0]._p0) > 1) : null;
    W.ocrMark = q.phase === 'len' && s && s.ocr ? s.ocr : null;
    wView(pts.filter(Boolean), mode, marks);
    if (q.phase === 'done') wReviewBind();
    if (q.phase === 'size' && R.cands && R.cands.length > 1) wPick(pts.filter(Boolean), mode, marks);
    const d = $('wzd'); if (d) { d.focus(); d.onkeydown = e => { if (e.key === 'Enter') wAnswer('len'); }; }
  }
  const WHAT = { elbow: '엘보', flange: '플랜지', valve: '밸브', tee: '티', tee_in: '티(만남)', reducer: '레듀서', end: '끝', equip: '장치', inst: '계기' };
  const SRC = { ocr: ['도면 읽음', 'ok'], 'ocr-ok': ['도면 읽음·확인', 'ok'], fit: ['ASME 자동', 'fit'], user: ['직접 입력', 'us'], est: ['어림값', 'bad'] };
  // 끝 화면: 구간별 길이와 그 출처를 한눈에 보고 바로 고치기
  // 만들기 전에: 엘보 개수·각도를 도면 BOM과 비교
  function wElbCheck() {
    const be = bomElb(); if (!be) return '';
    const c = { 90: 0, 45: 0, x: 0 };
    W.R.runs.forEach(r => r.steps.forEach(x => { if (x.t !== 'elbow') return; const a = +x.eang || 90; if (Math.abs(a - 90) < 1) c[90]++; else if (Math.abs(a - 45) < 1) c[45]++; else c.x++; }));
    const ok = c[90] === be[90] && c[45] === be[45] && !c.x;
    return `<p class="${ok ? '' : 'wzocrb'}" style="margin:4px 0 8px">${ok ? '✓' : '⚠'} 엘보: 지금 경로 90° <b>${c[90]}</b> · 45° <b>${c[45]}</b>${c.x ? ' · 각도 맞춤 <b>' + c.x + '</b>' : ''} — 도면 BOM 90° <b>${be[90]}</b> · 45° <b>${be[45]}</b>${ok ? ' (같음)' : ' — 다릅니다. 경사 구간의 면(수평/수직)이나 빠진 꺾임을 확인하세요. 엘보는 크기별로 BOM에 따로 적혀 있을 수 있습니다.'}</p>`;
  }
  function wReview() {
    const rows = [];
    W.R.runs.forEach((r, ri) => r.steps.forEach((s, si) => {
      const src = SRC[s.auto] || (s.est ? SRC.est : SRC.user);
      const oc = s.ocr && s.auto !== 'ocr' && s.auto !== 'ocr-ok' && +s.ocr.v !== +s.d ? ` <span class="mut">(도면: ${s.ocr.v})</span>` : '';
      rows.push(`<tr data-wzrow="${ri}.${si}"><td>${ri + 1}-${si + 1}</td><td>${WHAT[s.t] || s.t}${s.rollSeg && s.legs ? ' <span class="mut">(경사: 변 ' + s.legs.join('·') + ' → 대각)</span>' : s.rollSeg ? ' <span class="mut">(경사 대각)</span>' : ''}${s.t === 'elbow' && s.eang && Math.abs(s.eang - 90) > 0.5 ? ' <span class="mut">' + s.eang + '°</span>' : ''}</td><td><input data-wzlen="${ri}.${si}" type="number" value="${E(String(s.d))}"> mm${oc}</td><td><span class="wzsrc ${src[1]}">${src[0]}${s.auto === 'ocr' && s.ocr ? ' ' + s.ocr.c + '%' : ''}</span></td></tr>`);
    }));
    const cnt = k => W.R.runs.reduce((a, r) => a + r.steps.filter(s => k.includes(s.auto || (s.est ? 'est' : 'user'))).length, 0);
    const no = cnt(['ocr', 'ocr-ok']), ne = cnt(['est']);
    const st = W.ocrRun ? '' : (W.ocrErr ? '<p class="mut">치수 자동 읽기를 못 했습니다 — 길이는 직접 넣은 값입니다.</p>' : '');
    return `${st}<p>도면에서 읽은 치수 <b>${no}곳</b>${ne ? ', 어림값 <b style="color:#b91c1c">' + ne + '곳</b>' : ''}. 줄을 누르면 위 그림에 그 구간이 보입니다. 틀린 길이는 바로 고치세요.</p>
<div class="wzrev"><table><thead><tr><th>구간</th><th>→ 지점</th><th>길이</th><th>출처</th></tr></thead><tbody>${rows.join('')}</tbody></table></div>`;
  }
  function wReviewBind() {
    document.querySelectorAll('[data-wzrow]').forEach(tr => {
      tr.onclick = e => {
        const [ri, si] = tr.dataset.wzrow.split('.').map(Number), r = W.R.runs[ri], s = r.steps[si], prev = si === 0 ? r._p0 : r.steps[si - 1]._p;
        document.querySelectorAll('[data-wzrow].on').forEach(x => x.classList.remove('on')); tr.classList.add('on');
        W.ocrMark = s.ocr || null; wView([prev, s._p].filter(Boolean), 'seg'); W.ocrMark = null;
      };
    });
    document.querySelectorAll('[data-wzlen]').forEach(inp => {
      inp.onchange = () => {
        const [ri, si] = inp.dataset.wzlen.split('.').map(Number), s = W.R.runs[ri].steps[si], n = +inp.value;
        if (!(n > 0)) { inp.value = s.d; return; }
        wSnap(); s.d = n; s.okLen = true; s.auto = s.ocr && +s.ocr.v === n ? 'ocr-ok' : 'user'; delete s.est; delete s.conf;
        const sp = inp.closest('tr').querySelector('.wzsrc'), src = SRC[s.auto]; sp.className = 'wzsrc ' + src[1]; sp.textContent = src[0];
      };
    });
  }
  /* ---------- ⑤ 기호 학습: 고른 답을 기호 모양과 함께 기억 → 다음에 비슷한 모양이면 미리 골라 둠 ---------- */
  const TYPEK = { flange: '플랜지 연결', gate: '게이트 밸브', globe: '글로브 밸브', check: '체크 밸브', ball: '볼 밸브', butterfly: '버터플라이 밸브', ctrl: '제어 밸브', none: '아무것도 아님' };
  const ENDK = { open: '기존 배관에 연결', cap: '캡', blind: '블라인드 플랜지', flange: '플랜지 (열림)', pump: '펌프', vessel: '베셀·탑', drum: '드럼', hx: '열교환기' };
  const SYMK = 'p3d_sym';
  const symLoad = () => { try { return JSON.parse(localStorage.getItem(SYMK) || '[]'); } catch (e) { return []; } };
  function symSig(ri, si) {
    if (!W.ext || !W.ext._pg) return null;
    const r = W.R.runs[ri], st = r && r.steps[si]; if (!st || !st._p) return null;
    const p = st._p, prev = si === 0 ? r._p0 : r.steps[si - 1]._p; if (!prev) return null;
    let ax = [p[0] - prev[0], p[1] - prev[1]]; const L = Math.hypot(ax[0], ax[1]) || 1; ax = [ax[0] / L, ax[1] / L];
    const R = 13, H = new Array(8).fill(0); let tot = 0, nf = 0, ex = [0, 0];
    W.ext._pg.segs.forEach(q => {
      const [a, b] = q, m = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2], v = [m[0] - p[0], m[1] - p[1]];
      if (Math.hypot(v[0], v[1]) > R) return;
      if (q.isFill) { nf++; return; }
      const d = [b[0] - a[0], b[1] - a[1]], l = Math.hypot(d[0], d[1]); if (l < 0.8 || l > 25) return;
      const along = Math.abs(d[0] * ax[0] + d[1] * ax[1]) / l; if (along > 0.97 && l > 10) return; // 배관 선 자체는 뺌
      let ang = Math.atan2(d[0] * ax[1] - d[1] * ax[0], d[0] * ax[0] + d[1] * ax[1]) * 180 / Math.PI; ang = ((ang % 180) + 180) % 180;
      H[Math.min(7, Math.floor(ang / 22.5))] += l; tot += l;
      ex[0] = Math.max(ex[0], Math.abs(v[0] * ax[0] + v[1] * ax[1])); ex[1] = Math.max(ex[1], Math.abs(v[0] * -ax[1] + v[1] * ax[0]));
    });
    if (tot < 3) return null;
    return { h: H.map(x => Math.round(x / tot * 1000) / 1000), t: Math.round(tot * 10) / 10, f: Math.min(nf, 20), e: ex.map(x => Math.round(x * 10) / 10) };
  }
  function symDist(a, b) { let d = 0; for (let i = 0; i < 8; i++) d += Math.abs(a.h[i] - b.h[i]); return d + Math.abs(Math.log((a.t + 1) / (b.t + 1))) * 0.6 + Math.abs(a.f - b.f) * 0.03 + (Math.abs(a.e[0] - b.e[0]) + Math.abs(a.e[1] - b.e[1])) * 0.02; }
  function symGuess(ri, si, kind) {
    const st = W.R.runs[ri].steps[si]; if (!st._sig) st._sig = symSig(ri, si) || 0; if (!st._sig) return null;
    let best = null; symLoad().forEach(m => { if (m.k !== kind) return; const d = symDist(st._sig, m.s); if (d < 0.32 && (!best || d < best.d)) best = { d, v: m.v }; });
    return best;
  }
  function symLearn(ri, si, kind, v) {
    try {
      const st = W.R.runs[ri].steps[si]; const sg = st._sig || symSig(ri, si); if (!sg) return;
      let L = symLoad().filter(m => !(m.k === kind && symDist(m.s, sg) < 0.08)); // 같은 모양은 새 답으로 바꿈
      L.push({ k: kind, v, s: sg, t: Date.now() }); if (L.length > 400) L = L.slice(-400);
      localStorage.setItem(SYMK, JSON.stringify(L));
    } catch (e) { }
  }
  /* 첨부 목록에서 언제든: 이 도면으로 만든 3D를 다시 ISO로 그려 원본과 나란히 (변환을 마친 뒤 창을 닫아도 다시 볼 수 있게) */
  async function compareFile(fid) {
    const f = (await P.fAll()).find(x => x.id === fid); if (!f) return;
    const made = P.getObjs().filter(o => o.src === 'iso:' + fid);
    if (!made.length) { P.ov('원본 ↔ 다시 만든 ISO — ' + f.name, `<div class="wz"><p>이 도면으로 만든 3D가 지금 작업에 없습니다. 먼저 <b>3D로 바꾸기</b>를 해 주세요.</p><div class="row wzft"><button data-att="back">← 첨부 목록</button></div></div>`); $('iso3').hidden = true; $('isop').hidden = true; return; }
    P.showIso(made[0].id);
    const sv = document.querySelector('#isob svg'), svg = sv ? sv.outerHTML : '<p class="mut">ISO를 만들지 못했습니다.</p>';
    const cv = document.createElement('canvas'); await P.drawFile(f, cv, 3200); const img = cv.toDataURL('image/png');
    P.ov('원본 ↔ 다시 만든 ISO — ' + f.name, `<div class="wzcmp"><div class="row wzft" style="margin:0 0 8px;border:0;padding:0"><button data-att="back">← 첨부 목록</button><button id="cmpiso2">ISO 화면에서 고치기·인쇄</button><span class="mut">그림을 누르면 크게 봅니다.</span></div>
<div class="cmpg"><figure><figcaption>원본 도면 (PDF)</figcaption><img src="${img}" alt="원본"></figure><figure><figcaption>3D에서 다시 만든 ISO</figcaption>${svg}</figure></div></div>`);
    $('iso3').hidden = true; $('isop').hidden = true;
    const b = $('cmpiso2'); if (b) b.onclick = () => P.showIso(made[0].id);
    document.querySelectorAll('.cmpg figure').forEach(g => g.onclick = () => g.classList.toggle('big'));
  }
  /* ---------- ⑫ 원본 도면 ↔ 다시 만든 ISO 나란히 ---------- */
  function wCompare() {
    if (!W.built || !W.built.length) return;
    P.showIso(W.built[0]);
    const sv = document.querySelector('#isob svg'), svg = sv ? sv.outerHTML : '<p class="mut">ISO를 만들지 못했습니다.</p>';
    const img = W.big.toDataURL('image/png');
    const cnt = { elbow: 0, tee: 0, valve: 0, reducer: 0, flange: 0, end: 0 }, len = { d: 0 };
    W.R.runs.forEach(r => r.steps.forEach(x => { if (x.t === 'tee_in') cnt.tee++; else if (cnt[x.t] != null) cnt[x.t]++; }));
    const it = P.bom(W.built), q = re => it.filter(x => re.test(x.code)).reduce((a, x) => a + x.q, 0);
    const pipeM = Math.round(q(/^PIPE$/) * 100) / 100;
    const rows = [['엘보', cnt.elbow, q(/^ELBOW/)], ['티', cnt.tee, q(/^TEE/)], ['밸브', cnt.valve, q(/V\/V$/)], ['레듀서', cnt.reducer, q(/^REDUCER/)], ['플랜지 (낱개)', '—', q(/FLANGE/)]];
    P.ov('원본 ↔ 다시 만든 ISO — ' + W.f.name, `<div class="wzcmp"><div class="row wzft" style="margin:0 0 8px;border:0;padding:0"><button data-wz="cmpback">← 결과 화면</button><button data-wz="cmpiso">ISO 화면에서 고치기·인쇄</button><span class="mut">그림을 누르면 크게 봅니다</span></div>
<div class="cmpg"><figure><figcaption>원본 도면 (PDF)</figcaption><img src="${img}" alt="원본"></figure><figure><figcaption>3D에서 다시 만든 ISO</figcaption>${svg}</figure></div>
<div class="wzrev" style="max-width:640px"><table><thead><tr><th>항목</th><th>원본에서 읽은 경로</th><th>다시 만든 ISO</th></tr></thead><tbody>${rows.map(([a, b, c]) => `<tr><td>${a}</td><td>${b}</td><td>${c}${b !== '—' && b !== c ? ' <span class="wzsrc bad">다름</span>' : ''}</td></tr>`).join('')}<tr><td>배관 길이</td><td>—</td><td>${pipeM} m</td></tr></tbody></table></div>
${W.bom ? '<p class="mut">도면 BOM과의 자세한 비교는 결과 화면의 "도면 BOM ↔ 3D 자재" 표에 있습니다.</p>' : ''}</div>`);
    $('iso3').hidden = true; $('isop').hidden = true;
    document.querySelectorAll('.cmpg figure').forEach(f => f.onclick = () => f.classList.toggle('big'));
  }
  const dist2 = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
  // 시작점 고르기: 초록 원(배관 끝)을 누르거나 빨간 원을 끌어다 놓으면 그 끝에서 다시 시작
  function wPick(pts, mode, marks) {
    const cv = $('wzcv'); if (!cv) return;
    cv.style.cursor = 'pointer'; cv.style.touchAction = 'none';
    const at = e => { const b = cv.getBoundingClientRect(); return [(e.clientX - b.left) * cv.width / b.width, (e.clientY - b.top) * cv.height / b.height]; };
    const near = c => { let best = null, bd = 1e9; W.R.cands.forEach(p => { const q = W.vt.T2(p), dd = Math.hypot(q[0] - c[0], q[1] - c[1]); if (dd < bd) { bd = dd; best = p; } }); return bd < 45 ? best : null; };
    let drag = false;
    cv.onpointerdown = e => { const c = at(e), s0 = W.vt.T2(W.R.runs[0]._p0); drag = Math.hypot(s0[0] - c[0], s0[1] - c[1]) < 30; if (drag) cv.setPointerCapture(e.pointerId); };
    cv.onpointermove = e => { if (drag) wView(pts, mode, marks, at(e)); else cv.style.cursor = near(at(e)) ? 'pointer' : 'default'; };
    cv.onpointerup = e => {
      const p = near(at(e)); const wasDrag = drag; drag = false;
      const m = $('wzmsg');
      if (!p) { if (wasDrag) wView(pts, mode, marks); if (m) m.textContent = '초록 원(배관 끝) 가까이에 놓아 주세요.'; return; }
      if (dist2(p, W.R.runs[0]._p0) < 1) { if (wasDrag) wView(pts, mode, marks); return; }
      wSnap(); W.startNear = p.slice();
      if (!wReroute()) { const h = JSON.parse(W.hist.pop()); W.R = h.R; W.q = h.q; W.startNear = h.startNear; wRender(); return; }
      wRender(); const m2 = $('wzmsg'); if (m2) m2.textContent = '시작점을 바꿨습니다. 맞으면 배관 크기를 고르세요.';
    };
  }
  function wAnswer(a) {
    const R = W.R, q = W.q, r = R.runs[q.ri], s = r && r.steps[q.si];
    if (a === 'back') { const h = W.hist.pop(); if (h) { const o = JSON.parse(h); W.R = o.R; W.q = o.q; if (o.excl) W.excl = o.excl; if (o.startAt != null) W.startAt = o.startAt; W.startNear = o.startNear; } wRender(); return; }
    if (a === 'adv') { const f = W.f; f.route = W.R; P.fPut(f).then(() => table(W.fid)); return; }
    if (a === 'build') { wBuild(); return; }
    const say = t => { const m = $('wzmsg'); if (m) m.textContent = t; };
    if (a === 'notpipe' || a === 'nextstart') {
      wSnap();
      W.startNear = null; if (a === 'notpipe') { const r0 = R.runs[0], s0 = r0.steps[0]; W.excl.push([r0._p0, (s0 && s0._p) || r0._p0]); W.startAt = 0; } else W.startAt = (R.startIdx || 0) + 1;
      if (!wReroute()) { const h = JSON.parse(W.hist.pop()); W.R = h.R; W.q = h.q; W.excl = h.excl; W.startAt = h.startAt; wRender(); say('남은 배관 선이 없습니다. "고급 편집"에서 직접 그려 주세요.'); return; }
      wRender(); say(a === 'notpipe' ? '그 선을 빼고 배관을 다시 찾았습니다.' : '다른 끝에서 시작합니다.'); return;
    }
    if (a === 'cut') {
      wSnap();
      if (q.ri === 0 && q.si === 0) { W.excl.push([r._p0, s._p]); W.startAt = 0; if (!wReroute()) { const h = JSON.parse(W.hist.pop()); W.R = h.R; W.q = h.q; W.excl = h.excl; W.startAt = h.startAt; wRender(); say('남은 배관 선이 없습니다.'); return; } wRender(); say('그 선을 빼고 배관을 다시 찾았습니다.'); return; }
      const gone = r.steps.splice(q.si);
      gone.forEach(g => { if (g.id) for (let k = R.runs.length - 1; k >= 0; k--) if (R.runs[k].start && R.runs[k].start.tee === g.id) wDropRun(k); });
      const ri = R.runs.indexOf(r);
      if (!r.steps.length) { wDropRun(ri); W.q = { ri, si: 0, phase: null }; }
      else { const last = r.steps[r.steps.length - 1]; if (last.t === 'elbow') { last.t = 'end'; last.okEnd = false; } W.q = { ri, si: Math.max(0, r.steps.length - 1), phase: null }; }
      wFirstPhase(); wRender(); say('그 구간을 뺐습니다. 배관은 앞 지점에서 끝납니다.'); return;
    }
    wSnap();
    const [k, v] = a.split(':');
    if ((k === 'type' || k === 'end') && s && !W.auto) symLearn(q.ri, q.si, k, v);
    if (k === 'roll') {
      const r0 = W.R.runs[q.ri], nx = r0.steps[q.si + 1];
      s.roll.pl = v; s.okRoll = true; s.rollPick = v;
      const flat = v === 'AX';
      if (flat) { s.to = s.roll.alts.AX; delete s.eang; delete s.e45; rollSteps(q.ri, q.si).forEach(j => { const x = r0.steps[j]; x.rollSeg = false; if (x.t === 'elbow') { delete x.eang; delete x.e45; } }); }
      else rollApply(q.ri, q.si, rollVec(s.roll, v, s.rollLegs));
      wAdvance(); wRender(); return;
    }
    if (k === 'slope') {
      const rl = s.roll, g = rl.pq[rl.pl]; let legs = null;
      s.slopeFig = false; if (v === '45') legs = [1, 1];
      else if (v === 'fig') { legs = [Math.abs(g.a), Math.abs(g.b)]; s.slopeFig = true; }
      else { let a1 = +$('wzl1').value, a2 = +$('wzl2').value, an = +$('wzla').value;
        if (a1 > 0 || a2 > 0) { if (!(a1 > 0)) a1 = a2; if (!(a2 > 0)) a2 = a1; legs = [a1, a2]; s.rollLegs = [a1, a2]; }
        else if (an > 0 && an < 90) { legs = [Math.cos(an * Math.PI / 180), Math.sin(an * Math.PI / 180)]; s.rollDeg = an; }
        else { W.hist.pop(); const m = $('wzmsg'); if (m) m.textContent = '변 길이나 각도를 넣거나, 아래 버튼을 고르세요.'; return; } }
      const vec = rollVec(rl, rl.pl, legs); rollApply(q.ri, q.si, vec); s.okSlope = true;
      // 경사 구간이 한 토막이고 두 변을 알면 대각 길이도 바로
      const js = rollSteps(q.ri, q.si); if (js.length === 1 && s.rollLegs) { const x = W.R.runs[q.ri].steps[js[0]]; x.d = Math.round(Math.hypot(s.rollLegs[0], s.rollLegs[1]) * 10) / 10; x.okLen = true; x.auto = 'user'; delete x.est; delete x.conf; }
      wAdvance(); wRender(); return;
    }
    if (k === 'size') { W.sizeAns = true; R.nps = +v; R.runs[0].nps = +v; const ln = $('wzln'), cl = $('wzcls'); if (ln) R.line_no = ln.value.trim(); if (cl) R.cls = +cl.value; const ce = $('wzce'); if (ce) { if (R.ce && ce.value !== R.ce) delete R.ceBy; /* 사용자가 직접 바꾸면 BOM 크기별 판단보다 우선 */ R.ce = ce.value; } wAdvance(); }
    else if (k === 'type') {
      if (v === 'none') { (W.dropped = W.dropped || []).push({ at: (q.ri + 1) + '-' + (q.si + 1), z: npsAt(q.ri, q.si) }); const nx = r.steps[q.si + 1]; if (nx) { nx.d = (+nx.d || 0) + (+s.d || 0); nx.okLen = false; } r.steps.splice(q.si, 1); W.q.phase = null; wFirstPhase(); }
      else { if (v === 'flange') { s.t = 'flange'; delete s.vt; } else { s.t = 'valve'; s.vt = v; s.conn = 'flg'; } s.okType = true; wAdvance(); }
    }
    else if (k === 'vs') { s.vnps = +v; s.okVsize = true; wAdvance(); }
    else if (k === 'rt') { W.hist.pop(); s.rt = v; wRender(); return; }
    else if (k === 'rs') {
      if (v === 'none') { (W.dropped = W.dropped || []).push({ at: (q.ri + 1) + '-' + (q.si + 1), z: npsAt(q.ri, q.si) }); const nx = r.steps[q.si + 1]; if (nx) { nx.d = (+nx.d || 0) + (+s.d || 0); nx.okLen = false; } r.steps.splice(q.si, 1); W.q.phase = null; wFirstPhase(); }
      else { s.nps2 = +v; s.rt = s.rt || 'conc'; s.okRed = true; wAdvance(); }
    }
    else if (k === 'br') {
      if (v === 'none') { // 티가 아니면: 이 티에서 시작한 갈라진 배관을 지움
        const id = s.id; s.t = 'flange'; s.okType = false; delete s.id; delete s.branch; delete s.nps2;
        const nx = r.steps[q.si + 1]; if (nx) { nx.d = (+nx.d || 0) + (+s.d || 0); nx.okLen = false; } r.steps.splice(q.si, 1); R.runs = R.runs.filter(x => !(x.start && x.start.tee === id)); W.q.phase = null; wFirstPhase();
      } else { s.nps2 = +v; s.okBranch = true; R.runs.forEach(x => { if (x.start && x.start.tee === s.id) x.nps = +v; }); wAdvance(); }
    }
    else if (k === 'len') {
      if (v !== 'skip') { const el = $('wzd'), n = +(el && el.value); if (!(n > 0)) { W.hist.pop(); const m = $('wzmsg'); if (m) m.textContent = '숫자를 입력해 주세요. 치수가 안 보이면 "치수가 안 보임"을 누르세요.'; return; } s.d = n; delete s.conf; delete s.est; s.auto = s.ocr && +s.ocr.v === n ? 'ocr-ok' : 'user'; } else s.auto = 'est';
      s.okLen = true; wAdvance();
    }
    else if (k === 'end') {
      const tag = (($('wztag') || {}).value || '').trim();
      if (v === 'elbow') { /* 끝 = 엘보: 이 구간 끝에서 꺾고, 엘보 중심-끝(B16.9)만큼 가서 열린 끝(용접으로 다음 장·기존 배관과 맞댐) */
        const to = a.split(':')[2], n = npsAt(q.ri, q.si), A = fitHalf('elbow', n, null, null, r, q.si); s.t = 'elbow'; s.to = to; delete s.end; delete s.guess; s.okEnd = true; s._elbEnd = 1;
        r.steps.splice(q.si + 1, 0, { t: 'end', d: Math.round((A || 1.5 * 25.4 * n) * 10) / 10, end: 'open', okLen: true, okEnd: true, auto: 'fit', _p: s._p, _wd: [1], _pt: 1, _elbEnd: 1 }); s.okLen = s.okLen; wAdvance(); wRender(); return; }
      if (['pump', 'vessel', 'drum', 'hx'].includes(v)) { s.t = 'equip'; s.kind = v; s.tag = tag || ({ pump: 'P', vessel: 'V', drum: 'D', hx: 'E' }[v] + '-?'); s.nozzle = v === 'pump' ? 'SUC' : 'N1'; }
      else s.end = v;
      s.okEnd = true; wAdvance();
    }
    wRender();
  }
  function wJoinUI() {
    const el = $('wzjoin'); if (!el) return;
    const tt = W.title || {}, sh = W.f.sheet || {};
    let h = W.clsCode ? `<p>📋 라인 번호에서 클래스 <b>${E(W.clsCode)}</b>를 찾아 자재 사양(재질·등급·가스켓·볼트)을 적용했습니다.</p>` : '';
    const info = (sh.ln ? '라인 <b>' + E(sh.ln) + '</b>' : '라인 번호 없음') + (sh.sht ? ' · ' + sh.sht + '/' + (sh.of || '?') + '장' : '');
    if (W.placed && W.placed.kind === 'join') h += `<p>🔗 ${info} — <b>${E(W.placed.lab)}</b>에 이 장의 ${E(W.placed.e)} 쪽을 맞춰 이어 붙였습니다.</p>`;
    else if (W.placed && W.placed.kind === 'xyz') h += `<p>📍 ${info} — ${E(W.placed.lab)} 를 실제 좌표 E ${W.placed.E} · N ${W.placed.N} · EL ${W.placed.EL} 에 놓았습니다.</p>`;
    else if (W.cands && W.cands.length) h += `<p>🔗 ${info} — 같은 라인의 다른 장이 있습니다. 아래에서 이을 곳을 고르세요.</p>`;
    else if (sh.of > 1) h += `<p class="mut">🔗 ${info} — 같은 라인의 다른 장을 3D로 만들면 끝끼리 자동으로 이어 붙입니다 (방향·크기가 맞는 끝).</p>`;
    if (W.cands && W.cands.length) h += `<div class="row wzs"><label>이어 붙일 곳 <select id="wzjsel">${opt([[-1, '잇지 않음 (따로 둠)']].concat(W.cands.slice(0, 12).map((c, i) => [i, '이 장 ' + c.e.lab + ' → ' + c.lab])), W.placed && W.placed.kind === 'join' ? W.placed.i : -1)}</select></label><button data-wz="join">적용</button></div>`;
    // 좌표 맞춤
    const nodes = nodesOf(W.R), co = (W.coords || [])[0];
    let pre = null;
    if (co) { let best = null, bd = 120; nodes.forEach(n => { const d = Math.hypot(n.p[0] - co.p[0], n.p[1] - co.p[1]); if (d < bd) { bd = d; best = n; } }); if (best) pre = { n: best, co }; }
    const xv = W.placed && W.placed.kind === 'xyz' ? W.placed : pre ? { id: pre.n.id, E: pre.co.e ?? '', N: pre.co.n ?? '', EL: pre.co.el ?? '' } : { id: nodes[0] && nodes[0].id, E: '', N: '', EL: '' };
    h += `<details class="wzraw"${pre || (W.placed && W.placed.kind === 'xyz') ? ' open' : ''}><summary>📍 실제 좌표(E·N·EL)에 놓기${pre ? ' — 도면에서 좌표를 읽었습니다: ' + E(pre.co.t) : ''}</summary>
<div class="row wzs"><label>기준점 <select id="wzxn">${opt(nodes.map(n => [n.id, n.lab]), xv.id)}</select></label><label>E (mm) <input id="wzxe" type="number" value="${xv.E}" style="width:110px"></label><label>N (mm) <input id="wzxnn" type="number" value="${xv.N}" style="width:110px"></label><label>EL (mm) <input id="wzxel" type="number" value="${xv.EL}" style="width:110px"></label><button data-wz="xyz">좌표에 놓기</button></div>
<p class="mut">좌표가 있는 장끼리는 따로 잇지 않아도 제자리에 맞춰집니다. E는 동쪽(+X), N은 북쪽, EL은 높이입니다.</p></details>`;
    el.innerHTML = h;
  }
  async function wPlace(a) {
    const say = t => { const m = $('wzjoin'); if (m) m.insertAdjacentHTML('beforeend', '<p class="wzocrb">' + E(t) + '</p>'); };
    if (a === 'join') {
      const i = +$('wzjsel').value;
      if (i < 0) { W.shift = null; W.placed = null; }
      else { const c = W.cands[i]; W.shift = c.shift; W.placed = { kind: 'join', lab: c.lab, e: c.e.lab, i }; }
    } else {
      const n = nodesOf(W.R).find(x => x.id === $('wzxn').value), E1 = +$('wzxe').value, N1 = +$('wzxnn').value, EL = +$('wzxel').value;
      if (!n || ![$('wzxe').value, $('wzxnn').value, $('wzxel').value].every(v => v !== '' && isFinite(+v))) return say('E·N·EL 세 값을 모두 넣어 주세요.');
      const tgt = [E1, EL, -N1]; W.shift = [0, 1, 2].map(i => Math.round((tgt[i] - n.c[i]) * 10) / 10); W.placed = { kind: 'xyz', lab: n.lab, id: n.id, E: E1, N: N1, EL };
    }
    await wBuild();
  }
  // 도면 BOM ↔ 3D 자재 비교
  const CATK = { PIPE: '배관', 'ELBOW 90': '90° 엘보', 'ELBOW 45': '45° 엘보', 'ELBOW X': '각도 맞춤 엘보 (도면 BOM과 확인)', ELBOW: '엘보', TEE: '티', REDUCER: '레듀서', CAP: '캡', OLET: '올렛', FLANGE: '플랜지', 'BLIND FLANGE': '블라인드 플랜지', GASKET: '가스켓', 'STUD/BOLT': '스터드 볼트', 'GATE V/V': '게이트 밸브', 'GLOBE V/V': '글로브 밸브', 'CHECK V/V': '체크 밸브', 'BALL V/V': '볼 밸브', 'BFLY V/V': '버터플라이 밸브', 'PLUG V/V': '플러그 밸브', 'CONTROL V/V': '제어 밸브', VALVE: '밸브', NIPPLE: '니플', 'SWAGE NIPPLE': '스웨지 니플', COUPLING: '커플링', STRAINER: '스트레이너', UNION: '유니언', OLET: '올렛' };
  function bomCompare(bom, items) {
    const O = window.P3DOCR, rows = {}, key = (c, z, z2) => c + '|' + (z == null ? '?' : z) + (z2 ? 'x' + z2 : '');
    const put = (c, z, z2, side, q) => { if (!c) return; const k = key(c, z, z2); const r = rows[k] = rows[k] || { c, z, z2, d: 0, m: 0, dn: 0 }; if (side === 'd' && (q == null || isNaN(q))) r.nq = 1; else r[side] += q || 0; if (side === 'd') r.dn++; };
    const ek = (c, t) => c !== 'ELBOW' ? c : /롤링/.test(t) ? 'ELBOW X' : /45/.test(t) ? 'ELBOW 45' : 'ELBOW 90'; // 엘보는 각도별로
    bom.rows.forEach(r => { if (r.cat === 'SUPPORT') return; if (r.cat === 'OLET') { put('OLET', r.size2 || r.size, null, 'd', r.qty); return; } const sw = /SWAGE/.test(r.cat || '') && r.size2; /* 스웨지 니플은 3D에서 동심 레듀서로 그림 → 같은 줄로 대조 */ put(sw ? 'REDUCER' : ek(r.cat, (r.code || '') + ' ' + (r.desc || '')), r.size, r.cat === 'REDUCER' || sw ? r.size2 : null, 'd', r.qty == null ? NaN : r.qty); });
    (items || []).forEach(it => {
      if (it.code === 'PIPE SUPPORT') return;
      let c = /STRAINER/.test(it.code) ? 'STRAINER' : O.catOf(it.code); if (!c) return;
      c = ek(c, it.desc || '');
      const sz = String(it.size || ''), parts = sz.split('X');
      let z = O.sizeNum(parts[0]), z2 = null;
      if (c === 'REDUCER' && parts[1]) z2 = O.sizeNum(parts[1]);
      if (c === 'TEE') z2 = null;
      if (c === 'OLET' && parts[1]) z = O.sizeNum(parts[1]); /* 올렛은 가지(출구) 크기로 대조 */
      put(c, z, z2, 'm', it.q);
    });
    // 도면에 '밸브'로만 읽힌 줄은 같은 크기의 3D 밸브와 맞춤
    Object.values(rows).filter(r => r.c === 'VALVE' && r.dn).forEach(r => { Object.values(rows).filter(x => / V\/V$/.test(x.c) && !x.dn && x.z === r.z).forEach(x => { r.m += x.m; x.m = 0; x.merged = 1; }); });
    const list = Object.values(rows).filter(r => !(r.merged && !r.m));
    list.forEach(r => {
      if (r.nq) r.st = 'q';
      else if (!r.dn) r.st = 'extra';
      else if (r.c === 'PIPE') { r.m = Math.round(r.m * 100) / 100; r.st = r.m <= r.d + 0.3 && r.m >= r.d - Math.max(1, r.d * 0.5) ? 'ok' : 'diff'; }
      else r.st = Math.abs(r.d - r.m) < 0.01 ? 'ok' : 'diff';
      if (r.c === 'NIPPLE' && !r.m && r.st === 'diff') r.st = 'nip';
    });
    const ord = Object.keys(CATK);
    list.sort((a, b) => (ord.indexOf(a.c) + 1 || 99) - (ord.indexOf(b.c) + 1 || 99) || (b.z || 0) - (a.z || 0));
    return list;
  }
  function bomHtml(list) {
    const ST = { ok: ['✓ 같음', 'ok'], diff: ['차이', 'bad'], extra: ['도면에 없음', 'us'], q: ['수량 못 읽음', 'us'], nip: ['3D는 배관으로', 'fit'] };
    const nd = list.filter(r => r.st === 'diff').length;
    return `<h3 class="wzq" style="font-size:17px">도면 BOM ↔ 3D 자재 ${nd ? `<span class="wzsrc bad">다른 곳 ${nd}개</span>` : '<span class="wzsrc ok">모두 맞음</span>'}</h3>
<div class="wzrev"><table><thead><tr><th>품목</th><th>크기</th><th>도면 BOM</th><th>3D</th><th>결과</th></tr></thead><tbody>${list.map(r => {
      const u = r.c === 'PIPE' ? ' m' : '', zz = r.z == null ? '?' : nf(r.z) + (r.z2 ? ' × ' + nf(r.z2) : ''), diff = r.st === 'diff' && r.c !== 'PIPE' ? ` (${r.m - r.d > 0 ? '+' : ''}${r.m - r.d})` : '';
      return `<tr><td>${E(CATK[r.c] || r.c)}</td><td>${zz}</td><td>${r.dn ? (r.nq ? (r.d ? r.d + ' + ?' : '?') : r.d + u) : '-'}</td><td>${r.m ? r.m + u : '-'}</td><td><span class="wzsrc ${ST[r.st][1]}">${ST[r.st][0]}${diff}</span></td></tr>`; }).join('')}</tbody></table></div>
<p class="mut">BOM은 도면 그림에서 읽은 값이라 틀릴 수 있습니다. 배관은 BOM이 구매 길이(올림)라 3D가 조금 짧아도 같음으로 봅니다. 니플은 3D에서 짧은 배관으로 들어갑니다.</p>`;
  }
  function wBomSec() {
    if (!W || !W.built) return '';
    if (W.ocrRun) return '<p class="wzocrb">⏳ 도면 BOM을 읽는 중입니다… 다 읽으면 여기에 3D 자재와 비교표가 나옵니다.</p>';
    if (!W.bom) return W.words ? '<p class="mut">이 도면에서는 BOM 표를 찾지 못했습니다 (CODE·SIZE 머리글이 있는 표를 찾습니다).</p>' : '';
    const raw = `<details class="wzraw"><summary>도면에서 읽은 BOM ${W.bom.rows.length}줄 보기 · 잘못 읽은 값 고치기</summary><div class="wzrev"><table><thead><tr><th>CODE (읽은 글자)</th><th>품목</th><th>크기</th><th>수량</th></tr></thead><tbody>${W.bom.rows.map((x, i) => `<tr><td>${E(x.code)}</td><td><select data-bq="${i}:cat">${opt([['', '(제외)']].concat(Object.keys(CATK).map(k => [k, CATK[k]])), x.cat)}</select></td><td><select data-bq="${i}:size">${opt([['', '?']].concat(QS.map(v => [v, nf(v)])), x.size == null ? '' : x.size)}</select>${x.cat === 'REDUCER' ? ` × <select data-bq="${i}:size2">${opt([['', '?']].concat(QS.map(v => [v, nf(v)])), x.size2 == null ? '' : x.size2)}</select>` : ''} <span class="mut">${E(x.sizeTxt)}</span></td><td><input data-bq="${i}:qty" type="number" step="any" value="${x.qty == null ? '' : x.qty}" style="width:80px"></td></tr>`).join('')}</tbody></table></div></details>`;
    try { return bomHtml(bomCompare(W.bom, P.bom(W.built))) + raw; } catch (e) { return '<p class="mut">BOM 비교를 못 했습니다 (' + E(e.message) + ').</p>'; }
  }
  /* ---------- ③ 여러 장 잇기 · ④ 좌표 맞춤 ---------- */
  const normLn = t => String(t || '').toUpperCase().replace(/[^A-Z0-9]/g, '').replace(/O/g, '0');
  const DIRV = k => P.DIR[k];
  const negK = k => P.keyOf(P.DIR[k].clone().negate());
  // 이 장의 열린 끝 (캡·블라인드·장치로 끝난 곳은 제외)
  function openEnds(R) {
    const out = [];
    R.runs.forEach((r, ri) => {
      if (!(r.start && r.start.tee) && r._c0 && r._d0) out.push({ id: ri + '.s', p: r._p0, c: r._c0, out: negK(r._d0), nps: +r._nps0 || +R.nps, lab: (ri + 1) + '번 배관 시작' });
      r.steps.forEach((s2, si) => { if (s2.t === 'end' && s2._c && !['cap', 'blind'].includes(s2.end)) out.push({ id: ri + '.' + si, p: s2._p, c: s2._c, out: s2._din, nps: +s2._nps || +R.nps, lab: (ri + 1) + '번 배관 끝' }); });
    });
    return out;
  }
  // 경로의 모든 점 (좌표 넣을 기준점 고르기용)
  function nodesOf(R) {
    const out = [];
    R.runs.forEach((r, ri) => {
      if (r._c0) out.push({ id: ri + '.s', p: r._p0, c: r._c0, nps: +r._nps0 || 0, lab: (ri + 1) + '-시작' });
      r.steps.forEach((s2, si) => { if (s2._c) out.push({ id: ri + '.' + si, p: s2._p, c: s2._c, nps: s2._nps, lab: (ri + 1) + '-' + (si + 1) + ' ' + (WHAT[s2.t] || s2.t) }); });
    });
    return out;
  }
  async function joinCands(ends, me) {
    const files = await P.fAll(), objs = P.getObjs(), res = [];
    files.forEach(f => {
      const sh = f.sheet; if (!sh || f.id === W.fid || !me.ln || normLn(sh.ln) !== normLn(me.ln)) return;
      const ref = sh.ref && objs.find(o => o.id === sh.ref.id && o.src === 'iso:' + f.id); if (!ref) return;
      const dv = [0, 1, 2].map(i => ref.pos[i] - sh.ref.pos[i]); // 그 장을 나중에 옮겼으면 그만큼
      ends.forEach(e => sh.ends.forEach(t => {
        if (!e.out || !t.out || DIRV(e.out).dot(DIRV(t.out)) > -0.9) return;
        if (e.nps && t.nps && Math.abs(e.nps - t.nps) > 0.01) return;
        let sc = 1 + (e.id.startsWith('0.') ? 0.5 : 0) + (String(t.id || '').startsWith('0.') ? 0.5 : 0); // 본 배관(첫 줄기) 끝을 우선
        if (me.sht && sh.sht) { if (Math.abs(me.sht - sh.sht) === 1) sc += 2; else sc -= 1; }
        if (e.to && sh.sht) sc += e.to === sh.sht ? 5 : -3;
        if (t.to && me.sht) sc += t.to === me.sht ? 5 : -3;
        const tc = [0, 1, 2].map(i => t.c[i] + dv[i]);
        res.push({ e, t, f, sc, shift: [0, 1, 2].map(i => Math.round((tc[i] - e.c[i]) * 10) / 10), lab: (sh.sht ? sh.sht + '/' + (sh.of || '?') + '장 ' : '') + '(' + f.name + ') ' + t.lab });
      }));
    });
    res.sort((a, b) => b.sc - a.sc);
    return res;
  }
  /* 끝 너머 인라인 부품 종류: 도면 BOM의 남은 항목으로 (몸통 → 스트레이너/밸브, 테이퍼 → 스웨지·레듀서 크기) */
  function inlResolve() {
    const bm = W.bom && W.bom.rows || [], has = re => bm.some(x => re.test((x.cat || '') + ' ' + (x.desc || '')));
    const conv = (bx, nIn) => { let n = nIn; return (bx.items || []).map(it => {
      if (it.k === 'taper') { const rw = bm.find(x => /SWAGE|REDUCER/i.test(x.cat || '') && x.size2 && Math.abs(+x.size - n) < 0.01) || bm.find(x => /SWAGE|REDUCER/i.test(x.cat || '') && x.size2);
        const z = P.SZ.map(q => +q[0]), n2 = rw ? +(Math.abs(+rw.size - n) < 0.01 ? rw.size2 : rw.size) : (z[Math.max(0, z.indexOf(n) - 1)] || n);
        const o = { t: 'reducer', n1: n, n2, note: rw ? '' : '스웨지·레듀서 크기 확인 필요 (도면 BOM에 없음)' }; n = n2; return o; }
      if (has(/STRAINER/i)) return { t: 'strainer' };
      return { t: 'valve', vt: 'gate', note: '도면 기호 확인 필요 — 끝 너머 인라인 부품을 밸브로 둠' }; }); };
    W.R.runs.forEach((r, ri) => {
      if (r.startInl) r.startInlT = conv(r.startInl, +r.nps || +W.R.nps); else delete r.startInlT;
      r.steps.forEach((s, si) => { if (s.t === 'end' && s.inl) {
        /* 스웨지가 바깥 끝에 있는데 이 배관 크기가 스웨지 작은 쪽과 같으면(스웨지 옆 "2\"X1\"" 표기를 배관 크기로 읽음) 안쪽은 큰 쪽 */
        const sw = (s.inl.items || []).some(x => x.k === 'taper') && bm.find(x => /SWAGE|REDUCER/i.test(x.cat || '') && x.size2 && Math.abs(+x.size2 - npsAt(ri, si)) < 0.01);
        if (sw && !r.steps.some(x => x.t === 'reducer') && !(r.start && r.start.tee && false)) { r.nps = +sw.size; r.npsInl = 1; }
        s.inlT = conv(s.inl, npsAt(ri, si)); } else delete s.inlT; });
    });
  }
  async function wBuild() {
    prepBuild(); /* 시작 끝 블라인드(도면 BOM에 남은 블라인드) · 끝 너머 인라인 부품 */
    const b = buildRoute(W.R, W.src);
    { const ol = oletize(b.objs, W.bom); if (ol.length) (b.notes = b.notes || []).push({ lv: 'info', msg: '도면 BOM의 올렛 ' + ol.length + '개를 가지 자리에 넣었습니다 (' + ol.map(o => nf(o.nps) + '×' + nf(o.nps2)).join(', ') + ')' }); (W.userAdds || []).forEach(m => (b.notes = b.notes || []).push({ lv: 'info', msg: '직접 넣음: ' + m })); (W.ventNote || []).forEach(m => (b.notes = b.notes || []).push({ lv: 'warn', msg: m + ' — 위치·방향 확인', p: ((W.ventPts || []).find(v => v.msg === m) || {}).p })); } W.bErrs = (b.errs || []).concat(b.notes || []);
    const tt = W.title || {}, me = { ln: W.R.line_no || tt.line_no || '', sht: tt.sht || null, of: tt.of || null };
    const ends = openEnds(W.R);
    // 도면에서 읽은 'SEE 2/3' 표시를 가까운 끝에 붙임
    (W.see || []).forEach(m => { let best = null, bd = 160; ends.forEach(e => { const d = Math.hypot(e.p[0] - m.p[0], e.p[1] - m.p[1]); if (d < bd) { bd = d; best = e; } }); if (best) best.to = m.sht; });
    W.cands = await joinCands(ends, me);
    if (W.shift === undefined) {
      W.shift = null; W.placed = null;
      const c0 = W.cands[0], c1 = W.cands[1];
      if (c0 && (!c1 || c0.sc > c1.sc)) { W.shift = c0.shift; W.placed = { kind: 'join', lab: c0.lab, e: c0.e.lab, i: 0 }; }
      else if (c0 && c1) W.joinTie = W.cands.filter(c => c.sc === c0.sc).length; /* 이을 끝 후보가 같은 점수 — 'SEE DWG' 표시를 못 읽어 어느 끝인지 모름 → 묻기 */
    }
    if (W.joinTie && !W.placed) (b.notes = b.notes || []).push({ lv: 'warn', msg: '같은 라인의 다른 장과 이을 끝 후보가 ' + W.joinTie + '개로 같습니다 (SEE DWG 표시를 못 읽음) — 이 장 검토 화면의 "이어 붙일 곳"에서 고르세요' }); W.bErrs = (b.errs || []).concat(b.notes || []);
    if (W.shift) b.objs.forEach(o => { if (o.pos) o.pos = o.pos.map((v, i) => Math.round((v + W.shift[i]) * 10) / 10); });
    P.removeWhere(o => o.src === W.src);
    if (b.objs.length) P.loadModel(Object.assign(b, { name: W.f.name.replace(/\.pdf$/i, ''), keepPos: !!W.shift }));
    const made = P.getObjs().filter(o => o.src === W.src);
    const f = W.f; f.route = W.R;
    if (made.length && b.objs.length) {
      const off = [0, 1, 2].map(i => made[0].pos[i] - b.objs[0].pos[i] + (W.shift ? W.shift[i] : 0));
      f.sheet = { ln: me.ln, sht: me.sht, of: me.of, ends: ends.map(e => ({ id: e.id, c: e.c.map((v, i) => v + off[i]), out: e.out, nps: e.nps, to: e.to || null, lab: e.lab })), ref: { id: made[0].id, pos: made[0].pos.slice() } };
    }
    P.fPut(f);
    const ids = made.filter(o => !o.ex).map(o => o.id);
    P.ov('3D로 바꾸기 — 완료', `<div class="wz"><h3 class="wzq">3D를 만들었습니다 (부품 ${b.objs.length}개).</h3>
${b.errs.length ? `<p class="mut">맞지 않는 곳이 ${b.errs.length}군데 있습니다 (예: 앞 부품과 길이가 겹침). 3D를 보고 이상하면 "이전 단계로" 돌아가 길이를 고치거나, 고급 편집에서 확인하세요.</p>` : ''}
<div class="wzb"><button data-wz="see3d" class="pri big">3D로 보기</button><button data-wz="seeiso" class="big">원본 ↔ 다시 만든 ISO 나란히</button></div>
<div id="wzjoin"></div><div id="wzrv"></div><div id="wzbom"></div>
<div class="row wzft"><button data-wz="again">← 이전 단계로 (답 고치기)</button><span style="flex:1"></span><button data-wz="adv" class="ghost">고급 편집</button></div></div>`);
    $('iso3').hidden = true; $('isop').hidden = true;
    W.built = ids; W.atBuild = true;
    try { W.clsCode = P.clsAuto ? P.clsAuto(ids) : null; } catch (e) { W.clsCode = null; }
    wJoinUI();
    rvShow();
    if (!W.auto) accSave(W);
    const bx = $('wzbom'); if (bx) { bx.innerHTML = wBomSec(); bx.onchange = e => { const t = e.target.closest('[data-bq]'); if (!t) return; const [i, k] = t.dataset.bq.split(':'), row = W.bom.rows[+i]; const v = t.value; row[k] = k === 'cat' ? v : (v === '' ? null : +v); const op = bx.querySelector('details').open; bx.innerHTML = wBomSec(); if (op) bx.querySelector('details').open = true; }; }
    if (W.ocrRun) { const w0 = W, t = setInterval(() => { if (W !== w0 || !$('wzbom')) return clearInterval(t); if (!w0.ocrRun) { clearInterval(t); $('wzbom').innerHTML = wBomSec(); rvShow(); accSave(w0); } }, 1000); }
  }
  function wClick(e) {
    const b = e.target.closest('[data-wz]'); if (!b || !W) return;
    const a = b.dataset.wz;
    if (a === 'see3d') { P.focus(P.getObjs().filter(o => o.src === W.src).map(o => o.id)); return; }
    if (a === 'seeiso') { wCompare(); return; }
    if (a === 'cmpback') { wBuild(); return; }
    if (a === 'cmpiso') { if (W.built && W.built.length) P.showIso(W.built[0]); return; }
    if (a === 'again') { W.q = { ri: 0, si: 0, phase: 'done' }; wRender(); return; }
    if (a === 'join' || a === 'xyz') { wPlace(a); return; }
    wAnswer(a);
  }
  document.getElementById('isob').addEventListener('click', wClick);
  const wcss = document.createElement('style');
  wcss.textContent = `.wz{max-width:1150px;margin:0 auto}.wzhd{display:flex;align-items:center;gap:10px;margin-bottom:8px}.wzbar{flex:1;height:8px;background:#e2e8f0;border-radius:4px;overflow:hidden}.wzbar i{display:block;height:100%;background:#0f766e}
.wzzb{position:absolute;left:8px;top:8px;z-index:2;display:flex;gap:4px;align-items:center;background:rgba(255,255,255,.92);border:1px solid #cbd5e1;border-radius:6px;padding:3px 6px;font-size:12px}.wzzb button{padding:2px 8px;border:1px solid #cbd5e1;border-radius:5px;background:#fff;cursor:pointer;font-size:13px}.wzzb button:hover{background:#f1f5f9}#wzzp{min-width:40px;color:#475569}.wzzh{color:#64748b}#wzcv{cursor:grab}
.wzbig{position:absolute;left:8px;top:8px;z-index:2;background:rgba(255,255,255,.92);border:1px solid #cbd5e1;border-radius:6px;padding:5px 10px;font-size:13px;cursor:pointer}.wzbig:hover{background:#f1f5f9}
#pvw{position:fixed;inset:0;z-index:9999;background:#e2e8f0;display:flex;flex-direction:column}#pvw .pvbar{display:flex;gap:6px;align-items:center;padding:6px 10px;background:#fff;border-bottom:1px solid #cbd5e1;font-size:13px}#pvw .pvbar button{padding:4px 10px;border:1px solid #cbd5e1;border-radius:6px;background:#fff;cursor:pointer}#pvw .pvbar button.on{background:#0f766e;color:#fff;border-color:#0f766e}#pvw canvas{flex:1;width:100%;min-height:0;touch-action:none;cursor:grab;background:#fff}
.wzmain{position:relative;border:1px solid #cbd5e1;border-radius:8px;overflow:hidden;background:#fff}#wzcv{display:block;width:100%;height:auto}#wzmini{position:absolute;right:8px;bottom:8px;width:200px;border:1px solid #94a3b8;background:#fff;opacity:.92}
.wzq{font-size:20px;margin:14px 0 10px}.wzt{display:inline-block;background:#e0f2fe;color:#075985;border-radius:4px;padding:1px 8px;font-size:14px;vertical-align:middle}
.wzb{display:flex;flex-wrap:wrap;gap:8px;margin:6px 0}.wzb button{font-size:17px;padding:10px 16px;border-radius:8px;min-width:90px}.wzb button.on{outline:3px solid #0f766e}.wz button.big{font-size:18px;padding:12px 22px}.wz button.ghost{background:#f8fafc;color:#475569}.wzno{display:flex;flex-wrap:wrap;align-items:center;gap:8px;margin:10px 0 0;padding:8px 10px;background:#fff7ed;border:1px solid #fed7aa;border-radius:8px}.wzno span{font-size:14px;color:#9a3412}.wzno button{font-size:15px;padding:7px 12px}.wz button.warn{background:#fff;color:#b91c1c;border-color:#fca5a5}
.wzrev{max-height:300px;overflow:auto;border:1px solid #e2e8f0;border-radius:8px;margin:6px 0 10px}.wzrev table{width:100%;border-collapse:collapse;font-size:15px}.wzrev th{position:sticky;top:0;background:#f1f5f9;text-align:left;padding:6px 8px}.wzrev td{padding:4px 8px;border-top:1px solid #f1f5f9}.wzrev tr[data-wzrow]{cursor:pointer}.wzrev tr.on td{background:#e0f2fe}.wzrev input{width:90px;font-size:15px;padding:3px 6px}
#wzbom .wzrev{max-height:none}.wzraw{margin:6px 0 12px}.wzraw summary{cursor:pointer;color:#0f766e;font-size:15px}.wzraw select{font-size:14px}
.cmpg{display:grid;grid-template-columns:1fr 1fr;gap:10px;margin-bottom:10px}.cmpg figure{margin:0;border:1px solid #cbd5e1;border-radius:8px;background:#fff;overflow:hidden;cursor:zoom-in}.cmpg figure.big{grid-column:1/-1;cursor:zoom-out}.cmpg figcaption{font-size:14px;font-weight:600;padding:6px 10px;background:#f1f5f9}.cmpg img,.cmpg svg{display:block;width:100%;height:auto;border:0!important}
@media(max-width:800px){.cmpg{grid-template-columns:1fr}}
.wzocrb{background:#fff7ed;border:1px dashed #fdba74;border-radius:6px;padding:5px 10px;font-size:14px;color:#9a3412;margin:0 0 6px}.wzsrc{display:inline-block;border-radius:4px;padding:1px 8px;font-size:13px}.wzsrc.ok{background:#dcfce7;color:#166534}.wzsrc.fit{background:#e0f2fe;color:#075985}.wzsrc.us{background:#f1f5f9;color:#334155}.wzsrc.bad{background:#fee2e2;color:#991b1b}.wzt.wzto{background:#ffedd5;color:#9a3412}
.wzs{gap:12px;flex-wrap:wrap;margin:8px 0}.wzs input{font-size:16px;padding:6px}.wzft{margin-top:16px;border-top:1px solid #e2e8f0;padding-top:10px}
@media(max-width:700px){#wzmini{display:none}.wzq{font-size:17px}}`;
  document.head.appendChild(wcss);

  document.getElementById('isob').addEventListener('change', onChange);
  document.getElementById('isob').addEventListener('click', onClick);
  const css = document.createElement('style');
  css.textContent = `.tbw{display:grid;grid-template-columns:minmax(360px,52%) 1fr;gap:12px;align-items:start}
.tbimg{position:sticky;top:0}.tbcv{overflow:auto;max-height:76vh;border:1px solid #cbd5e1;background:#fff}.cvw{position:relative;width:100%}.cvw canvas{display:block;width:100%}#tbov{position:absolute;left:0;top:0;height:100%;cursor:crosshair}#tbin{position:absolute;background:#fff;border:2px solid #dc2626;border-radius:6px;padding:3px 5px;box-shadow:0 4px 12px rgba(0,0,0,.2);white-space:nowrap}#tbin input{width:90px;font-size:15px}.tbtools{flex-wrap:wrap;gap:4px}.tbtools button,.tbtools select{padding:4px 8px;font-size:12px;white-space:nowrap;width:auto}.tbtools button.on{background:#dc2626;color:#fff;border-color:#dc2626}#tbhint{margin:2px 0 6px;font-size:12px}
.tbr{min-width:0}.run{border:1px solid #cbd5e1;border-radius:8px;padding:8px;margin:10px 0;background:#fff}.run.exr{background:#f1f5f9;border-style:dashed}
.tbt{width:100%;border-collapse:collapse;font-size:12px}.tbt th,.tbt td{border-bottom:1px solid #e2e8f0;padding:3px 4px;text-align:left;vertical-align:middle}
.tbt tr.low td{background:#fef9c3}.tbt tr.err td{background:#fee2e2}.errm{background:#fee2e2;padding:4px 6px;border-radius:4px;margin:4px 0}
.tbt select,.tbt input{font-size:12px}.tbt td.nw{white-space:nowrap}.tbt td.nw button{padding:1px 6px}
.tbh label,.run label{font-size:12px;margin-right:6px;white-space:nowrap}.run .row,.tbh{flex-wrap:wrap;gap:4px}.run .row button{white-space:nowrap;width:auto}.notes{background:#fff7ed;border:1px solid #fed7aa;border-radius:6px;padding:6px 10px;margin:6px 0;font-size:13px}.notes ul{margin:4px 0 0 18px;padding:0}
@media(max-width:900px){.tbw{grid-template-columns:1fr}.tbimg{position:static}}`;
  document.head.appendChild(css);

  /* ---------- 전문가 검토: 어떤 도면이든 같은 기준으로 3D 결과를 점검 ---------- */
  const szN = t => { t = String(t); const m = t.match(/^(\d+)-(\d)\/(\d)$/); if (m) return +m[1] + m[2] / m[3]; const f = t.match(/^(\d)\/(\d)$/); return f ? f[1] / f[2] : +t; };
  // 도면 위 크기 표기 (3/4", 1/2", 2", 3/4"X1/2") → 위치와 크기
  function sizeLabels(w) {
    if (w._szl) return w._szl;
    const out = [], re = /(\d{1,2}-\d\/\d|\d\/\d|\d{1,2}(?="))"?(?:X(\d{1,2}-\d\/\d|\d\/\d|\d{1,2}(?=")))?/g;
    const add = (t, p, c) => { const DN = (window.P3DOCR && window.P3DOCR.DN2NPS) || {}; const u = String(t).toUpperCase().replace(/[″”“]/g, '"').replace(/(\d)\s+(\d\/\d)/g, '$1-$2').replace(/\s+/g, '') /* 1 1/2" → 1-1/2" */
        .replace(/\d+'[\d.\/-]*"?/g, ' ').replace(/\d+\.\d+\/\d+"?/g, ' ') /* 피트·인치 보조 치수(4'6.1/8", 5.1/2")는 크기 표기 아님 */
        .replace(/(\d{2,4})DN\b|\bDN(\d{2,4})/g, (m0, x, y) => DN[x || y] ? DN[x || y] + '"' : m0); /* 50DN → 2" */ if (/SHT|DWG|SEE|NO\.|REV|SCALE/.test(u)) return; let m; re.lastIndex = 0;
      while ((m = re.exec(u))) { if (/^-[A-Z]/.test(u.slice(m.index + m[0].length)) || /^\d[^"]*"$/.test(m[0]) && /^"?-[A-Z]/.test(u.slice(m.index + m[0].length - 1))) continue; /* 라인 번호(2"-P-1029-A1A)의 크기는 그 자리 배관 크기 표기가 아님 — 라인 번호는 가지 배관 위에 적히기도 함 */ const a = szN(m[1]), b = m[2] ? szN(m[2]) : null; if (!QS.includes(a) || (b != null && !QS.includes(b))) continue; out.push({ a, b, p, t: m[0], c }); } };
    (w.isoTxt || []).forEach(l => add(l.t, l.p, l.c));
    (w.words || []).forEach(x => add(x.t, [x.cx, x.cy], x.c));
    /* 같은 자리를 두 번 읽어 한쪽이 잘린 경우(1-1/2" 와 1/2") — 긴 쪽이 짧은 쪽을 품으면 짧은 쪽 버림 */
    const keep = out.filter(L => !out.some(M => M !== L && M.t.length > L.t.length && M.t.endsWith(L.t) && M.t[M.t.length - L.t.length - 1] === '-' && Math.hypot(M.p[0] - L.p[0], M.p[1] - L.p[1]) < 16));
    if (!w.ocrRun) w._szl = keep;
    return keep;
  }
  // 도면 위 배관 구간들 (그림 좌표) — 크기 표기를 가장 가까운 구간에 붙임
  /* ===== 검토 항목에서 바로 확인·고치기 (BOM 빠짐/많음, 엘보 수): 도면에서 찾기 · 자리 찍어 넣기 · 3D 자리 보기 ===== */
  const isVc = c => /V\/V|VALVE/.test(c || '');
  function bmLocOk(c) { return isVc(c) || /^ELBOW/.test(c || '') || ['FLANGE', 'CAP', 'TEE', 'REDUCER'].includes(c); }
  function bmCanAdd(c) { return isVc(c) || ['CAP', 'OLET', 'FLANGE', 'BLIND FLANGE'].includes(c); }
  function bmName(b) { return (CATK[b.c] || b.c) + (b.z ? ' ' + nf(b.z) : ''); }
  /* 3D에 그 부품이 들어간 자리 */
  function bmLocs(c, z) { const R = W.R, eqz = n => z == null || z === '' || Math.abs(+n - +z) < 0.01, L = [];
    if (c === 'FLANGE') return fkLocs(W).filter(q => eqz(q.nps));
    R.runs.forEach((r, ri) => r.steps.forEach((s, si) => { const a = (ri + 1) + '-' + (si + 1), n = npsAt(ri, si);
      if (isVc(c) && s.t === 'valve' && eqz(n)) L.push({ ri, si, ph: 'type', lab: a + ' 밸브', p: s._p, no: 'q' });
      else if (/^ELBOW/.test(c) && s.t === 'elbow') L.push({ ri, si, ph: null, lab: a + ' 엘보', p: s._p });
      else if (c === 'CAP' && s.t === 'end' && s.end === 'cap' && eqz(n)) L.push({ ri, si, ph: 'end', lab: a + ' 캡', p: s._p, no: 'q' });
      else if (c === 'TEE' && s.t === 'tee' && !s.olet && !s._vent) L.push({ ri, si, ph: 'branch', lab: a + ' 티', p: s._p });
      else if (c === 'REDUCER' && s.t === 'reducer') L.push({ ri, si, ph: 'rsize', lab: a + ' 레듀서', p: s._p }); }));
    return L; }
  /* 도면에서 그 부품이 있을 만한 자리: 같은 크기 표기 + 아직 3D에 안 쓴 밸브·캡 기호 */
  function bmCands(c, z) { const out = [], A = (W.ext && W.ext._A) || {}, used = [].concat(...W.R.runs.map(r => r.steps.map(s => s._p))).filter(Boolean), far = p => !used.some(q => Math.hypot(q[0] - p[0], q[1] - p[1]) < 16);
    const add = (p, why) => { if (p && !out.some(q => Math.hypot(q.p[0] - p[0], q.p[1] - p[1]) < 12)) out.push({ p, why }); };
    const S = segsOf(W), nearR = p => S.some(g => dSeg2(p, g.a, g.b) < 150); /* 배관 근처만 (BOM 표·표제란 글자 빼기) */
    if (z) { try { sizeLabels(W).filter(l => l.b == null && Math.abs(+l.a - +z) < 0.01 && nearR(l.p)).forEach(l => add(l.p, nf(z) + ' 표기')); } catch (e) { } }
    if (isVc(c)) (A.valves || []).forEach(p => { if (far(p)) add(p, '밸브 기호'); });
    if (c === 'CAP') (A.caps || []).forEach(p => { if (far(p)) add(p, '캡 기호'); });
    return out; }
  /* 사용자가 누른 도면 점 pt에 부품 넣기 → { msg } 또는 { err } */
  function bmAddAt(c, z, pt, snap) { const R = W.R, tol = snap ? 120 : 45; let best = null;
    segsOf(W).forEach(g => { const v = [g.b[0] - g.a[0], g.b[1] - g.a[1]], l2 = v[0] * v[0] + v[1] * v[1]; if (l2 < 4) return; const t = Math.max(0, Math.min(1, ((pt[0] - g.a[0]) * v[0] + (pt[1] - g.a[1]) * v[1]) / l2)), q = [g.a[0] + v[0] * t, g.a[1] + v[1] * t], d = Math.hypot(pt[0] - q[0], pt[1] - q[1]); if (!best || d < best.d) best = { g, t, q, d }; });
    const endNear = () => { let e = null; R.runs.forEach((r, ri) => r.steps.forEach((s, si) => { if (s.t !== 'end' || !s._p) return; const d = Math.hypot(s._p[0] - pt[0], s._p[1] - pt[1]); if (d < 60 && (!e || d < e.d)) e = { ri, si, s, d }; })); return e; };
    if (c === 'CAP' || c === 'FLANGE' || c === 'BLIND FLANGE') { const e = endNear(); const main = e ? npsAt(e.ri, e.si) : null;
      if (e && (!z || Math.abs(main - +z) < 0.01)) { e.s.end = c === 'CAP' ? 'cap' : c === 'FLANGE' ? 'flange' : 'blind'; e.s.okEnd = true; return { msg: (e.ri + 1) + '-' + (e.si + 1) + ' 배관 끝을 ' + bmName({ c, z }) + '(으)로 바꿨습니다' }; } }
    if (!best || best.d > tol) return { err: '배관 선 가까이를 눌러 주세요 (휠로 확대하면 정확히 누르기 쉽습니다)' };
    const main = npsAt(best.g.ri, best.g.si);
    if (z && +z < main - 0.01) { /* 작은 가지: 올렛(+밸브)(+캡) — 도면 BOM에서 아직 3D에 없는 만큼 */
      let L = []; try { L = bomCompare(W.bom, P.bom(W.built)); } catch (e) { } const eqz = a => a != null && Math.abs(+a - +z) < 0.01;
      const mV = isVc(c) || L.some(x => isVc(x.c) && eqz(x.z) && x.d > x.m), mC = c === 'CAP' || L.some(x => x.c === 'CAP' && eqz(x.z) && x.d > x.m);
      const m = ventAt(+z, best.q, mV, mC, true); return m ? { msg: m } : { err: '그 자리에는 가지를 넣을 수 없습니다 — 구간 끝(엘보·티)에서 조금 떨어진 배관 위를 누르세요' }; }
    if (isVc(c)) { const r = R.runs[best.g.ri], st = r.steps[best.g.si], D = +st.d || 0, x = Math.round(D * best.t / 10) * 10; if (!(x > 30 && x < D - 30)) return { err: '구간 끝에서 조금 떨어진 배관 위를 누르세요' };
      const vt = /GLOB/.test(c) ? 'globe' : /CHECK/.test(c) ? 'check' : /BALL/.test(c) ? 'ball' : /BFLY/.test(c) ? 'butterfly' : /PLUG/.test(c) ? 'plug' : /CONTROL/.test(c) ? 'control' : 'gate';
      r.steps.splice(best.g.si, 0, { t: 'valve', d: x, vt, conn: main >= 2 ? 'flg' : 'sw', okType: true, okVsize: true, okLen: true, est: true, auto: 'est', _p: best.q, _user: 1 }); st.d = Math.round((D - x) * 10) / 10;
      return { msg: (best.g.ri + 1) + '-' + (best.g.si + 1) + ' 배관에 ' + bmName({ c, z }) + '를 누른 자리(그림 비율 ' + x + 'mm)에 넣었습니다 — 도면 치수로 길이 확인' }; }
    return { err: '이 부품은 자리 찍기로 넣을 수 없습니다 — 고급 편집에서 넣으세요' }; }
  /* 검토 항목 아래 단추 */
  function bmBtns(b, bi) { if (!b) return ''; const B0 = bi == null ? '' : bi, k = encodeURIComponent(b.c) + '|' + (b.z == null ? '' : b.z), o = [];
    if (/^ELBOW/.test(b.c)) b = Object.assign({}, b, { loc: 1, n: 0 }); /* 엘보는 넣을 수 없음 → 3D 엘보 자리를 도면과 비교 */
    if (b.n > 0 || (b.n == null && !b.loc)) { o.push(bmCanAdd(b.c) ? `<button class="fkb" data-bma="${B0}|add|${k}">📍 도면에서 찾아 넣기</button>` : `<button class="lnk" data-bma="${B0}|find|${k}">📍 도면에서 찾기</button>`); }
    if ((b.n < 0 || b.loc) && bmLocOk(b.c)) o.push(`<button class="lnk" data-bma="${B0}|loc|${k}">📍 3D에 들어간 자리 보기</button>`);
    return o.length ? `<span class="bma">${o.join('')}</span>` : ''; }
  /* 도면 화면(질문 끝)에서 찾기·넣기·자리 패널 */
  function bmPanel(act, c, z) { const b = { c, z }, el = $('wzq0'); if (!el) return; const old = $('wzbm'); if (old) old.remove(); W._pick = null; W._bmL = null; W.vz = null;
    let h = '', pts = [];
    if (act === 'find') { const C = bmCands(c, z); pts = C.map(x => x.p);
      h = `<b>${E(bmName(b))}</b> — ${C.length ? '빨간 원 ' + C.length + '곳이 있을 만한 자리입니다 (' + [...new Set(C.map(x => x.why))].join('·') + '). 휠로 확대해서 도면을 확인하세요.' : '도면에서 같은 크기 표기·기호를 자동으로 못 찾았습니다. 휠로 확대·끌어서 이동하며 직접 찾아보세요.'}`; }
    else if (act === 'add') { const C = bmCands(c, z); pts = C.map(x => x.p); W._pick = { c, z, cands: pts };
      const where = z && W.R.runs.some((r, ri) => r.steps.some((s, si) => npsAt(ri, si) > +z + 0.01)) ? '가지가 붙는 <b>배관 위</b>' : c === 'CAP' || /FLANGE/.test(c) ? '<b>배관 끝</b>' : '<b>배관 위</b>';
      h = `<b>${E(bmName(b))} 넣기</b> — ${C.length ? '빨간 원 ' + C.length + '곳이 있을 만한 자리입니다 (' + [...new Set(C.map(x => x.why))].join('·') + '). 맞는 <b>빨간 원</b>이나 ' : '도면에서 자리를 자동으로 못 찾았습니다. 휠로 확대·끌어서 찾은 뒤 '}${where}를 누르면 바로 넣고 3D를 다시 만듭니다. <span class="mut">(휠: 확대·축소 · 끌기: 이동)</span> <button class="ghost" data-bma="|cancel|">그만두기</button>`; }
    else { const L = bmLocs(c, z); W._bmL = L; pts = L.map(x => x.p).filter(Boolean);
      h = `<b>${E(bmName(b))}</b> — 3D에 들어간 자리 ${L.length}곳 (빨간 원). 하나씩 눌러 도면과 비교하고, 아닌 곳은 "아님"을 눌러 고치세요.<div class="fkw">${L.map((x, i) => `<span class="fkl"><button class="lnk" data-bml="${i}|go">📍 ${E(x.lab)}</button>${x.no ? `<button class="fkn" data-bml="${i}|no">아님 ▸ 고치기</button>` : ''}</span>`).join('')}</div>${/^ELBOW/.test(c) ? `<div style="margin-top:6px">빠진 엘보가 <b>배관 끝</b>에 있으면 (끝에서 꺾여 다음 장·기존 배관으로 이어짐): <button class="fkb" data-bma="|elbend|ELBOW|">＋ 빠진 엘보 넣기 — 그 배관 끝 누르기</button></div>` : ''}`; }
    el.insertAdjacentHTML('afterend', `<div id="wzbm" class="wzbm">${h}<p id="wzbmm" class="mut"></p></div>`);
    if (pts.length) wView(pts, 'pt'); }
  function segsOf(w) {
    const out = [];
    w.R.runs.forEach((r, ri) => r.steps.forEach((s, si) => { const a = si ? r.steps[si - 1]._p : r._p0; if (a && s._p) out.push({ ri, si, a, b: s._p }); }));
    return out;
  }
  const dSeg2 = (p, a, b) => { const v = [b[0] - a[0], b[1] - a[1]], L2 = v[0] * v[0] + v[1] * v[1] || 1, t = Math.max(0, Math.min(1, ((p[0] - a[0]) * v[0] + (p[1] - a[1]) * v[1]) / L2)); return Math.hypot(p[0] - a[0] - v[0] * t, p[1] - a[1] - v[1] * t); };
  function labelsOnSegs(w) {
    const sg = segsOf(w), out = [];
    sizeLabels(w).forEach(L => { let best = null, bd = 26; sg.forEach(g => { const d = dSeg2(L.p, g.a, g.b); if (d < bd) { bd = d; best = g; } }); if (best) out.push(Object.assign({}, L, { ri: best.ri, si: best.si, d: bd })); });
    return out;
  }
  // 가지 배관 크기: 그 가지 구간 옆의 크기 표기 (레듀서 표기는 제외)
  // 크기 표시가 없는 티: 도면 BOM의 축소 티 수만큼 이미 크기 표시가 붙은 티가 있고 같은 지름 티도 있으면 → 같은 지름
  function teeEqGuess(cur) {
    const bm = W.bom; if (!bm || !bm.rows) return false; const eq = (a, b) => Math.abs(+a - +b) < 0.01;
    const rows = bm.rows.filter(r => r.cat === 'TEE' && eq(r.size, cur)); if (!rows.some(r => !(r.size2 && +r.size2 < cur))) return false;
    if (bm.rows.some(r => /SWAGE|NIPPLE/.test(r.cat) && eq(r.size, cur))) return false; // 같은 지름 티 + 스웨지로 줄이는 가지 — 가지 크기는 따로 판단
    const nr = rows.filter(r => r.size2 && +r.size2 < cur).reduce((a, r) => a + (+r.qty || 1), 0); if (!nr) return true;
    const nl = W.R.runs.reduce((n, r, ri) => n + r.steps.filter((x, si) => x.t === 'tee' && x.id && eq(npsAt(ri, si), cur) && (() => { const z = labelBranch(x.id); return z != null && z < cur; })()).length, 0);
    return nl >= nr;
  }
  function labelBranch(tid) {
    const ri = W.R.runs.findIndex(r => r.start && r.start.tee === tid); if (ri < 0) return null;
    const ls = labelsOnSegs(W).filter(l => l.ri === ri && l.b == null).sort((x, y) => x.si - y.si || x.d - y.d);
    if (ls.length) return ls[0].a;
    /* 티 바로 옆(30pt 안)의 크기 표기가 본관보다 작으면 가지 크기 — 표기가 가지보다 본관 선에 조금 더 가깝게 놓여도 (본관 크기는 바뀌지 않았으므로) */
    let T = null; W.R.runs.forEach((r, i) => r.steps.forEach((x, j) => { if (x.t === 'tee' && x.id === tid && x._p) T = { x, i, j }; })); if (!T) return null;
    const cur = npsAt(T.i, T.j), near = sizeLabels(W).filter(l => l.b == null && l.p && +l.a < cur && Math.hypot(l.p[0] - T.x._p[0], l.p[1] - T.x._p[1]) < 30).sort((x, y) => Math.hypot(x.p[0] - T.x._p[0], x.p[1] - T.x._p[1]) - Math.hypot(y.p[0] - T.x._p[0], y.p[1] - T.x._p[1]));
    return near.length ? near[0].a : null;
  }
  const RVL = { err: '오류', warn: '확인', info: '참고' };
  /* ---------- 자동 검증: 원본 도면의 요소를 3D 결과와 하나씩 짝지어 맞음/다름/남음으로 나눔 (ISO는 축척이 없으므로 그림 겹치기가 아니라 요소 짝짓기) ---------- */
  const VAXA = { X: 30, Y: 90, Z: 150 }, VAXI = { X: 0, Y: 1, Z: 2 };
  const angD = (a, b) => { const d = Math.abs(a - b) % 180; return Math.min(d, 180 - d); };
  const segDist = (m, a, b) => { const v = [b[0] - a[0], b[1] - a[1]], L2 = v[0] * v[0] + v[1] * v[1] || 1, t = Math.max(0, Math.min(1, ((m[0] - a[0]) * v[0] + (m[1] - a[1]) * v[1]) / L2)); return Math.hypot(m[0] - a[0] - t * v[0], m[1] - a[1] - t * v[1]); };
  function verify(w) {
    const R = w.R, items = [], add = (lv, cat, msg, x) => items.push(Object.assign({ lv, cat, msg }, x || {}));
    const nodes = nodesOf(R).filter(n => n.p && n.c), at = (ri, si) => ({ ri, si, at: (ri + 1) + '-' + (si + 1) });
    /* 밸브는 플랜지 면도 지점으로 (도면 치수가 면까지인 경우가 많음) */
    R.runs.forEach((r, ri) => r.steps.forEach((st, si) => { if (st.t !== 'valve' || !st._c || !st._din || !P.DIR[st._din]) return; let L = 0; try { L = (st.f2f && st.f2f.v) || stdVLen(r, si, st) || 0; } catch (e) { } if (!L) return; const h = L / 2 + (vGas(r, si, st) || 0), d = P.DIR[st._din];
      [1, -1].forEach(sg => nodes.push({ id: ri + '.' + si + (sg > 0 ? 'b' : 'a'), p: st._p, c: [st._c[0] + d.x * h * sg, st._c[1] + d.y * h * sg, st._c[2] + d.z * h * sg], lab: (ri + 1) + '-' + (si + 1) + ' 밸브 면' })); }));
    let checks = 0;
    // 1) 조립 오류 (겹침 등)
    (w.bErrs || []).filter(e => !e.lv || e.lv === 'err').forEach(e => { checks++; add('bad', '조립', e.msg, e.ri != null && e.si >= 0 ? Object.assign(at(e.ri, e.si), { ph: 'len' }) : null); });
    // 2) 도면 치수 글자: 3D를 만드는 데 쓴 것 / 안 쓴 것 → 안 쓴 것은 3D의 두 지점 사이 거리로 설명되는지
    const poly = []; R.runs.forEach(r => { let a = r._p0; r.steps.forEach(st => { if (a && st._p) poly.push([a, st._p]); if (st._p) a = st._p; }); });
    const used = [];
    R.runs.forEach((r, ri) => r.steps.forEach((st, si) => { [st.ocr, st.f2f].forEach(o => { if (o && o.p) used.push(o.p); if (o && o.ps) used.push(...o.ps); }); }));
    (R._sups || []).forEach(u => { if (u.ps) used.push(...u.ps); }); /* 서포트 위치를 정한 치수 */
    const isUsed = n => used.some(q => Math.hypot(q[0] - n.p[0], q[1] - n.p[1]) < 1);
    const steps = R.runs.reduce((a, r) => a + r.steps.length, 0); checks += steps;
    (w.nums || []).forEach(n => {
      if (!n || !n.p || !(+n.v > 0)) return;
      { const br = w.bom && w.bom.rect; if (br && n.p[0] >= br[0] - 4 && n.p[0] <= br[2] + 4 && n.p[1] >= br[1] - 4 && n.p[1] <= br[3] + 4) return; } /* BOM 표 안 숫자 */
      if (!poly.some(([a2, b2]) => segDist(n.p, a2, b2) < 160)) return; /* 배관에서 먼 숫자(표제란·표) */
      if ([1504, 3004, 4004, 6004, 9004, 15004, 25004].includes(+n.v)) return; /* 플랜지 등급 표기 '300#'의 #을 4로 읽은 것 */
      checks++;
      if (isUsed(n)) return;
      const v = +n.v, tol = Math.max(2.5, v * 0.002), ta = ((+n.ang || 0) % 180 + 180) % 180, flat = angD(ta, 0) < 8;
      const axes = Object.keys(VAXA).filter(k => flat || angD(ta, VAXA[k]) < 20 || angD(ta, VAXA[k] - 90) < 12);
      let hit = null;
      for (let i = 0; i < nodes.length && !hit; i++) for (let j = i + 1; j < nodes.length && !hit; j++) {
        const A = nodes[i], B = nodes[j];
        if (segDist(n.p, A.p, B.p) > 110) continue;
        for (const k of axes) { const d = Math.abs(B.c[VAXI[k]] - A.c[VAXI[k]]); if (Math.abs(d - v) <= tol) { hit = { A, B, k, d }; break; } }
        if (!hit) { const d = Math.hypot(B.c[0] - A.c[0], B.c[1] - A.c[1], B.c[2] - A.c[2]); if (Math.abs(d - v) <= tol) hit = { A, B, k: '', d }; }
      }
      if (hit) add('ok', '치수', '도면 치수 ' + v + ' = 3D ' + hit.A.lab + ' ~ ' + hit.B.lab + ' 거리', { p: n.p });
      else add('left', '치수', '도면 치수 ' + v + '가 3D 어디와도 맞지 않습니다 — 빠진 구간·잘못 읽은 길이 확인', { p: n.p, v });
    });
    // 3) 도면 배관 선: 경로가 지나가지 않는 선
    const onRoute = m => poly.some(([a, b]) => segDist(m, a, b) < 4);
    ((w.ext && w.ext.pipes) || []).forEach(l => {
      const L = Math.hypot(l.b[0] - l.a[0], l.b[1] - l.a[1]); if (L < 18) return; checks++;
      let k = 0, n = 0; for (let t = 0.1; t < 0.95; t += 0.2) { n++; if (onRoute([l.a[0] + (l.b[0] - l.a[0]) * t, l.a[1] + (l.b[1] - l.a[1]) * t])) k++; }
      if (k / n < 0.4) add('left', '배관 선', '도면의 배관 선(길이 ' + Math.round(L) + 'pt)이 3D 경로에 들어가지 않았습니다 — 빠진 가지·구간 확인', { p: [(l.a[0] + l.b[0]) / 2, (l.a[1] + l.b[1]) / 2] });
    });
    // 4) 밸브·캡 기호: 3D에 대응하는 부품이 없는 것
    const A0 = (w.ext && w.ext._A) || {}, stepsAt = (t, p, r) => R.runs.some(rr => rr.steps.some(st => t.includes(st.t) && st._p && Math.hypot(st._p[0] - p[0], st._p[1] - p[1]) < r));
    (A0.valves || []).forEach(p => { checks++; if (!stepsAt(['valve', 'flange', 'reducer', 'inst'], p, 16)) add('left', '밸브 기호', '밸브 모양 기호가 3D에 없습니다', { p }); });
    (A0.caps || []).forEach(p => { checks++; if (!R.runs.some(rr => rr.steps.some(st => st.t === 'end' && st._p && Math.hypot(st._p[0] - p[0], st._p[1] - p[1]) < 14 && st.end === 'cap'))) add('bad', '끝 처리', '도면 끝에 캡(ㄷ) 모양이 있는데 3D 끝이 캡이 아닙니다', { p }); });
    // 5) 좌표·EL: 두 곳 이상 읽혔으면 3D 차이와 비교
    const co = (w.coords || []).map(c => { let best = null, bd = 120; nodes.forEach(nd => { const d = Math.hypot(nd.p[0] - c.p[0], nd.p[1] - c.p[1]); if (d < bd) { bd = d; best = nd; } }); return best ? { c, nd: best } : null; }).filter(Boolean);
    for (let i = 0; i < co.length; i++) for (let j = i + 1; j < co.length; j++) {
      const a = co[i], b = co[j]; if (a.nd === b.nd) continue;
      [['el', 1, 1, 'EL'], ['e', 0, 1, 'E'], ['n', 2, -1, 'N']].forEach(([k, ix, sg, nm]) => {
        if (a.c[k] == null || b.c[k] == null) return; checks++;
        if (k === 'el' && (a.c.ref === 'tos' || b.c.ref === 'tos')) return; /* 철골 위 높이(TOS)는 배관 중심이 아님 */
        const odh = x => { const z = x.nd.nps || 0; return z && P.od ? P.od(z) / 2 : 0; }, mm = x => (Math.abs(x.c[k]) < 1000 && /\d\.\d/.test(String(x.c.t || '')) ? x.c[k] * 1000 : x.c[k]) + (k === 'el' ? (x.c.ref === 'bop' ? odh(x) : x.c.ref === 'top' ? -odh(x) : 0) : 0), dD = mm(b) - mm(a), d3 = (b.nd.c[ix] - a.nd.c[ix]) * sg; /* m 단위(EL 12.500)면 mm로, BOP(배관 밑)·TOP(배관 위)는 중심으로 */
        if (Math.abs(dD - d3) <= 5) add('ok', '좌표', nm + ' 차이 ' + Math.round(dD) + ' = 3D', { p: b.c.p });
        else add('bad', '좌표', nm + ' 차이: 도면 ' + Math.round(dD) + ' mm, 3D ' + Math.round(d3) + ' mm (' + a.nd.lab + ' → ' + b.nd.lab + ')', { p: b.c.p });
      });
    }
    // 6) 도면 BOM 대조 (개수·크기별 배관 길이)
    if (w.bom && (w._trialObjs || (w.built && w.built.length))) {
      let list = []; try { list = bomCompare(w.bom, w._trialObjs ? P.bomTry(w._trialObjs) : P.bom(w.built)); } catch (e) { }
      list.forEach(x => {
        if (x.c === 'GASKET' || x.c === 'STUD/BOLT' || x.st === 'q') return;
        const nm = (CATK[x.c] || x.c) + (x.z ? ' ' + nf(x.z) : '') + (x.z2 ? '×' + nf(x.z2) : '');
        if (x.c === 'PIPE') { if (!x.d) return; checks++; const ok = x.m <= x.d * 1.15 + 0.3 && x.m >= x.d * 0.6 - 0.3; if (!ok) add('bad', 'BOM', nm + ' 길이 도면 ' + x.d + ' m / 3D ' + x.m + ' m'); return; }
        checks++; if (x.st === 'diff' || x.st === 'extra' || x.st === 'miss') add('bad', 'BOM', nm + ' 도면 ' + (x.d || 0) + '개 / 3D ' + (x.m || 0) + '개', { w: Math.min(5, Math.abs((+x.d || 0) - (+x.m || 0))) || 1 });
      });
    }
    const nb = items.filter(i => i.lv !== 'ok').length;
    return { items, checks, ok: items.filter(i => i.lv === 'ok').length, bad: items.filter(i => i.lv === 'bad').length, left: items.filter(i => i.lv === 'left').length, score: checks ? Math.max(0, Math.round((1 - nb / checks) * 100)) : null };
  }
  function review(w) {
    if (!w || W !== w) return w && w.rv || [];
    const F = [], R = w.R, add = (lv, cat, msg, loc) => F.push(Object.assign({ lv, cat, msg }, loc || {}));
    const at = (ri, si, ph) => ({ ri, si, ph, at: (ri + 1) + '-' + (si + 1) });
    { /* 플랜지 종류 근거 — 3D에 실제로 플랜지가 들어간 자리만, 크기별로 '어디'까지 */ const fl = fkLocs(w), by = R.fkBy || {}, fu = R.fkU || {}, has = (o, n) => Object.keys(o).some(z => Math.abs(+z - n) < 0.01);
      if (fl.length) { const ns = [...new Set(fl.map(z => z.nps))].sort((a, b) => a - b);
        const txt = ns.map(n => fkLab(n) + ' ' + (FKN[fkOf(R, n)] || fkOf(R, n)) + ' — ' + fl.filter(z => z.nps === n).map(z => z.lab).join(', ')).join(' / ');
        if (R.fk || ns.some(n => has(fu, n))) add('info', '플랜지 종류', '플랜지: ' + txt + ' (직접 정함)', { fkPick: 1, fks: ns, fls: fl });
        else if (ns.every(n => has(by, n))) add('info', '플랜지 종류', '플랜지: ' + txt + ' (도면 BOM 기준)', { fkPick: 1, fks: ns, fls: fl });
        else add('warn', '플랜지 종류', '플랜지 종류를 도면 BOM에서 못 찾아 관례(1-1/2" 이하 소켓웰드, 2" 이상 웰드넥)로 두었습니다: ' + txt + '. 자리를 누르면 도면에서 보이고, 다르면 종류를 고르거나 "플랜지 아님"을 누르세요', { fkPick: 1, fks: ns, fls: fl }); } }
    (w.autoPick || []).forEach(c => { const A = v => /^lenv:/.test(v) ? '길이 ' + v.split(':')[1].split('@')[0] + ' mm (근처의 안 쓰인 도면 치수)' : /^len/.test(v) ? '길이 어림값' : /^br:/.test(v) ? '가지 ' + nf(+v.split(':')[1]) : /^vs:/.test(v) ? '밸브 ' + nf(+v.split(':')[1]) : /^rs:/.test(v) ? '레듀서 → ' + nf(+v.split(':')[1]) : /^type:/.test(v) ? (TYPEK[v.split(':')[1]] || v) : /^end:/.test(v) ? (ENDK[v.split(':')[1]] || v) : /^roll:/.test(v) ? '경사 면 ' + v.split(':')[1] : v;
      add('info', '자동 판단', A(c.from) + ' → ' + A(c.to) + ' — 도면 치수·BOM과 더 잘 맞아 자동으로 바꿈 (맞지 않는 곳 ' + c.b4 + ' → ' + c.af + ')', { ri: c.d.ri, si: c.d.si, at: (c.d.ri + 1) + '-' + (c.d.si + 1) }); });
    // 1) 끝 처리
    R.runs.forEach((r, ri) => r.steps.forEach((s, si) => {
      if (s.t !== 'end') return;
      const en = s.end || 'open', see = (w.see || []).some(o => s._p && Math.hypot(o.p[0] - s._p[0], o.p[1] - s._p[1]) < 90);
      if (en === 'open' && s.flTick) add('warn', '끝 처리', '끝에 플랜지 표시가 있는데 "기존 배관 연결/용접"으로 두었습니다', at(ri, si, 'end'));
      else if (en === 'open' && !see && !s._elbEnd) add('warn', '끝 처리', '"기존 배관 연결/용접"으로 두었습니다 — 근처에 다른 장 표시(SEE DWG)가 없으니 캡·플랜지·장치 연결이 아닌지 확인', at(ri, si, 'end'));
    }));
    // 0) 3D로 만들 때 맞지 않은 곳 (겹침·시작점 못 찾음 등)
    (w.bErrs || []).forEach(e => add(e.lv || 'err', '조립', e.msg, e.ri != null && e.si >= 0 ? at(e.ri, e.si, 'len') : e.ri != null ? { at: (e.ri + 1) + '번 배관' } : e.p ? { p: e.p } : /이을 끝 후보/.test(e.msg) ? { join: 1 } : null));
    // 2) 치수 근거
    R.runs.forEach((r, ri) => r.steps.forEach((s, si) => {
      if (s.est) add('warn', '치수', '길이를 도면에서 못 읽어 그림 비율 어림값 ' + s.d + ' mm를 썼습니다', at(ri, si, 'len'));
      else if (s.auto === 'fit' && s.nip) add('warn', '치수', '소켓·슬립온 플랜지와 피팅 사이 니플을 최소 길이(약 50 mm)로 두어 ' + s.d + ' mm — 치수가 없어 추정, 실제 니플 길이 확인', at(ri, si, 'len'));
      else if (s.auto === 'ocr' && s.ocr && s.ocr.amb) add('info', '치수', '읽은 치수 ' + s.ocr.v + ' 근처에 다른 숫자가 있습니다', at(ri, si, 'len'));
      if (s.okSlope && s.slopeFig) add('warn', '경사', '경사(롤링) 각도 치수가 없어 그림 비율로 정했습니다', at(ri, si, 'slope'));
    }));
    // 3) 도면 크기 표기와 3D 크기
    if (!w.ocrRun) {
      const seen = {};
      labelsOnSegs(w).forEach(L => {
        const k = L.ri + '.' + L.si; if (seen[k]) return; seen[k] = 1;
        const s = R.runs[L.ri].steps[L.si], z = npsAt(L.ri, L.si);
        if (L.b != null) { if (s.t === 'reducer' && (Math.abs(z - L.a) > 0.01 || Math.abs((+s.nps2 || 0) - L.b) > 0.01)) add('warn', '크기', '도면 표기 ' + L.t + '와 레듀서 ' + nf(z) + ' → ' + nf(+s.nps2) + '가 다릅니다', at(L.ri, L.si, 'rsize')); return; }
        if (Math.abs(z - L.a) < 0.01) return;
        /* 벤트·드레인 가지(올렛) 크기 표기 — 그 가지가 이미 그 크기로 있으면 본관 크기 문제 아님 */
        if (L.p && R.runs.some(x => x.start && x.start.tee && Math.abs((+x.nps || 0) - L.a) < 0.01 && R.runs.some(y => y.steps.some(t => t.id === x.start.tee && t._p && Math.hypot(t._p[0] - L.p[0], t._p[1] - L.p[1]) < 50)))) return;
        const r = R.runs[L.ri], tee = r.start && r.start.tee, tl = tee && R.runs.map((x, i) => [i, x.steps.findIndex(y => y.id === tee)]).find(([, j]) => j >= 0);
        add('warn', '크기', '도면에 ' + nf(L.a) + ' 표기가 있는데 3D는 ' + nf(z) + '입니다' + (tl && L.si < 2 ? ' — 가지 배관 크기 확인' : ' — 크기가 바뀌는 곳(레듀서·스웨지) 확인'), tl && L.si < 2 ? at(tl[0], tl[1], 'branch') : at(L.ri, L.si, null));
      });
    }
    // 4) 크기 변화의 근거 (가지가 작아지면 레듀싱 티나 스웨지·레듀서가 BOM에 있어야)
    if (w.bom) R.runs.forEach((r, ri) => {
      if (!(r.start && r.start.tee) || !+r.nps) return;
      const tl = R.runs.map((x, i) => [i, x.steps.findIndex(y => y.id === r.start.tee)]).find(([, j]) => j >= 0); if (!tl) return;
      const main = npsAt(tl[0], tl[1]), br = +r.nps; if (br >= main - 0.01) return;
      const has = w.bom.rows.some(x => (x.cat === 'TEE' && x.size2 && Math.abs(x.size2 - br) < 0.01) || (/REDUCER|SWAGE/.test(x.cat) && x.size2 && Math.abs(x.size2 - br) < 0.01) || (x.cat === 'OLET'));
      if (!has) add('info', '크기', '가지가 ' + nf(main) + ' → ' + nf(br) + '로 작아지는데 도면 BOM에 레듀싱 티·스웨지·올렛이 보이지 않습니다', at(tl[0], tl[1], 'branch'));
    });
    // 5) 도면 BOM 대조
    if (w.bom && w.built && w.built.length && !w.ocrRun) {
      let list = []; try { list = bomCompare(w.bom, P.bom(w.built)); } catch (e) { }
      const openAt = z => { const o = []; R.runs.forEach((r, ri) => r.steps.forEach((s, si) => { if (s.t === 'end' && (s.end || 'open') === 'open' && Math.abs(npsAt(ri, si) - z) < 0.01) o.push((ri + 1) + '-' + (si + 1)); })); return o; };
      list.forEach(x => {
        const nm = (CATK[x.c] || x.c) + (x.z ? ' ' + nf(x.z) : '') + (x.z2 ? '×' + nf(x.z2) : '');
        if (x.c === 'GASKET' || x.c === 'STUD/BOLT') return;
        if (x.st === 'q') { add('info', 'BOM', nm + ' — 도면 BOM 수량을 못 읽었습니다 (아래 BOM 표에서 고치기)'); return; }
        if (x.c === 'PIPE') {
          if (x.d && x.m > x.d * 1.15 + 0.3) add('warn', '배관 길이', nm + ' 3D 총길이 ' + x.m + ' m가 도면 BOM ' + x.d + ' m보다 깁니다 — 어림값 치수부터 확인');
          else if (x.d && x.m < x.d * 0.6 - 0.3) add('warn', '배관 길이', nm + ' 3D 총길이 ' + x.m + ' m가 도면 BOM ' + x.d + ' m보다 많이 짧습니다 — 빠진 구간 확인');
          return;
        }
        if (x.st !== 'diff' && x.st !== 'extra' && x.st !== 'miss') return;
        const n = x.d - x.m;
        const bmm = { bm: { c: x.c, z: x.z, z2: x.z2, n } };
        if (!x.m && x.d) { add('err', 'BOM', nm + ' ' + x.d + '개가 3D에 없습니다' + (bmCanAdd(x.c) ? ' — "도면에서 찾아 넣기"를 누르고 도면의 그 자리를 누르면 바로 넣습니다' : /STRAINER|SWAGE|NIPPLE|COUPLING|UNION/.test(x.c) ? ' — 자동으로 못 그리는 부품입니다. "도면에서 찾기"로 자리를 보고 고급 편집에서 넣으세요' : ' — "도면에서 찾기"로 자리를 확인하세요'), bmm); return; }
        if (x.c === 'FLANGE' && n > 0) { const o = openAt(x.z), nn = (W.dropped || []).filter(d => Math.abs(d.z - x.z) < 0.01).map(d => d.at); add('err', 'BOM', nm + ' ' + n + '개 부족 (도면 ' + x.d + ' / 3D ' + x.m + ')' + (o.length ? ' — 열린 끝 ' + o.join(', ') : '') + (nn.length ? ' · "아무것도 아님"으로 답한 곳 ' + nn.join(', ') : '') + (o.length || nn.length ? ' 확인' : ' — 배관 끝·장 경계·밸브 양쪽 플랜지 확인'), bmm); return; }
        if (x.c === 'FLANGE' && n < 0) { add('err', 'BOM', nm + ' ' + (-n) + '개 많음 (도면 ' + x.d + ' / 3D ' + x.m + ') — "3D에 들어간 자리 보기"로 하나씩 도면과 맞춰 보고, 아닌 곳은 "아님 ▸ 고치기"', bmm); return; }
        add('err', 'BOM', nm + ' 도면 ' + x.d + ' / 3D ' + x.m + (x.st === 'extra' ? ' — 도면 BOM에 없는 부품' : '') + (/^ELBOW/.test(x.c) ? ' — "3D에 들어간 자리 보기"로 엘보를 하나씩 도면과 비교 (빠진 꺾임은 그 구간 질문에서 고치기)' : n > 0 ? (bmCanAdd(x.c) ? ' — "도면에서 찾아 넣기"로 빠진 자리에 바로 넣기' : ' — "도면에서 찾기"로 빠진 자리 확인') : (bmLocOk(x.c) ? ' — "3D에 들어간 자리 보기"로 도면과 맞춰 보기' : '')), bmm);
      });
      // 도면 BOM 자체 점검: 볼트 수 = 가스켓 수 × 플랜지 볼트 수
      const grp = {};
      w.bom.rows.forEach(x => { if (!x.size || !/GASKET|STUD/.test(x.cat)) return; const cls = +((String(x.desc || '') + ' ' + (x.code || '')).match(/\b(150|300|600|900|1500|2500)\b/) || [, 150])[1]; const k = x.size + '|' + cls; const g = grp[k] = grp[k] || { z: x.size, cls, g: 0, b: 0 }; if (x.cat === 'GASKET') g.g += +x.qty || 0; else g.b += +x.qty || 0; });
      Object.values(grp).forEach(g => { if (!g.g || !g.b || !P.nBolt) return; const nb = P.nBolt(g.z, g.cls); if (nb && g.b !== g.g * nb) add('info', 'BOM 표', nf(g.z) + ' ' + g.cls + '# 볼트 ' + g.b + '개가 가스켓 ' + g.g + '개 × ' + nb + ' = ' + g.g * nb + '와 다릅니다 — 도면 BOM 글자를 잘못 읽었을 수 있습니다'); });
      // 엘보 각도
      w._inRv = true; let a; try { a = accOf(w); } finally { w._inRv = false; } const e = a.bom && a.bom.elb;
      if (e && (e.m[90] !== e.d[90] || e.m[45] !== e.d[45] || e.m.x)) add('err', '엘보', '엘보 수·각도가 도면 BOM과 다릅니다 — 3D 90° ' + e.m[90] + '·45° ' + e.m[45] + (e.m.x ? '·기타 ' + e.m.x : '') + ' / BOM 90° ' + e.d[90] + '·45° ' + e.d[45], { bm: { c: 'ELBOW', loc: 1 } });
    } else if (!w.bom && !w.ocrRun) add('info', 'BOM', '도면 BOM 표를 찾지 못해 자재 수량을 대조하지 못했습니다');
    if (w.built && !w.clsCode && !w.ocrRun) add('info', '자재 사양', '라인 번호에 맞는 라인 클래스가 없어 재질·등급이 기본값입니다 (📋 라인 클래스에서 등록)');
    const ord = { err: 0, warn: 1, info: 2 };
    F.sort((p, q) => ord[p.lv] - ord[q.lv]);
    w.rv = F;
    return F;
  }
  function rvHtml(F, pfx) {
    if (!F.length) return '<div class="rv ok"><b>✓ 검토 통과</b> — 끝 처리·치수 근거·크기 표기·도면 BOM 대조에서 걸린 곳이 없습니다.</div>';
    const n = k => F.filter(f => f.lv === k).length;
    return `<div class="rv"><div class="rv-hd"><b>전문가 검토</b><span class="bdg bad">오류 ${n('err')}</span><span class="bdg warn">확인 ${n('warn')}</span><span class="bdg">참고 ${n('info')}</span></div><ul>${F.map((f, i) => `<li class="rv-${f.lv}"><span class="rv-c">${E(f.cat)}</span>${f.at ? (f.ph ? `<button class="lnk" data-rv="${pfx || ''}${i}">${E(f.at)}</button> ` : `<b>${E(f.at)}</b> `) : ''}${E(f.msg)}${f.fkPick && W ? fkPickHtml(W.R, f.fks, null, f.fls) : ''}${f.bm ? bmBtns(f.bm) : ''}${f.p && !f.bm ? `<span class="bma"><button class="lnk" data-bma="|pt|${f.p[0]},${f.p[1]}">📍 도면에서 보기</button></span>` : ''}</li>`).join('')}</ul></div>`;
  }
  function rvJump(f) {
    if (!f || !W) return;
    const r = W.R.runs[f.ri], s = r && r.steps[f.si]; if (!s) return;
    if (f.ph) {
      if (f.ph === 'len') s.okLen = false; else if (f.ph === 'end') s.okEnd = false; else if (f.ph === 'branch') s.okBranch = false; else if (f.ph === 'rsize') s.okRed = false; else if (f.ph === 'slope') s.okSlope = false; else if (f.ph === 'type') s.okType = false;
      W.q = { ri: f.ri, si: f.si, phase: f.ph };
    } else W.q = { ri: f.ri, si: f.si, phase: phasesOf(s)[0] || 'len' };
    W.fixAt = W.hist.length; wRender();
  }
  function vfHtml(v) {
    if (!v || v.score == null) return '';
    const L = v.items.map((it, i) => [it, i]).filter(([it]) => it.lv !== 'ok'), cls = v.score >= 95 ? 'ok' : v.score >= 80 ? 'mid' : 'low';
    return `<div class="vf"><div class="vf-hd"><b>자동 검증</b><span class="vf-sc ${cls}">${v.score}%</span><span class="mut">도면 요소 ${v.checks}개를 3D와 맞춰 봄 · 다름 <b>${v.bad}</b> · 3D에 안 들어간 것 <b>${v.left}</b>${v.ok ? ' · 남은 치수로 확인된 곳 ' + v.ok : ''}</span></div>${L.length ? `<ul>${L.map(([it, i]) => `<li class="vf-${it.lv}"><span class="rv-c">${E(it.cat)}</span>${it.at && it.ph ? `<button class="lnk" data-vf="${i}">${E(it.at)}</button> ` : it.p ? `<button class="lnk" data-vf="${i}">도면에서 보기</button> ` : ''}${E(it.msg)}</li>`).join('')}</ul><canvas id="vfcv" width="900" height="380" hidden></canvas>` : '<p class="vf-good">도면의 치수·배관 선·기호·BOM이 모두 3D와 맞습니다.</p>'}</div>`;
  }
  async function vfShowAt(p) {
    const cv = $('vfcv'); if (!cv || !W) return;
    if (!W.big) { W.big = document.createElement('canvas'); await P.drawFile(W.f, W.big, 3200); }
    const K = W.k || (W.big.width / ((W.ext && W.ext.page && W.ext.page.W) || W.big.width)), g = cv.getContext('2d'), VW = cv.width, VH = cv.height, z = 2.2, w = VW / z, h = VH / z, x0 = p[0] * K - w / 2, y0 = p[1] * K - h / 2;
    cv.hidden = false; g.fillStyle = '#fff'; g.fillRect(0, 0, VW, VH); g.drawImage(W.big, x0, y0, w, h, 0, 0, VW, VH);
    g.strokeStyle = 'rgba(234,88,12,.95)'; g.lineWidth = 3; g.beginPath(); g.arc(VW / 2, VH / 2, 30, 0, 7); g.stroke(); cv.scrollIntoView({ block: 'nearest' });
  }
  function rvShow() { const el = $('wzrv'); if (!el || !W) return; try { W.vf = verify(W); } catch (e) { W.vf = null; } el.innerHTML = vfHtml(W.vf) + rvHtml(review(W)); }
  document.getElementById('isob').addEventListener('click', e => { const b = e.target.closest('[data-vf]'); if (!b || !W || !W.vf) return; const it = W.vf.items[+b.dataset.vf]; if (!it) return; if (it.ph && it.ri != null) rvJump(it); else if (it.p) vfShowAt(it.p); });
  /* 플랜지 종류를 이 도면 전체에 한 번에: 소켓·슬립온이면 피팅과 플랜지 사이 니플 길이를 다시 묻고(치수 있으면 치수), 웰드넥이면 맞붙은 길이 규격 자동 */
  document.getElementById('isob').addEventListener('click', e => { const b = e.target.closest('[data-fks]'); if (!b) return; e.preventDefault(); const [bi, n, k] = b.dataset.fks.split('|');
    if (bi !== '') { /* 일괄 변환 목록에서 바로 고름 → 그 도면 답에 넣고 항목 완료 (마지막 '3D로 만들기' 때 이 답으로 다시 만듦) */
      const it = B && B.list[+bi]; if (!it || !it.W || B.run) return; const w0 = W; W = it.W; try { fkApply(W.R, +n, k); autoLen(); } finally { W = w0; }
      fkRefresh(it, true); P.ov('여러 장 한 번에 3D로', bHtml(), true); return; }
    if (!W) return; fkApply(W.R, +n, k); autoLen(); W.q.phase = null; wFirstPhase(); wRender(); });
  /* 검토 항목 단추: 도면에서 찾기 / 자리 찍어 넣기 / 3D 자리 보기 / 그 점 보기 */
  document.getElementById('isob').addEventListener('click', async e => { const b = e.target.closest('[data-bma]'); if (!b) return; e.preventDefault(); const [bi, act, c0, z0] = b.dataset.bma.split('|');
    if (act === 'cancel') { if (W) W._pick = null; const o = $('wzbm'); if (o) o.remove(); const cv = $('wzcv'); if (cv) cv.style.cursor = ''; return; }
    if (bi !== '') { if (!B || B.run) return; await bOpen(+bi, null); } else if (!W) return; else if (!(W.q && W.q.phase === 'done' && $('wzq0'))) { W.q = { ri: 0, si: 0, phase: 'done' }; wRender(); }
    if (act === 'pt') { W.vz = null; wView([c0.split(',').map(Number)], 'pt'); return; }
    if (act === 'elbend') { const ends = []; W.R.runs.forEach(r => r.steps.forEach(s => { if (s.t === 'end' && s._p) ends.push(s._p); })); W._pick = { c: 'ELBEND', cands: ends }; const mm = $('wzbmm'); if (mm) { mm.className = ''; mm.innerHTML = '엘보가 빠진 <b>배관 끝</b>(빨간 원)을 누르세요 → 그 끝의 질문에서 꺾이는 방향을 고릅니다.'; } W.vz = null; if (ends.length) wView(ends, 'pt'); const cv = $('wzcv'); if (cv) cv.style.cursor = 'crosshair'; return; }
    bmPanel(act, decodeURIComponent(c0 || ''), z0 === '' || z0 == null ? null : +z0); const cv = $('wzcv'); if (cv && act === 'add') cv.style.cursor = 'crosshair'; });
  document.getElementById('isob').addEventListener('click', e => { const b = e.target.closest('[data-bml]'); if (!b || !W) return; e.preventDefault(); const [i, act] = b.dataset.bml.split('|'), z = W._bmL && W._bmL[+i]; if (!z) return;
    if (act === 'go' && !z.ph) { W.vz = null; wView([z.p], 'pt'); return; } W._fkNo = act === 'no' ? z.ri + ':' + z.si + ':' + z.ph : null; rvJump({ ri: z.ri, si: z.si, ph: z.ph }); });
  /* 플랜지 자리: go = 도면에서 그 자리 보기(질문이 있으면 그 질문), no = 플랜지 아님 (시작 끝은 바로 용접으로, 나머지는 그 자리 질문을 열어 다른 것 고르기) */
  document.getElementById('isob').addEventListener('click', async e => { const b = e.target.closest('[data-fkl]'); if (!b) return; e.preventDefault(); const [bi, k, act] = b.dataset.fkl.split('|');
    const inB = bi !== '', it = inB ? B && B.list[+bi] : null; if (inB && (!it || !it.W || B.run)) return; const w = inB ? it.W : W; if (!w) return;
    const w0 = W; W = w; const z = fkLocs(w)[+k]; if (!z) { W = w0; return; }
    if (act === 'no' && z.no === 'start') { const r = w.R.runs[z.ri]; r.startFl = false; delete r.startBlind; r.startNoFl = true; autoLen();
      if (inB) { fkRefresh(it, false); W = w0; P.ov('여러 장 한 번에 3D로', bHtml(), true); } else wRender(); return; }
    if (inB) { W = w0; const j = (it.flags || []).findIndex(f => f.fkPick); await bOpen(+bi, j < 0 ? null : j); }
    if (z.ph) { W._fkNo = act === 'no' ? z.ri + ':' + z.si + ':' + z.ph : null; rvJump({ ri: z.ri, si: z.si, ph: z.ph }); }
    else if (z.p) { if (!inB) { W.q = { ri: 0, si: 0, phase: 'done' }; wRender(); } wView([z.p], 'pt'); } });
  document.getElementById('isob').addEventListener('click', e => { const b = e.target.closest('[data-rv]'); if (!b || !W) return; const v = b.dataset.rv; if (/^b/.test(v)) return; rvJump((W.rv || [])[+v]); });
  /* ---------- 여러 장 일괄 변환 · 정확도 점검 ---------- */
  let B = null;
  /* 일괄 변환 화면의 오른쪽 위 단추: 목록에서는 '3D로 만들기'(누르면 최종 3D), 목록에서 '확인하기'로 들어간 도면에서는 '← 확인 목록'(누르면 목록으로 — 3D로 넘어가지 않음) */
  const ovRaw = P.ov; P.ov = (t, h, pl) => { ovRaw(t, h, pl); bClose(t); };
  function bClose(t) { const c = $('isoc'); if (!c || !B || B.run) return; const ok = B.list.some(x => x.st === 'ok');
    if (t === '여러 장 한 번에 3D로' && ok) { const left = B.list.reduce((a, x) => a + (x.flags || []).filter(f => !f.done).length, 0); c.textContent = '3D로 만들기'; c.classList.add('pri'); c.title = left ? '확인 안 한 항목 ' + left + '개가 남아 있어도 지금 답으로 3D를 만듭니다' : '모든 도면을 마지막 답으로 다시 만들고 3D 화면으로'; c.dataset.bm = 'list'; }
    else if (W && W.batchI != null && /^(3D로 바꾸기|원본 ↔ 다시 만든 ISO) — /.test(t)) { c.textContent = '← 확인 목록'; c.title = '이 도면 확인을 마치고 일괄 변환 목록으로 돌아갑니다'; c.dataset.bm = 'fix'; } }
  document.getElementById('isoc').addEventListener('click', e => { const c = e.currentTarget, m = c.dataset.bm; if (!m || !B || B.run) return; e.stopImmediatePropagation(); e.preventDefault();
    if (m === 'fix') { bBack(); return; }
    const left = B.list.reduce((a, x) => a + (x.flags || []).filter(f => !f.done).length, 0);
    if (left && !confirm('확인 안 한 항목이 ' + left + '개 남아 있습니다.\n지금 답으로 3D를 만들까요? (나중에 다시 확인할 수 있습니다)')) return;
    bFinal(true); }, true);
  const tick = (ms = 0) => new Promise(r => setTimeout(r, ms));
  const natCmp = (a, b) => String(a).localeCompare(String(b), undefined, { numeric: true });
  // 3D로 만든 결과를 도면 BOM과 비교한 숫자 (정확도)
  function accOf(w) {
    const st = { ocr: 0, fit: 0, user: 0, est: 0, n: 0 };
    w.R.runs.forEach(r => r.steps.forEach(s => { const k = s.auto === 'ocr' || s.auto === 'ocr-ok' ? 'ocr' : s.auto === 'fit' ? 'fit' : s.est ? 'est' : 'user'; st[k]++; st.n++; }));
    const a = { at: Date.now(), ln: (w.f.sheet && w.f.sheet.ln) || w.R.line_no || '', len: st, bom: null };
    if (w.bom && w.built && w.built.length) {
      try {
        const list = bomCompare(w.bom, P.bom(w.built)), g = { ok: 0, diff: 0, extra: 0, q: 0 }, p = { ok: 0, n: 0 }, bad = [];
        const allOk = re => list.filter(r => re.test(r.c)).every(r => r.st === 'ok');
        const okc = { valve: allOk(/V\/V$|^VALVE$/), tee: allOk(/^TEE$/), red: allOk(/^REDUCER$/), end: allOk(/^(CAP|BLIND FLANGE)$/) };
        list.forEach(r => {
          if (r.c === 'GASKET' || r.c === 'STUD/BOLT') return; // 플랜지 수를 따라가므로 점수에서 뺌
          if (r.c === 'PIPE') { if (r.st === 'q' || r.st === 'extra') return; p.n++; if (r.st === 'ok') p.ok++; else bad.push('배관 ' + nf(r.z) + ' ' + r.d + '→' + r.m + 'm'); return; }
          const s2 = r.st === 'nip' ? 'ok' : r.st; g[s2] = (g[s2] || 0) + 1;
          if (s2 === 'diff' || s2 === 'extra') bad.push((CATK[r.c] || r.c) + ' ' + (r.z ? nf(r.z) : '') + ' 도면 ' + r.d + ' / 3D ' + r.m);
        });
        const ec = { 90: 0, 45: 0, x: 0 }; w.R.runs.forEach(r => r.steps.forEach(x => { if (x.t !== 'elbow') return; const an = +x.eang || 90; if (Math.abs(an - 90) < 1) ec[90]++; else if (Math.abs(an - 45) < 1) ec[45]++; else ec.x++; }));
        const be = { 90: 0, 45: 0 }; w.bom.rows.forEach(x => { if (x.cat === 'ELBOW') be[/45/.test((x.code || '') + ' ' + (x.desc || '')) ? 45 : 90] += +x.qty || 0; });
        a.bom = { rows: w.bom.rows.length, ok: g.ok, diff: g.diff, extra: g.extra, q: g.q, pipe: p, elb: { m: ec, d: be }, bad: bad.slice(0, 12), okc };
      } catch (e) { a.bom = null; }
    }
    try { if (W === w && !w._inRv) { const F = review(w); a.rv = { err: F.filter(f => f.lv === 'err').length, warn: F.filter(f => f.lv === 'warn').length }; } } catch (e) { }
    return a;
  }
  const pct = (a, b) => (b ? Math.round(a / b * 100) : null);
  function accSave(w) { if (!w || !w.built || w.ocrRun) return; try { w.f.acc = accOf(w); P.fPut(w.f); } catch (e) { } }
  // 자동으로 답하기: 화면의 추천 답(테두리 버튼)을 고르고, 근거가 약한 답은 '확인 필요'로 적어 둠
  /* 해석 후보 비교: 3D를 화면에 올리지 않고 만들어 자동 검증 점수만 봄 */
  /* 밸브 면까지 잰 치수(규격 밸브 길이 절반을 더한 것): 처음 읽을 때는 레듀서 뒤 크기를 아직 몰라 본관 크기로 더했을 수 있음 → 만들기 직전에 최종 크기로 다시 계산 */
  function faceFix() {
    W.R.runs.forEach((r, ri) => r.steps.forEach((s, si) => {
      if (!s.faceStd || !s.faceStd.length || s.auto !== 'ocr' || !s.ocr) return;
      const pv = si > 0 ? r.steps[si - 1] : null; let add = 0;
      s.faceStd.forEach(side => { const x = side === 'in' ? s : pv, xi = side === 'in' ? si : si - 1; if (!x || x.t !== 'valve') return; const L = stdVLen(r, xi, x); if (L) add += L / 2 + vGas(r, xi, x); });
      const f2f = [[s, si, 'in'], [pv, si - 1, 'out']].reduce((a, [x, xi, sd]) => a + (x && x.t === 'valve' && x.f2f && x.f2f.c >= 90 && !s.faceStd.includes(sd) ? x.f2f.v / 2 + vGas(r, xi, x) : 0), 0);
      const d = Math.round((+s.ocr.v + add + f2f) * 10) / 10; if (Math.abs(d - s.d) > 0.5 && Math.abs(d - s.d) < 400) { s.d = d; s.faceAdd = add; }
    }));
  }
  function prepBuild() {
    faceFix();
    { const r0 = W.R.runs[0], bm = W.bom; if (r0) { delete r0.startBlind; if (r0.startFl && bm && bm.rows) { const z = npsAt(0, 0), eq = a => a != null && Math.abs(+a - z) < 0.01;
      const nb = bm.rows.filter(r => r.cat === 'BLIND FLANGE' && eq(r.size)).reduce((a, r) => a + (+r.qty || 0), 0);
      const ub = W.R.runs.reduce((n, r, i) => n + r.steps.filter((x, j) => x.t === 'end' && x.end === 'blind' && eq(npsAt(i, j))).length, 0);
      if (nb > ub) r0.startBlind = true; } } }
    inlResolve();
    ventBranches();
  }
  /* 벤트·드레인 가지 (도면 BOM에 올렛 + 같은 크기 밸브·캡이 있을 때): 배관 옆 작은 크기 표기(3/4" 등) 자리에 가지를 만듦.
     자리 = 표기에서 가장 가까운 배관 구간 위, 이어진 치수(150+1200 등)의 이음 자리가 가까우면 그 치수값 그대로. 방향 = 그 자리에서 뻗은 가지 선. 
     가지 = 올렛 → 니플(BOM 길이, 없으면 75) → 밸브 → 니플 → 나사 캡 (현장 관례) */
  /* 작은 가지(올렛·밸브·캡)를 도면 점 p0 가까운 배관 자리에: 자동(크기 표기 자리)·직접(사용자가 도면을 누른 자리) 같이 씀. hasV: 밸브 넣기, hasC: 끝을 캡으로 → 메모 문자열 또는 null */
  function ventAt(z, p0, hasV, hasC, user) {
    const R = W.R, bm = W.bom || { rows: [] }; const qty = r => +r.qty || 1, lo = r => Math.min(+r.size || 99, +r.size2 || 99), sz = r => +r.size || +r.size2;
    const ol = bm.rows.filter(r => r.cat === 'OLET'), segs = (W.ext && W.ext._pg && W.ext._pg.segs) || [], AXS = { '+X': [0.866, 0.5], '-X': [-0.866, -0.5], '+Z': [-0.866, 0.5], '-Z': [0.866, -0.5], '+Y': [0, -1], '-Y': [0, 1] };
    const eq = a => a != null && Math.abs(+a - z) < 0.01, L = { p: p0 }; let k = R.runs.filter(r => r._vent).length;
    const nipL = (() => { const r = bm.rows.find(x => x.cat === 'NIPPLE' && eq(sz(x)) && /L\s*=\s*\d+/.test(x.desc || '')); return r ? +(/L\s*=\s*(\d+)/.exec(r.desc)[1]) : 75; })();
    let placed = 0, nV = hasV ? 1 : 0, nC = hasC ? 1 : 0, out = null;
    (() => {
        let best = null; segsOf(W).forEach(g => { if (!(npsAt(g.ri, g.si) > z)) return; const v = [g.b[0] - g.a[0], g.b[1] - g.a[1]], l2 = v[0] * v[0] + v[1] * v[1]; if (l2 < 4) return; const t = Math.max(0, Math.min(1, ((L.p[0] - g.a[0]) * v[0] + (L.p[1] - g.a[1]) * v[1]) / l2)), q = [g.a[0] + v[0] * t, g.a[1] + v[1] * t], d = Math.hypot(L.p[0] - q[0], L.p[1] - q[1]); if (d < 45 && (!best || d < best.d)) best = { g, t, q, d, Lp: Math.sqrt(l2) }; });
        if (!best) return; const { g } = best, r = R.runs[g.ri], st = r.steps[g.si]; if (!(+st.d > 0)) return;
        /* 자리: 이어진 치수의 이음 자리(25pt 안) → 그 값, 없으면 그림 비율 */
        let x = null, est = true; const oc = st.ocr; if (oc && oc.cb && oc.sum) { let bi = -1, bd = 25; oc.cb.forEach((c, i) => { const dd = Math.abs(c - best.t * best.Lp); if (dd < bd) { bd = dd; bi = i; } }); if (bi >= 0) { x = oc.sum.slice(0, bi + 1).reduce((a, v) => a + v, 0); est = false; best.bi = bi; best.q = [g.a[0] + (g.b[0] - g.a[0]) * oc.cb[bi] / best.Lp, g.a[1] + (g.b[1] - g.a[1]) * oc.cb[bi] / best.Lp]; } }
        if (x == null) x = Math.round(+st.d * best.t / 10) * 10; if (!(x > 20 && x < +st.d - 20)) return;
        /* 방향: 그 자리 근처에서 배관과 다른 축으로 뻗은 선 */
        const sd = dirBefore(g.ri, g.si), own = sd.slice(1), sc = {};
        segs.forEach(q => { if (q.isFill) return; const a = Math.hypot(q[0][0] - best.q[0], q[0][1] - best.q[1]), b = Math.hypot(q[1][0] - best.q[0], q[1][1] - best.q[1]), Lq = Math.hypot(q[1][0] - q[0][0], q[1][1] - q[0][1]); if (Lq < 3 || Math.min(a, b) > 9) return;
          const far = a < b ? q[1] : q[0], v = [far[0] - best.q[0], far[1] - best.q[1]], vl = Math.hypot(v[0], v[1]) || 1;
          DIRS.forEach(D => { if (D.slice(1) === own) return; const c = (v[0] * AXS[D][0] + v[1] * AXS[D][1]) / vl; if (c > 0.985) sc[D] = (sc[D] || 0) + Lq; }); });
        let dir = Object.keys(sc).sort((p, q) => sc[q] - sc[p])[0];
        if (!dir) { const v = [L.p[0] - best.q[0], L.p[1] - best.q[1]]; dir = DIRS.filter(D => D.slice(1) !== own).sort((p, q) => (v[0] * AXS[q][0] + v[1] * AXS[q][1]) - (v[0] * AXS[p][0] + v[1] * AXS[p][1]))[0]; }
        const id = 'VB' + (++k), tee = { t: 'tee', d: x, id, branch: dir, nps2: z, okLen: true, auto: est ? 'est' : 'ocr', _vent: 1, _p: best.q };
        if (est) tee.est = true; else { /* 사슬 치수를 가지 앞·뒤로 나눠 근거로 남김 */ const bi = best.bi, ps = oc.ps || []; tee.ocr = { v: x, c: oc.c, p: ps[0] || oc.p, h: oc.h, sum: oc.sum.slice(0, bi + 1), ps: ps.slice(0, bi + 1) }; st.ocr = Object.assign({}, oc, { v: Math.round((+oc.v - x) * 10) / 10, sum: oc.sum.slice(bi + 1), ps: ps.slice(bi + 1), p: ps[bi + 1] || oc.p }); }
        st.d = Math.round((+st.d - x) * 10) / 10; r.steps.splice(g.si, 0, tee);
        const vr = bm.rows.find(x => /V\/V|VALVE/.test(x.cat) && eq(sz(x))) || {}, vd = (vr.desc || '').toUpperCase(), vconn = /THD|NPT|SCRD|THREAD/.test(vd) ? 'thd' : /\bRF\b|RFSF|\bFF\b|FLG|FLANGE/.test(vd) ? 'flg' : 'sw', vtp = /GLOB/.test(vr.cat || '') ? 'globe' : /BALL/.test(vr.cat || '') ? 'ball' : /CHEC/.test(vr.cat || '') ? 'check' : 'gate';
        let vl = 0; try { vl = +P.dflen({ type: 'valve', nps: z, vt: vtp, conn: vconn, cls: 150 }) || 0; } catch (e) { } if (!vl) vl = 80;
        const olk = (ol.find(x => Math.abs(lo(x) - z) < 0.01) || {}).olk || (/SOCK|SOL/.test(((ol[0] || {}).code || '') + ' ' + ((ol[0] || {}).desc || '')) ? 'sol' : 'sol'); tee.olet = olk;
        let th = 0; try { const q = P.ports({ type: 'olet', pos: [0, 0, 0], axis: '+X', branch: '+Y', nps: npsAt(g.ri, g.si), nps2: z, kind: olk }).find(x => x.n === '분기'); th = q ? Math.abs(q.p[1]) : 0; } catch (e) { } if (!th) th = 60;
        const hasV = placed < nV, steps = hasV ? [{ t: 'valve', d: Math.round(th + nipL + vl / 2), vt: vtp, conn: vconn, okLen: true, auto: 'fit' }, { t: 'end', d: Math.round(vl / 2 + nipL), end: placed < nC ? 'cap' : 'open', okLen: true, auto: 'fit' }] : [{ t: 'end', d: Math.round(th + nipL), end: placed < nC ? 'cap' : 'open', okLen: true, auto: 'fit' }];
        R.runs.push({ id: 'V' + k, start: { tee: id }, dir, nps: z, steps, _vent: 1 }); placed++;
        out = (g.ri + 1) + '-' + (g.si + 1) + ' ' + nf(z) + ' ' + (user ? '가지(' + (hasV ? '올렛·밸브' : '올렛') + (hasC ? '·캡' : '') + ')를 누른 자리' : '벤트 가지(올렛·밸브·캡)를 ' + (est ? '그림 비율로 어림한' : '도면 치수') + ' 자리') + '(' + x + 'mm)에 넣었습니다';
      })();
    return out;
  }
  function ventBranches() {
    const R = W.R, bm = W.bom; if (!bm || !bm.rows || !W.ext || R.runs.some(r => r._vent)) return;
    const qty = r => +r.qty || 1, lo = r => Math.min(+r.size || 99, +r.size2 || 99), sz = r => +r.size || +r.size2;
    const ol = bm.rows.filter(r => r.cat === 'OLET'); if (!ol.length) return;
    const bys = new Map(); ol.forEach(r => { const z = lo(r); if (z < 99) bys.set(z, (bys.get(z) || 0) + qty(r)); });
    W.ventNote = []; W.ventPts = [];
    bys.forEach((n, z) => {
      const eq = a => a != null && Math.abs(+a - z) < 0.01;
      const nV = bm.rows.filter(r => /V\/V|VALVE/.test(r.cat) && eq(sz(r))).reduce((a, r) => a + qty(r), 0), nC = bm.rows.filter(r => r.cat === 'CAP' && eq(sz(r))).reduce((a, r) => a + qty(r), 0);
      const labs = sizeLabels(W).filter(l => l.b == null && eq(l.a)); let placed = 0;
      labs.forEach(L => { if (placed >= n) return; const m = ventAt(z, L.p, placed < nV, placed < nC); if (m) { W.ventNote.push(m); (W.ventPts = W.ventPts || []).push({ msg: m, p: L.p }); placed++; } });
    });
  }
  /* 도면 BOM에 올렛(웰돌렛·소콜렛 등)이 있으면, 같은 가지 크기의 축소 티 중 BOM 티 수를 넘는 것을 올렛으로 */
  function oletize(objs, bom) {
    if (!bom || !bom.rows || !P.teeToOlet) return [];
    const eq = (a, b) => a != null && b != null && Math.abs(+a - +b) < 0.01, out = [];
    const ol = bom.rows.filter(r => r.cat === 'OLET' && (r.size || r.size2));
    const bys = new Map(); ol.forEach(r => { /* 올렛 크기는 '가지×본관'(3/4"×4")·'본관×가지' 둘 다 씀 → 작은 쪽이 가지 */ const a = +r.size || null, b = +r.size2 || null, z2 = a && b ? Math.min(a, b) : (a || b), k = String(z2); const e = bys.get(k) || { z2, n: 0, kind: r.olk || 'wol', z: a && b ? Math.max(a, b) : null }; e.n += (+r.qty || 1); bys.set(k, e); });
    bys.forEach(e => {
      const tees = objs.filter(o => o.type === 'tee' && eq(o.nps2 || o.nps, e.z2) && +o.nps2 < +o.nps && (!e.z || eq(o.nps, e.z)));
      const bt = bom.rows.filter(r => r.cat === 'TEE' && eq(r.size2, e.z2)).reduce((a, r) => a + (+r.qty || 1), 0);
      const have = objs.filter(o => o.type === 'olet' && eq(o.nps2 || o.nps, e.z2)).length; /* 이미 올렛으로 만든 것(벤트 가지 등)은 빼고 */
      let n = Math.min(e.n - have, tees.length - bt);
      for (const t of tees) { if (n <= 0) break; const r = P.teeToOlet(objs, t, e.kind); if (r) { n--; out.push(r.olet); } }
    });
    return out;
  }
  function trialVf(w) {
    try { prepBuild(); const b = buildRoute(w.R, w.src); oletize(b.objs, w.bom); const keep = w.bErrs; w.bErrs = (b.errs || []).concat(b.notes || []); w._trialObjs = b.objs; const v = verify(w); w.bErrs = keep; delete w._trialObjs; return v; } catch (e) { delete w._trialObjs; return null; }
  }
  const ALTPH = { roll: v => /^roll:/.test(v), type: v => /^type:(flange|gate|check|globe|ball)$/.test(v), end: v => /^end:(open|cap|blind|flange)$|^end:elbow:[^:]+:g$/.test(v), branch: v => /^br:[\d.]+$/.test(v), rsize: v => /^rs:[\d.]+$/.test(v), vsize: v => /^vs:[\d.]+$/.test(v) };
  const vfBad = v => v ? v.items.reduce((a, i) => a + (i.lv === 'ok' ? 0 : (i.w || 1)), 0) : 1e9; /* BOM 개수 차이는 차이만큼(최대 5) */
  async function pickBest(w0, S0, say) {
    const restore = () => { const o = JSON.parse(S0); w0.R = o.R; w0.q = o.q; w0.excl = o.excl; w0.startAt = o.startAt; w0.startNear = o.startNear; w0.hist = o.hist.slice(); w0.sizeAns = o.sizeAns; w0.dropped = o.dropped; };
    const dec0 = []; restore(); await answerAll(w0, {}, dec0); if (W !== w0) return null;
    let best = { ov: {}, v: trialVf(w0) }; const base = best.v; if (!base || vfBad(base) === 0) return { ov: {}, base, v: base, ch: [] };
    // 시험할 결정: 근거가 약했던 답 먼저, 그다음 경사·표시 종류·끝 처리
    w0._pkLog = ['base ' + vfBad(base) + ' dec ' + dec0.map(d => d.key + '=' + d.a + (d.why ? '*' : '')).join(' ')];
    /* 치수를 못 읽은 구간: 근처에 안 쓰인 도면 치수가 있으면 그 값도 후보 */
    const usedP = []; w0.R.runs.forEach(r => r.steps.forEach(st => [st.ocr, st.f2f].forEach(o => { if (o && o.p) usedP.push(o.p); if (o && o.ps) usedP.push(...o.ps); })));
    const br = w0.bom && w0.bom.rect, free = (w0.nums || []).filter(n => n && n.p && +n.v > 0 && !usedP.some(u => Math.hypot(u[0] - n.p[0], u[1] - n.p[1]) < 1) && !(br && n.p[0] >= br[0] - 4 && n.p[0] <= br[2] + 4 && n.p[1] >= br[1] - 4 && n.p[1] <= br[3] + 4));
    dec0.forEach(d => { if (d.ph !== 'len' || !d.why || !d.seg || !d.seg[0]) return; const vs = free.filter(n => segDist(n.p, d.seg[0], d.seg[1]) < 110).sort((x, y) => segDist(x.p, d.seg[0], d.seg[1]) - segDist(y.p, d.seg[0], d.seg[1])).slice(0, 3); if (vs.length) d.lenAlts = vs.map(n => 'lenv:' + n.v + '@' + n.p[0].toFixed(2) + ',' + n.p[1].toFixed(2)); });
    const cand = dec0.filter(d => d.lenAlts || (ALTPH[d.ph] && d.opts.filter(ALTPH[d.ph]).length > 1)).sort((x, y) => (y.why ? 1 : 0) - (x.why ? 1 : 0));
    const ch = []; let n = 0;
    /* 기호 종류를 바꾸는 답(플랜지 쌍 ↔ 밸브)은 그림 모양으로 이미 가려진 것이라 마지막에: 1차는 같은 무리 안(밸브 종류·크기·끝 처리 등), 2차에만 플랜지↔밸브 */
    const cls = o => o === 'type:flange' ? 'F' : /^type:/.test(o) ? 'V' : o, swap = (d, o) => d.ph === 'type' && cls(o) !== cls(d.a);
    for (const pass of [0, 1]) for (const d of cand) {
      if (n >= 24 || (B && B.stop)) break;
      if (pass === 1 && vfBad(best.v) === 0) break;
      let alts = d.lenAlts || d.opts.filter(ALTPH[d.ph]).filter(o => o !== d.a);
      if (/^(branch|rsize|vsize)$/.test(d.ph)) { const ix = d.opts.indexOf(d.a); alts = alts.filter(o => Math.abs(d.opts.indexOf(o) - ix) <= 2); }
      alts = alts.filter(o => (pass === 1) === swap(d, o));
      for (const o of alts) {
        if (n >= 24) break; n++; if (say) say('해석 후보 비교 중… (' + n + ')');
        restore(); const ov = Object.assign({}, best.ov, { [d.key]: o }); await answerAll(w0, ov, null); if (W !== w0) return null;
        const v = trialVf(w0); (w0._pkLog = w0._pkLog || []).push(d.key + ' ' + o + ' → ' + vfBad(v) + (v ? ' [' + v.items.filter(i => i.lv !== 'ok').map(i => i.cat + ':' + i.msg.slice(0, 30)).join(' | ') + ']' : ''));
        if (v && vfBad(v) < vfBad(best.v)) { ch.push({ d, from: d.a, to: o, b4: vfBad(best.v), af: vfBad(v) }); best = { ov, v }; }
        if (n % 3 === 0) await tick();
      }
    }
    return { ov: best.ov, base, v: best.v, ch };
  }
  /* 검토·자동 검증 → 일괄 목록 확인 항목 (src 'rv': 다시 만들면 새로 계산) */
  function rvFlags(w0, flags) {
    review(w0).filter(f => f.lv !== 'info').forEach(f => { if (f.ph && flags.some(g => g.ri === f.ri && g.si === f.si && g.ph === f.ph)) return; if (f.cat === '치수' && flags.some(g => g.ri === f.ri && g.si === f.si && g.ph === 'len')) return; flags.push({ ri: f.ri, si: f.si, ph: f.ph || 'done', at: f.at || f.cat, why: f.msg, lv: f.lv, fkPick: f.fkPick, fks: f.fks, fls: f.fls, bm: f.bm, p: f.p, join: f.join, src: 'rv' }); });
    let vf = null; try { vf = verify(w0); w0.vf = vf; vf.items.forEach(it => { if (it.lv === 'ok' || it.cat === 'BOM' || it.cat === '조립') return; if (it.ri != null && flags.some(g => g.ri === it.ri && g.si === it.si)) return; flags.push({ ri: it.ri, si: it.si, ph: it.ph || 'done', at: it.at || '도면 위치', why: it.msg, lv: it.lv === 'bad' ? 'warn' : 'warn', p: it.p, src: 'rv' }); }); } catch (e) { }
    return vf; }
  /* 질문에 자동으로 답하기 (ov: 이 질문은 이 답으로, dec: 고른 답 기록) */
  async function answerAll(w0, ov, dec, say) {
    const flags = [];
    if (!w0.R.line_no) flags.push({ ri: 0, si: 0, ph: 'size', at: '표제란', why: '라인 번호를 못 읽음 — 같은 라인의 다른 장과 이어 붙이지 못합니다' });
    for (let n = 0; n < 600 && W === w0; n++) {
      wRender();
      const q = W.q; if (q.phase === 'done') break;
      const r = W.R.runs[q.ri], s = r && r.steps[q.si], at = q.phase === 'size' ? '시작' : (q.ri + 1) + '-' + (q.si + 1);
      const on = document.querySelector('#wzhid .wzb button.on'), dv = on && on.dataset.wz;
      const key = q.ri + '.' + q.si + '.' + q.phase, opts = [...document.querySelectorAll('#wzhid .wzb button[data-wz]')].map(b => b.dataset.wz);
      let a = dv, why = null;
      if (q.phase === 'size') { if (!(W.title && W.title.nps)) why = '배관 크기를 표제란에서 못 읽음 — ' + nf(W.R.nps || 2) + '로 봄'; if (!a) a = 'size:' + (W.R.nps || 2); }
      else if (q.phase === 'len') { const d = $('wzd'); if (d && d.value) { a = 'len'; if (s.ocr && (s.ocr.c < 60 || s.ocr.amb)) why = '길이 ' + s.ocr.v + ' — 읽은 확신 ' + s.ocr.c + '%' + (s.ocr.amb ? ', 근처에 다른 숫자' : ''); } else { a = 'len:skip'; why = '길이 치수를 못 읽음 — 어림값 ' + s.d + ' mm'; } }
      else if (q.phase === 'slope') { a = 'slope:fig'; why = '경사 각도 치수 없음 — 그림 비율대로'; }
      else if (q.phase === 'roll') { if (!s.roll.sure) why = '경사 면(수평/수직)을 빗금으로 확정 못 함'; }
      else if (q.phase === 'type') { if (!a) { a = 'type:flange'; why = '표시 종류를 모름 — 플랜지로 봄'; } }
      else if (q.phase === 'end') { if (!a) { a = 'end:open'; why = '배관 끝 처리를 모름 — 기존 배관 연결로 봄'; } }
      else if (q.phase === 'rsize') why = '레듀서 크기 추정 — ' + (a ? a.split(':')[1] + '"' : '');
      else if (q.phase === 'branch') { const lz = labelBranch(s.id); why = lz != null && a === 'br:' + lz ? null : a && a !== 'br:' + npsAt(q.ri, q.si) ? '가지 배관 크기 — 도면 BOM 보고 ' + a.split(':')[1] + '"로 봄' : '가지 배관 크기 — 본관과 같다고 봄'; }
      if (ov && ov[key] && /^lenv:/.test(ov[key]) && q.phase === 'len') { /* 안 쓰인 도면 치수를 이 구간 길이로 */ const m = ov[key].match(/^lenv:([\d.]+)@([\d.\-]+),([\d.\-]+)$/), d = $('wzd'); if (m && d) { s.ocr = { v: +m[1], c: 90, p: [+m[2], +m[3]], amb: false, off: false, re: 1 }; d.value = m[1]; a = 'len'; why = null; } }
      else if (ov && ov[key] && opts.includes(ov[key])) { a = ov[key]; why = null; }
      if (dec && a) dec.push({ key, ri: q.ri, si: q.si, ph: q.phase, a, opts, why, seg: q.phase === 'len' && s && s._p ? [q.si === 0 ? r._p0 : r.steps[q.si - 1]._p, s._p] : null });
      if (!a) { flags.push({ ri: q.ri, si: q.si, ph: q.phase, at, why: '자동으로 답하지 못함' }); break; }
      if (why) flags.push({ ri: q.ri, si: q.si, ph: q.phase, at, why });
      const sig = JSON.stringify(W.q) + '|' + W.hist.length;
      wAnswer(a);
      if (JSON.stringify(W.q) + '|' + W.hist.length === sig) { flags.push({ ri: q.ri, si: q.si, ph: q.phase, at, why: '자동으로 넘기지 못함' }); break; }
      if (n % 8 === 7) await tick();
    }
    return flags;
  }
  async function autoOne(it, say) {
    W = null;
    await wizard(it.id);
    if (!W || W.fid !== it.id) { const m = document.querySelector('#wzhid .wz b'); return { st: 'fail', why: m ? m.textContent : '도면을 읽지 못했습니다' }; }
    const w0 = W; w0.auto = true;
    const t0 = Date.now();
    while (w0.ocrRun && Date.now() - t0 < 300000) { say(w0.ocrMsg || '도면 읽는 중…'); await tick(400); if (B && B.stop) break; }
    if (w0.title && w0.title.line_no && !w0.R.line_no) w0.R.line_no = w0.title.line_no;
    if (window.__testStartNear && !w0.hist.length) { wSnap(); w0.startNear = window.__testStartNear.slice(); if (!wReroute()) w0.startNear = null; } /* 시험용: 사용자가 초록 원을 눌러 시작점을 고른 경우 흉내 */
    const S0 = JSON.stringify({ R: w0.R, q: w0.q, excl: w0.excl, startAt: w0.startAt, startNear: w0.startNear, hist: w0.hist, sizeAns: w0.sizeAns || false, dropped: w0.dropped || null });
    say('질문에 자동으로 답하는 중…');
    let pk = null; try { pk = await pickBest(w0, S0, say); } catch (e) { pk = null; }
    if (W !== w0) return { st: 'fail', why: '중간에 멈췄습니다 (만드는 동안 다른 도면을 열었거나 멈추기를 눌렀습니다)' };
    { const o = JSON.parse(S0); w0.R = o.R; w0.q = o.q; w0.excl = o.excl; w0.startAt = o.startAt; w0.startNear = o.startNear; w0.hist = o.hist.slice(); w0.sizeAns = o.sizeAns; w0.dropped = o.dropped; }
    const flags = await answerAll(w0, pk ? pk.ov : {}, null, say);
    w0.autoPick = pk && pk.ch.length ? pk.ch : null;
    if (W !== w0) return { st: 'fail', why: '중간에 멈췄습니다 (만드는 동안 다른 도면을 열었거나 멈추기를 눌렀습니다)' };
    if (W.q.phase !== 'done') { W.q = { ri: 0, si: 0, phase: 'done' }; }
    say('3D 만드는 중…');
    await wBuild();
    w0.auto = false;
    const sh = w0.f.sheet || {}, nObj = (w0.built || []).length;
    const acc = accOf(w0); w0.f.acc = acc; await P.fPut(w0.f);
    const okc = acc.bom && acc.bom.okc; // 도면 BOM 수량이 맞는 품목은 추정 답도 맞는 것으로 봄
    if (okc) { const drop = { type: okc.valve, branch: okc.tee, rsize: okc.red, end: okc.end }; for (let k = flags.length - 1; k >= 0; k--) if (drop[flags[k].ph]) flags.splice(k, 1); }
    // 전문가 검토 결과 합치기 (같은 곳·같은 질문은 한 번만)
    const vf = rvFlags(w0, flags);
    w0.big = null; // 메모리 아끼기 (다시 열 때 그림)
    return { st: 'ok', W: w0, vf: vf && vf.score, flags, n: nObj, ln: sh.ln || w0.R.line_no || '', sht: sh.sht, of: sh.of, placed: w0.placed, cls: w0.clsCode, acc };
  }
  async function batchPick() {
    const fs = (await P.fAll()).filter(f => f.kind !== 'photo' && f.type === 'application/pdf' && (!f.job || f.job === P.curJob())).sort((a, b) => natCmp(a.name, b.name));
    P.ov('여러 장 한 번에 3D로', `<div class="bt"><p class="bt-lead">고른 도면을 차례로 읽어 질문에 자동으로 답하고 3D로 만듭니다. 같은 라인 번호의 장은 끝끼리 이어 붙이고, 라인 클래스가 있으면 자재 사양도 넣습니다. 근거가 약한 답은 <b>확인 필요</b>로 모아 마지막에 보여 드립니다.</p>
${fs.length ? `<table class="btt"><thead><tr><th style="width:36px"><input type="checkbox" id="btall" checked></th><th>도면</th><th>상태</th></tr></thead><tbody>${fs.map(f => `<tr><td><input type="checkbox" class="btck" value="${f.id}" checked></td><td>${E(f.name)}</td><td class="mut">${f.route ? '3D로 만든 적 있음 (다시 만듦)' : '처음'}</td></tr>`).join('')}</tbody></table>
<div class="row bt-ft"><button data-att="back">← 첨부 목록</button><span style="flex:1"></span><button data-bt="go" class="pri">선택한 도면 3D로 만들기</button></div>` : '<p class="mut">PDF 도면이 없습니다. 먼저 첨부 목록에서 도면을 추가해 주세요.</p><div class="row bt-ft"><button data-att="back">← 첨부 목록</button></div>'}</div>`, true);
    const al = $('btall'); if (al) al.onchange = () => document.querySelectorAll('.btck').forEach(c => { c.checked = al.checked; });
  }
  async function batchRun(ids) {
    const all = await P.fAll();
    B = { list: ids.map(id => { const f = all.find(x => x.id === id); return { id, name: f ? f.name : id, st: 'wait' }; }), stop: false, run: true, t0: Date.now() };
    await bRunItems(B.list);
  }
  /* 실패·건너뛴 도면만 다시 (성공한 도면은 그대로) */
  async function batchRetry(idx) {
    if (!B || B.run) return;
    const L = (idx == null ? B.list.filter(x => x.st === 'fail' || x.st === 'skip') : [B.list[idx]]).filter(Boolean);
    if (!L.length) return;
    L.forEach(x => { Object.keys(x).forEach(k => { if (!['id', 'name'].includes(k)) delete x[k]; }); x.st = 'wait'; });
    B.stop = false; B.run = true; await bRunItems(L);
  }
  async function bRunItems(items) {
    let hid = $('wzhid'); if (!hid) { hid = document.createElement('div'); hid.id = 'wzhid'; hid.setAttribute('aria-hidden', 'true'); document.body.appendChild(hid); }
    const ov0 = P.ov; P.ov = (t, h) => { hid.innerHTML = h; };
    const show = () => ov0('여러 장 한 번에 3D로', bHtml(), true);
    show();
    try {
      for (const it of items) {
        if (B.stop) { it.st = 'skip'; continue; }
        it.st = 'run'; it.msg = '도면 읽는 중…'; show();
        const say = m => { it.msg = m; const el = document.querySelector('[data-btmsg="' + it.id + '"]'); if (el) el.textContent = m; };
        try { Object.assign(it, await autoOne(it, say)); } catch (e) { it.st = 'fail'; it.why = e.message; }
        show();
      }
    } finally { P.ov = ov0; hid.innerHTML = ''; B.run = false; W = null; }
    show();
  }
  // 같은 이유는 한 줄로 (예: 1-2 1-3 1-5 표시 종류를 모름)
  function fGroup(fl) { const m = new Map(); fl.forEach((f, j) => { const k = f.why.replace(/\d+(\.\d+)?\s*mm|\d+%|— [^—]*\d[^—]*$/g, '#'); const g = m.get(k) || m.set(k, { why: f.why, js: [], n: 0 }).get(k); g.js.push(j); g.n++; if (g.n > 1) g.why = f.why.replace(/\s*[—-]\s*(어림값|읽은 확신)[^—]*$/, '') + (/(어림값)/.test(f.why) ? ' — 어림값 사용' : ''); }); return [...m.values()]; }
  function bHtml() {
    const L = B.list, done = L.filter(x => x.st === 'ok'), rem = x => (x.flags || []).filter(f => !f.done).length, nf2 = L.reduce((a, x) => a + rem(x), 0), nAll = L.reduce((a, x) => a + (x.flags ? x.flags.length : 0), 0), cur = L.findIndex(x => x.st === 'run');
    const prog = Math.round(L.filter(x => !['wait', 'run'].includes(x.st)).length / L.length * 100);
    const vfb = x => x.vf != null ? ` <span class="bdg ${x.vf >= 95 ? 'ok' : x.vf >= 80 ? 'warn' : 'bad'}" title="자동 검증: 도면 요소와 3D가 맞는 비율">검증 ${x.vf}%</span>` : '';
    const stc = x => (x.st === 'ok' ? (rem(x) ? `<span class="bdg warn">확인 ${rem(x)}${rem(x) < x.flags.length ? ' / ' + x.flags.length : ''}</span>` : x.flags.length ? '<span class="bdg ok">확인 완료</span>' : '<span class="bdg ok">완료</span>') : x.st === 'run' ? '<span class="bdg run">진행 중</span>' : x.st === 'fail' ? '<span class="bdg bad">실패</span>' : x.st === 'skip' ? '<span class="bdg">건너뜀</span>' : '<span class="bdg">대기</span>') + (x.st === 'ok' ? vfb(x) : '');
    const joinT = x => !x.placed ? '<span class="mut">—</span>' : x.placed.kind === 'join' ? '🔗 ' + E(x.placed.lab.replace(/\s*\(.*?\)\s*/, ' ')) : '📍 좌표';
    const row = (x, i) => `<tr class="${x.st === 'run' ? 'on' : ''}"><td class="num">${i + 1}</td><td><div class="bt-n">${E(x.name)}</div>${x.st === 'run' ? `<div class="mut" data-btmsg="${x.id}">${E(x.msg || '')}</div>` : x.st === 'fail' ? `<div class="bt-err">${E(x.why || '')}</div>` : ''}</td>
<td>${x.st === 'ok' ? E(x.ln || '—') + (x.sht ? ` <span class="mut">${x.sht}/${x.of || '?'}</span>` : '') : ''}</td><td class="num">${x.st === 'ok' ? x.n : ''}</td><td>${x.st === 'ok' ? joinT(x) : ''}</td><td>${x.st === 'ok' && x.cls ? E(x.cls) : ''}</td><td>${stc(x)}</td>
<td class="nw">${x.st === 'ok' ? `<button data-bt="open:${i}" class="ghost" ${B.run ? 'disabled title="모든 도면을 다 만든 뒤에 열 수 있습니다"' : ''}>${rem(x) ? '확인하기' : '열기'}</button>` : (x.st === 'fail' || x.st === 'skip') && !B.run ? `<button data-bt="retry:${i}" class="ghost">↻ 다시 시도</button>` : ''}</td></tr>${x.st === 'ok' && x.flags.length ? `<tr class="bt-fl"><td></td><td colspan="7"><ul class="bt-fx">${fGroup(x.flags).map(g => { const dn = g.js.every(j => x.flags[j].done); return `<li class="${dn ? 'dn' : ''}"><label class="fk" title="고칠 것이 없으면 완료로 표시"><input type="checkbox" data-fk="${i}:${g.js.join(',')}"${dn ? ' checked' : ''}${B.run ? ' disabled' : ''}> 완료</label>${g.js.map(j => `<button class="lnk${x.flags[j].done ? ' ok' : ''}" data-bt="fix:${i}:${j}" title="눌러서 그 자리 고치기">${x.flags[j].done ? '✓ ' : ''}${E(x.flags[j].at)}</button>`).join(' ')} <span class="fw">${E(g.why)}</span>${!B.run && x.W && g.js.some(j => x.flags[j].fkPick && x.flags[j].fks) ? fkPickHtml(x.W.R, x.flags[g.js.find(j => x.flags[j].fkPick && x.flags[j].fks)].fks, i, x.flags[g.js.find(j => x.flags[j].fkPick && x.flags[j].fks)].fls) : ''}${!B.run && x.W ? g.js.filter(j => x.flags[j].bm).map(j => bmBtns(x.flags[j].bm, i)).join('') : ''}</li>`; }).join('')}</ul>${rem(x) > 1 && !B.run ? `<div class="bt-fa"><button class="lnk" data-bt="alldone:${i}">이 도면 남은 ${rem(x)}개 모두 완료로 표시</button></div>` : ''}</td></tr>` : ''}`;
    const head = B.run ? `<div class="bt-hd"><div class="wzbar"><i style="width:${prog}%"></i></div><span class="mut">${cur + 1} / ${L.length}</span><button data-bt="stop" class="ghost">${B.stop ? '멈추는 중…' : '멈추기'}</button></div>`
      : `<div class="bt-sum"><div><b>${done.length}</b><span>3D 완료</span></div><div><b>${L.filter(x => x.st === 'fail').length}</b><span>실패</span></div><div class="${nf2 ? 'w' : ''}"><b>${nf2}${nAll && nf2 < nAll ? '<small> / ' + nAll + '</small>' : ''}</b><span>${nAll && !nf2 ? '확인 모두 완료' : '남은 확인'}</span></div><div><b>${done.reduce((a, x) => a + x.n, 0)}</b><span>부품</span></div><div><b>${done.filter(x => x.placed).length}</b><span>이어 붙임</span></div></div>`;
    return `<div class="bt">${head}<table class="btt"><thead><tr><th class="num">#</th><th>도면</th><th>라인 번호</th><th class="num">부품</th><th>이음</th><th>클래스</th><th>상태</th><th></th></tr></thead><tbody>${L.map(row).join('')}</tbody></table>
${B.run ? '<p class="mut">도면마다 치수·BOM 글자를 읽느라 한 장에 수십 초 걸립니다. 이 창을 닫지 마세요.</p>' : `${B.final ? `<p class="bt-ok">✓ 최종 3D를 만들었습니다 — 도면 ${done.length}장, 부품 ${done.reduce((a, x) => a + x.n, 0)}개.</p>` : `<p class="mut">확인 항목(밑줄)을 누르면 그 자리 질문으로 가고, 답하면 그 장만 다시 만들어 <b>✓ 완료</b>로 표시됩니다. 고칠 것이 없으면 '완료'에 체크하세요. 남은 확인이 0이 되면 <b>최종 3D 만들기</b>로 마무리합니다.</p>`}
<div class="row bt-ft"><button data-att="back">← 첨부 목록</button><span style="flex:1"></span>${L.some(x => x.st === 'fail' || x.st === 'skip') ? `<button data-bt="retryall">↻ 실패한 도면 다시 시도 (${L.filter(x => x.st === 'fail' || x.st === 'skip').length})</button>` : ''}<button data-bt="acc" class="ghost">📊 정확도 점검</button><button data-bt="see" class="ghost">3D 미리 보기</button>${done.length ? `<button data-bt="final" class="pri"${nf2 ? ` disabled title="남은 확인 ${nf2}개를 고치거나 완료로 표시하세요"` : ''}>${B.final ? '✓ 최종 3D 다시 만들기' : nf2 ? '최종 3D 만들기 (남은 확인 ' + nf2 + ')' : '최종 3D 만들기'}</button>` : ''}</div>`}</div>`;
  }
  async function bOpen(i, j) {
    const it = B.list[i]; if (!it || !it.W) return;
    W = it.W; W.batchI = i; W.fixJ = j;
    if (!W.big) { W.big = document.createElement('canvas'); await P.drawFile(W.f, W.big, 3200); }
    const f = j == null ? null : it.flags[j];
    if (f && f.join) { W.q = { ri: 0, si: 0, phase: 'done' }; wRender(); await wBuild(); return; } /* '이어 붙일 곳'은 3D를 만든 화면에 있음 */
    if (f && f.ph && !['done', 'size'].includes(f.ph) && W.R.runs[f.ri] && W.R.runs[f.ri].steps[f.si]) { rvJump(f); return; }
    else if (f && f.ph === 'size') { W.q = { ri: 0, si: 0, phase: 'size' }; W.fixAt = W.hist.length; }
    else { W.q = { ri: 0, si: 0, phase: 'done' }; W.fixAt = null; }
    wRender();
    if (f && f.p && (f.ri == null || !f.ph || f.ph === 'done')) wView([f.p], 'pt'); /* 자동 검증 항목: 도면의 그 자리 */
  }
  document.getElementById('isob').addEventListener('change', e => { const c = e.target.closest('[data-fk]'); if (!c || !B || B.run) return; const [i, js] = c.dataset.fk.split(':'), it = B.list[+i]; if (!it) return; js.split(',').forEach(j => { if (it.flags[+j]) it.flags[+j].done = c.checked; }); P.ov('여러 장 한 번에 3D로', bHtml(), true); });
  /* 최종 3D 만들기: 모든 장을 마지막 답으로 다시 만들고(장끼리 이음 포함) 3D 화면으로 */
  async function bFinal(force) {
    if (!B || B.run) return; const L = B.list.filter(x => x.st === 'ok' && x.W); if (!force && L.some(x => (x.flags || []).some(f => !f.done))) return;
    const keep = P.ov, hid = $('wzhid') || document.body.appendChild(Object.assign(document.createElement('div'), { id: 'wzhid' })); hid.setAttribute('aria-hidden', 'true'); P.ov = (t, h) => { hid.innerHTML = h; };
    let n = 0; try { for (const it of L) { W = it.W; try { await wBuild(); it.n = (W.built || []).length; it.placed = W.placed; n += it.n; } catch (e) { } } } finally { P.ov = keep; hid.innerHTML = ''; W = null; }
    B.final = Date.now(); P.lg && P.lg('최종 3D 만들기 — 도면 ' + L.length + '장, 부품 ' + n + '개');
    P.ov('여러 장 한 번에 3D로', bHtml(), true);
    setTimeout(() => { $('iso').hidden = true; P.focus(P.getObjs().filter(o => B.list.some(it => o.src === 'iso:' + it.id)).map(o => o.id)); }, 900);
  }
  function bBack() { if (!B) return; const w = W; if (w && w.batchI != null) { const it = B.list[w.batchI]; if (it) { if (w.fixJ != null && it.flags[w.fixJ]) it.flags[w.fixJ].done = true; w.fixJ = null; it.vf = w.vf ? w.vf.score : it.vf; it.acc = w.f.acc || it.acc; it.n = (w.built || []).length; it.placed = w.placed; w._fkNo = null; w._pick = null; w._elbHint = null;
      try { const old = it.flags.filter(f => f.src === 'rv'), nfl = it.flags.filter(f => f.src !== 'rv'), vf = rvFlags(w, nfl); nfl.forEach(f => { if (f.src === 'rv' && old.some(o => o.done && o.why === f.why)) f.done = true; }); it.flags = nfl; if (vf) it.vf = vf.score; } catch (e) { try { fkRefresh(it, false); } catch (e2) { } } } } P.ov('여러 장 한 번에 3D로', bHtml(), true); }
  async function accReport() {
    const fs = (await P.fAll()).filter(f => f.acc && (!f.job || f.job === P.curJob())).sort((a, b) => natCmp(a.name, b.name));
    const T = { ok: 0, diff: 0, extra: 0, pk: 0, pn: 0, e: 0, en: 0, l: { ocr: 0, fit: 0, user: 0, est: 0, n: 0 } };
    fs.forEach(f => { const a = f.acc; Object.keys(T.l).forEach(k => { T.l[k] += a.len[k] || 0; }); if (a.bom) { T.ok += a.bom.ok; T.diff += a.bom.diff; T.extra += a.bom.extra; T.pk += a.bom.pipe.ok; T.pn += a.bom.pipe.n; const e = a.bom.elb; T.en++; if (e.m[90] === e.d[90] && e.m[45] === e.d[45] && !e.m.x) T.e++; } });
    const P1 = (a, b) => { const v = pct(a, b); return v == null ? '—' : v + '%'; };
    const cmp = T.ok + T.diff + T.extra;
    const rows = fs.map(f => { const a = f.acc, b = a.bom, l = a.len, c = b ? b.ok + b.diff + b.extra : 0;
      return `<tr><td><div class="bt-n">${E(f.name)}</div><div class="mut">${E(a.ln || '')}</div></td><td class="num">${b ? P1(b.ok, c) : '<span class="mut">BOM 없음</span>'}</td><td class="num">${b ? (b.pipe.n ? b.pipe.ok + '/' + b.pipe.n : '—') : ''}</td><td class="num">${b ? (b.elb.m[90] === b.elb.d[90] && b.elb.m[45] === b.elb.d[45] && !b.elb.m.x ? '✓' : `<span class="bad">${b.elb.m[90]}·${b.elb.m[45]} / ${b.elb.d[90]}·${b.elb.d[45]}</span>`) : ''}</td><td class="num">${P1(l.ocr, l.n)}</td><td class="num">${P1(l.fit, l.n)}</td><td class="num">${l.est ? '<span class="bad">' + l.est + '</span>' : '0'}</td><td class="num">${a.rv ? (a.rv.err ? '<span class="bad">' + a.rv.err + '</span>' : '0') + ' · ' + a.rv.warn : '—'}</td></tr>${b && b.bad.length ? `<tr class="bt-fl"><td colspan="8"><ul>${b.bad.map(t => '<li>' + E(t) + '</li>').join('')}</ul></td></tr>` : ''}`; }).join('');
    P.ov('정확도 점검', `<div class="bt"><p class="bt-lead">3D로 만든 도면마다 <b>도면 BOM</b>(도면에서 읽은 자재표)과 3D 자재를 맞춰 본 결과입니다. 도면 BOM 글자를 잘못 읽은 경우도 차이로 나오니, 차이 항목은 도면과 함께 확인하세요.</p>
${fs.length ? `<div class="bt-sum"><div><b>${fs.length}</b><span>도면</span></div><div><b>${P1(T.ok, cmp)}</b><span>부품 수 일치 (${T.ok}/${cmp} 품목 · 가스켓·볼트 제외)</span></div><div><b>${P1(T.pk, T.pn)}</b><span>배관 길이 일치</span></div><div><b>${T.en ? T.e + '/' + T.en : '—'}</b><span>엘보 수·각도 일치</span></div><div><b>${P1(T.l.ocr + T.l.fit, T.l.n)}</b><span>치수 근거 있음 (도면 ${P1(T.l.ocr, T.l.n)} · ASME ${P1(T.l.fit, T.l.n)})</span></div><div class="${T.l.est ? 'w' : ''}"><b>${T.l.est}</b><span>어림값 구간</span></div></div>
<table class="btt"><thead><tr><th>도면</th><th class="num">부품 일치</th><th class="num">배관 길이</th><th class="num">엘보 (3D / BOM)</th><th class="num">치수: 도면</th><th class="num">ASME</th><th class="num">어림값</th><th class="num">검토 오류·확인</th></tr></thead><tbody>${rows}</tbody></table>
<p class="mut">부품 일치 = 품목·크기별 수량이 도면 BOM과 같은 비율 (배관은 길이로 따로, 가스켓·볼트는 플랜지를 따라가므로 제외). 배관 길이는 BOM이 구매 길이(올림)라 3D가 조금 짧아도 같음으로 봅니다. 엘보는 90°·45° 개수.</p>
<div class="row bt-ft"><button data-att="back">← 첨부 목록</button>${B && !B.run ? '<button data-bt="res">← 일괄 변환 결과</button>' : ''}<span style="flex:1"></span><button data-bt="csv">CSV로 저장</button></div>` : '<p class="mut">아직 점검할 도면이 없습니다. 도면을 3D로 만들면 여기에 쌓입니다.</p><div class="row bt-ft"><button data-att="back">← 첨부 목록</button></div>'}</div>`, true);
    accReport.fs = fs;
  }
  function accCsv() {
    const fs = accReport.fs || [], q = v => '"' + String(v == null ? '' : v).replace(/"/g, '""') + '"';
    const L = [['도면', '라인 번호', '부품 일치 품목', '부품 차이', '도면에 없음', '배관 길이 일치', '배관 품목', '3D 90°', '3D 45°', 'BOM 90°', 'BOM 45°', '구간', '치수: 도면', 'ASME', '직접', '어림값', '차이 내용'].map(q).join(',')];
    fs.forEach(f => { const a = f.acc, b = a.bom || {}, e = b.elb || { m: {}, d: {} }, p = b.pipe || {}; L.push([f.name, a.ln, b.ok, b.diff, b.extra, p.ok, p.n, e.m[90], e.m[45], e.d[90], e.d[45], a.len.n, a.len.ocr, a.len.fit, a.len.user, a.len.est, (b.bad || []).join(' / ')].map(q).join(',')); });
    P.dlFile('정확도점검.csv', new Blob(['﻿' + L.join('\r\n')], { type: 'text/csv' }));
  }
  document.getElementById('isob').addEventListener('click', e => {
    const b = e.target.closest('[data-bt]'); if (!b) return;
    const [k, x, y] = b.dataset.bt.split(':');
    if (k === 'go') { const ids = [...document.querySelectorAll('.btck:checked')].map(c => c.value); if (ids.length) batchRun(ids); return; }
    if (k === 'stop' && B) { B.stop = true; b.textContent = '멈추는 중…'; return; }
    if (k === 'open') { if (B && B.run) return; bOpen(+x); return; }
    if (k === 'retry') { batchRetry(+x); return; }
    if (k === 'alldone') { const it = B && B.list[+x]; if (it) (it.flags || []).forEach(f => f.done = true); P.ov('여러 장 한 번에 3D로', bHtml(), true); return; }
    if (k === 'final') { bFinal(); return; }
    if (k === 'retryall') { batchRetry(null); return; }
    if (k === 'fix') { if (B && B.run) return; bOpen(+x, +y); return; }
    if (k === 'acc') { accReport(); return; }
    if (k === 'res') { bBack(); return; }
    if (k === 'csv') { accCsv(); return; }
    if (k === 'see' && B) { P.focus(P.getObjs().filter(o => B.list.some(it => o.src === 'iso:' + it.id)).map(o => o.id)); return; }
  });
  const bcss = document.createElement('style');
  bcss.textContent = `#wzhid{position:fixed;left:-30000px;top:0;width:1150px;pointer-events:none}
.bt{max-width:1150px;margin:0 auto}.bt-lead{color:#334155;line-height:1.55;margin:0 0 14px}
#iso .btt{width:100%;max-width:none;border-collapse:collapse;font-size:14px;background:#fff;border:1px solid #e2e8f0;border-radius:8px;overflow:hidden;margin-top:0;border-collapse:separate;border-spacing:0}#iso .btt th{border:0;background:#f8fafc;color:#475569;font-weight:600;text-align:left;padding:9px 10px;border-bottom:1px solid #e2e8f0;white-space:nowrap}#iso .btt td{padding:9px 10px;border:0;border-top:1px solid #f1f5f9;vertical-align:top}#iso .btt th.num,#iso .btt td.num{text-align:right;font-variant-numeric:tabular-nums;white-space:nowrap}#iso .btt td.nw{white-space:nowrap;text-align:right}#iso .btt tr.on td{background:#f0fdfa}
.bt-n{font-weight:600;color:#0f172a;word-break:break-all}.bt-err{color:#b91c1c;font-size:13px;margin-top:2px}#iso .btt .bad{color:#b91c1c}
#iso .bt-fx li{display:flex;gap:8px;align-items:baseline;flex-wrap:wrap}#iso .fkp{flex-basis:100%;display:flex;flex-direction:column;gap:6px;margin:6px 0 2px 22px}#iso .rv .fkp,#iso .fks .fkp{margin-left:0}#iso .fkr{display:flex;align-items:center;gap:6px;flex-wrap:wrap;font-size:13px}#iso .fkr b{min-width:52px;color:#0f172a}#iso .fkr button{padding:4px 10px;border:1px solid #cbd5e1;border-radius:6px;background:#fff;color:#334155;font-size:13px;cursor:pointer}#iso .fkr button:hover{border-color:#0f766e;color:#0f766e}#iso .fkr button.on{background:#0f766e;border-color:#0f766e;color:#fff}#iso .fkr .mut{font-size:12px}#iso .bma{display:inline-flex;flex-wrap:wrap;gap:4px 10px;align-items:center;margin-left:6px}#iso .bma .lnk{font-size:12.5px}#iso .fkb{padding:2px 9px;border:1px solid #0f766e;border-radius:6px;background:#f0fdfa;color:#0f766e;font-size:12px;cursor:pointer}#iso .fkb:hover{background:#ccfbf1}#iso .wzbm{margin:4px 0 10px;padding:9px 12px;border:1px solid #99f6e4;background:#f0fdfa;border-radius:6px;font-size:13px;color:#134e4a;line-height:1.6}#iso .wzbm .fkw{margin:6px 0 0}#iso .wzbm .ghost{padding:2px 9px;font-size:12px}#iso .wzbm p{margin:4px 0 0}#iso .wzbm p.bad{color:#b91c1c}#iso .wzelb{margin-top:8px;align-items:center}#iso .wzelb .mut{font-size:12.5px;margin-right:4px}#iso .wzelb button{font-size:13px}#iso .wzelb button.wzg{border-color:#0f766e;color:#0f766e;font-weight:600}#iso .fkw{display:flex;flex-wrap:wrap;align-items:center;gap:4px 10px;margin:-2px 0 4px 58px;font-size:12.5px}#iso .fkl{display:inline-flex;align-items:center;gap:4px}#iso .fkl .lnk{font-size:12.5px}#iso .fkr button.fkn,#iso .fkn{padding:2px 8px;border:1px dashed #b45309;border-radius:6px;background:#fffbeb;color:#92400e;font-size:12px;cursor:pointer}#iso .fkn:hover{background:#fef3c7}#iso .wzfkn{margin:4px 0 8px;padding:8px 10px;border-left:3px solid #b45309;background:#fffbeb;color:#78350f;font-size:13px;border-radius:4px}#iso .fks{border:1px solid #e2e8f0;border-radius:8px;padding:10px 12px;margin:10px 0;background:#fff}#iso .bt-fx li.dn .fw{text-decoration:line-through;color:#94a3b8}#iso .bt-fx .fk{display:inline-flex;gap:4px;align-items:center;font-size:12.5px;color:#475569;white-space:nowrap;cursor:pointer}#iso .bt-fx .lnk.ok{color:#15803d}#iso .bt-fa{margin:4px 0 2px 2px}#iso .bt-ok{color:#15803d;font-weight:600;margin:10px 0}#iso .bt-sum small{font-size:13px;color:#64748b;font-weight:500}#iso .vf{background:#fff;border:1px solid #e2e8f0;border-radius:8px;padding:12px 14px;margin:12px 0}#iso .vf-hd{display:flex;gap:10px;align-items:baseline;flex-wrap:wrap;margin-bottom:6px}#iso .vf-sc{font-size:22px;font-weight:700}#iso .vf-sc.ok{color:#15803d}#iso .vf-sc.mid{color:#b45309}#iso .vf-sc.low{color:#b91c1c}#iso .vf ul{margin:0;padding:0;list-style:none}#iso .vf li{padding:6px 0 6px 10px;border-top:1px solid #f1f5f9;font-size:14px;line-height:1.5;border-left:3px solid #cbd5e1;margin:2px 0}#iso .vf-bad{border-left-color:#dc2626!important}#iso .vf-left{border-left-color:#ea580c!important}#iso .vf-good{margin:4px 0;color:#15803d}#iso #vfcv{width:100%;border:1px solid #e2e8f0;border-radius:6px;margin-top:8px}#iso .rv{background:#fff;border:1px solid #e2e8f0;border-radius:8px;padding:12px 14px;margin:12px 0}.rv.ok{border-color:#bbf7d0;background:#f0fdf4;color:#166534}.rv-hd{display:flex;gap:8px;align-items:center;margin-bottom:6px}.rv-hd b{font-size:15px;margin-right:4px}.rv ul{margin:0;padding:0;list-style:none}.rv li{padding:6px 0 6px 10px;border-top:1px solid #f1f5f9;font-size:14px;line-height:1.5;border-left:3px solid #cbd5e1;margin:2px 0}.rv li.rv-err{border-left-color:#dc2626}.rv li.rv-warn{border-left-color:#d97706}.rv-c{display:inline-block;min-width:64px;font-size:12px;color:#64748b;margin-right:6px}.vf .lnk,.rv .lnk{background:none;border:0;padding:0;color:#0f766e;font-weight:600;text-decoration:underline;cursor:pointer;min-width:0}
#iso .bt-fl td{border-top:0!important;padding-top:0!important;background:#fffbeb}#iso .bt-fl ul{margin:0;padding:4px 0 8px 16px;font-size:13px;color:#78350f;line-height:1.7}#iso .bt-fl .lnk{background:none;border:0;padding:0;color:#0f766e;font-weight:600;text-decoration:underline;cursor:pointer;font-size:13px;min-width:0}
.bdg{display:inline-block;font-size:12px;padding:2px 8px;border-radius:999px;background:#f1f5f9;color:#475569;white-space:nowrap}.bdg.ok{background:#dcfce7;color:#166534}.bdg.warn{background:#fef3c7;color:#92400e}.bdg.bad{background:#fee2e2;color:#991b1b}.bdg.run{background:#ccfbf1;color:#115e59}
.bt-hd{display:flex;align-items:center;gap:12px;margin:0 0 12px}.bt-hd .wzbar{flex:1;height:8px;background:#e2e8f0;border-radius:4px;overflow:hidden}.bt-hd .wzbar i{display:block;height:100%;background:#0f766e;transition:width .4s}
.bt-sum{display:grid;grid-template-columns:repeat(auto-fit,minmax(140px,1fr));gap:10px;margin:0 0 14px}.bt-sum>div{background:#fff;border:1px solid #e2e8f0;border-radius:8px;padding:10px 12px}.bt-sum b{display:block;font-size:22px;color:#0f172a;font-variant-numeric:tabular-nums}.bt-sum span{font-size:12px;color:#64748b}.bt-sum .w b{color:#b45309}
.bt-ft{margin-top:14px;gap:8px}.bt button.ghost{background:#f8fafc;color:#334155}
@media(max-width:760px){#iso .btt th:nth-child(5),#iso .btt td:nth-child(5),#iso .btt th:nth-child(6),#iso .btt td:nth-child(6){display:none}}`;
  document.head.appendChild(bcss);

  window.P3DX = { compareFile, _wz: () => W, _B: () => B, _vf: w => verify(w), _wDone: () => { W.q = { ri: 0, si: 0, phase: 'done' }; W.fixAt = null; wRender(); }, _nodes: R => nodesOf(R), batchPick, accReport, wizard, convert, table, settings, manual, buildRoute, SYS, _aiRead: aiRead, _tiles: tiles };
})();
