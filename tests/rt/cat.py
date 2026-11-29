import json,sys,collections
rs=[json.loads(l) for l in open(sys.argv[1] if len(sys.argv)>1 else 'res.jsonl')]
lv=collections.defaultdict(lambda:[0,0]);cat=collections.Counter();ex=collections.defaultdict(list)
TY=['elbow','tee','valve','reducer','cap','flange','blind']
tot_items=0;ok_items=0
for r in rs:
  L=r['level'];lv[L][1]+=1
  if r.get('ok'):lv[L][0]+=1;
  if 'cnt' in r:
    for t in TY:
      a,b=r['cnt'][t];tot_items+=a;ok_items+=min(a,b)
  if r.get('ok'):continue
  if r.get('err'):cat['harness error']+=1;ex['harness error'].append(r['n']);continue
  fl=' '.join(f for it in r.get('items',[]) for f in it['flags'])
  ks=[]
  if r['pos']['recon']<r['pos']['orig']*0.6: ks.append('경로 끊김(대부분 못 읽음)')
  for t in TY:
    a,b=r['cnt'][t]
    if a!=b: ks.append(f'{t} 수 {"많음" if b>a else "부족"}')
  if r['pos']['matched']<r['pos']['orig'] and r['pos']['recon']>=r['pos']['orig']*0.6: ks.append('위치 어긋남')
  if not r.get('lenOk'): ks.append('배관 길이 다름')
  if '길이 치수를 못 읽음' in fl: ks.append('(치수 못 읽음)')
  if '되돌아감' in fl or '직각이 아님' in fl: ks.append('(경로 꼬임)')
  for k in ks: cat[k]+=1;ex[k].append(r['n'])
n=len(rs);ok=sum(1 for r in rs if r.get('ok'))
print(f'총 {n}건, 완전 일치 {ok}건 ({ok*100/n:.1f}%)  부품 단위 일치 {ok_items}/{tot_items} ({ok_items*100/max(1,tot_items):.1f}%)')
for k in sorted(lv): print(f' 난이도 {k}: {lv[k][0]}/{lv[k][1]}')
for k,v in cat.most_common(): print(f' {k}: {v}  예) {ex[k][:8]}')
