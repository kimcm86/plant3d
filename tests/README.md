# 시험 도구

모두 Playwright(Chromium)로 앱을 실제로 띄워서 확인합니다. 시험 도면(PDF)은 **저장소에 없습니다**(고객사 자료) — `t/` 폴더(저장소 루트, git 무시)에 넣어 두고 씁니다.

## 준비 — 서버 없이 (기본)
```bash
npm i playwright                                     # 처음 한 번 (Chromium 이 이미 있으면 생략)
export NODE_OPTIONS="--require $PWD/tests/noserver.js"  # 저장소 루트에서 한 번 — 이후 모든 시험이 서버 없이 돔
```
`tests/noserver.js` 가 브라우저의 `http://localhost:8766/` 요청을 직접 받아 저장소 파일을 그대로 돌려줍니다.
주소·파일이 서버와 똑같아 결과도 같습니다 (2026-11-30 확인: 실도면 4장 회귀 전 항목 동일, 왕복 1번 결과 동일).
유일한 차이: 오프라인 캐시(service worker)를 끔 — 시험마다 결과가 같도록. `t/...` 요청은 `T_DIR`(기본 `t/`)로 연결.
서버로 하고 싶으면 `NOSERVER=0` 을 붙이고 `python3 -m http.server 8766` (저장소 루트).

## 시험 도면 (`t/` 에 둘 것 — PLANT 3D 프로젝트 파일에 원본 보관)
| 이름 | 내용 |
|---|---|
| h1.pdf, h2.pdf | 실제 현장 ISO (h2: 가지 안 크기 변화·3/4"·1/2" 밸브 — 어려운 도면) |
| a1.pdf, a2.pdf | 실제 현장 ISO (스웨지 니플, 끝 블라인드) |
| y1.pdf | Y-X0911-T1 Drain Line 1/2장 (SEE DWG SHT 2/2, 밸브 면 치수 80) |

## 자주 쓰는 시험
| 명령 | 확인하는 것 |
|---|---|
| `FS=h1,h2,a1,y1 OUTF=out.json node tests/reg.js` | **실도면 회귀**: 경로·치수·BOM 대조 결과를 out.json 으로 — 고치기 전후 두 번 돌려 비교 |
| `F=t/y1.pdf node tests/st.js` | PDF 한 장의 선 분석(배관 수, 경로, 배관별 부품) |
| `F=t/y1.pdf X=168 Y=206 R=14 node tests/near.js` | 도면 한 지점 주변의 선분 목록 (pt 좌표) — 인식 오류 원인 찾기 |
| `FS=y1 node tests/fl_dbg.js` | 마법사 자동 답변 과정(단계·숫자·플래그) → dbg.json |
| `node tests/rl.js` | 앱이 다시 열 때 오류 없이 뜨는지 (시작 오류 방지) |
| `node tests/feat_test.js` | 주요 기능 전반 |
| `node tests/sup.js` / `spdrag.js` / `spref2.js` | 서포트 6종 모양·ISO 기호 / 끌어서 붙이기·받치는 쪽 / 기준점에서 mm |
| `node tests/rkln.js` | 손상 위험도 지도 라인 고르기 (서버 없이: `URL=file:///미리보기.html`) |
| `node tests/pinch.js` | 휴대폰 두 손가락 확대·옮기기 |
| `node tests/lenv.js` | ISO 길이 구별(짧은 구간이 긴 구간처럼 보이지 않는지) 그림 |
| `node tests/teesyn.js`, `node tests/ato.js` | 합성 도면: 티 vs 보조선 / 끝 플랜지 너머 라벨 선 |
| `node tests/psi_e2e.js` | PSI 응력 해석 연결 (Python 3.11 + PSI 가상환경 필요: numpy 1.23.5, scipy 1.9.3, pint 0.18) |

## 3D → ISO → 3D 왕복 시험 (`tests/rt/`)
무작위 배관 모델(난이도 1~4)을 만들어 ISO PDF로 뽑고 다시 3D로 읽어 원본과 비교합니다.
```bash
cd tests/rt
N0=1 N1=5 node rt.js        # 5건 이내 (평소 규칙). 더 많이는 사용자가 요청할 때만
python3 cat.py              # 실패 분류 · 난이도별 통과율
python3 an.py 12,28         # 특정 번호 자세히 (원본/복원 부품 위치, 배관 길이, 플래그)
```
치수 읽기 강건성: `TXF=h` (치수 숫자를 모두 가로로) · `TXF=r15` (도면 통째로 돌림) — rt.js 옵션. 선 글자(획) 도면 회전 시험은 `/home/claude/work/rot.js` 방식(F=도면 TH=각도들).
서포트 왕복: `SUP=1 NS=4,5,6 node rt.js` — 직관에 서포트(슈·가이드·U볼트·T포스트·행거·앵커·더미)를 달아 ISO로 뽑고 다시 읽어 종류·개수 비교 (`SUP[원본,복원]`).
최근 기록: v1.26.2 1~200번 — 완전 일치 171/200 (난이도 1: 40/40, 2: 40/40, 3: 57/60, 4: 34/60). 번호만 골라 돌리기: `NS=64,68 node rt.js`
기준 기록: v1.22.0 300건 — 완전 일치 81.3%, 부품 단위 97.5% (난이도 1: 59/60, 2: 57/60, 3: 79/90, 4: 49/90).
