# PLANT 3D 빌드: dev/app_core.html(원본) + 모듈(isovec/iso2d3d/isoocr.js) → index.html(설치형 앱) + 미리보기 한 파일
#   python3 dev/build.py                → index.html 갱신, dev/out/plant3d.html(미리보기) 생성
#   python3 dev/build.py 미리보기경로.html → 미리보기를 그 경로에 생성
# ※ index.html 을 직접 고치지 말 것 — 항상 dev/app_core.html 을 고치고 이 스크립트로 빌드
import os, re, sys
R = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))   # 저장소 루트
P = lambda *a: os.path.join(R, *a)
s = open(P('dev', 'app_core.html'), encoding='utf-8').read()
def r(s, a, b, c=1):
    assert s.count(a) == c, (a[:90], s.count(a)); return s.replace(a, b)
if 'P3D_LOCAL)L.Global' not in s:
    s = r(s, "if(!L.GlobalWorkerOptions.workerSrc){try{", "if(!L.GlobalWorkerOptions.workerSrc&&window.P3D_LOCAL)L.GlobalWorkerOptions.workerSrc='vendor/pdf.worker.min.js';if(!L.GlobalWorkerOptions.workerSrc){try{")
VER = re.search(r"P3D_VERSION = '([^']+)'", open(P('version.js')).read()).group(1)
CDN3 = '<script src="https://cdnjs.cloudflare.com/ajax/libs/three.js/r128/three.min.js"></script>'
CDNP = '<script src="https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.min.js"></script>'
mod = '\n'.join(open(P(f), encoding='utf-8').read() for f in ('isovec.js', 'iso2d3d.js', 'isoocr.js'))
idx = s.replace(CDN3, '<script src="version.js"></script>\n<script>window.P3D_LOCAL=1</script>\n<script src="vendor/three.min.js"></script>').replace(CDNP, '<script src="vendor/pdf.min.js"></script>')
head = '<link rel="manifest" href="manifest.webmanifest">\n<meta name="theme-color" content="#0f766e">\n<link rel="icon" type="image/png" href="icons/icon-192.png">\n<link rel="apple-touch-icon" href="icons/icon-192.png">\n<meta name="apple-mobile-web-app-capable" content="yes">\n'
idx = idx.replace('<head>', '<head>\n' + head, 1)
idx = r(idx, '</body>', '<script src="isovec.js"></script>\n<script src="iso2d3d.js"></script>\n<script src="isoocr.js"></script>\n<script src="pwa.js"></script>\n</body>')
open(P('index.html'), 'w', encoding='utf-8').write(idx)
pv = r(s, '</body>', "<script>\n" + mod.replace('</script>', '<\\/script>') + "\n</script>\n<script>window.P3D_VERSION='%s';document.getElementById('ver').textContent='v%s (미리보기)'</script>\n</body>" % (VER, VER))
out = sys.argv[1] if len(sys.argv) > 1 else P('dev', 'out', 'plant3d.html')
os.makedirs(os.path.dirname(out), exist_ok=True)
open(out, 'w', encoding='utf-8').write(pv)
print('built', VER, 'index', len(idx), 'preview', out, len(pv))
