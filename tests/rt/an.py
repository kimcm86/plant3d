import json,sys
ns=[int(x) for x in sys.argv[1].split(',')]
for l in open(sys.argv[2] if len(sys.argv)>2 else 'res.jsonl'):
  r=json.loads(l)
  if r['n'] in ns:
    print('=== ',r['n'],r.get('err',''),r.get('len'),r.get('pos'));print(' A',r.get('A'));print(' B',r.get('B'));print(' LA',r.get('LA'),'LB',r.get('LB'));print(' F',[f for it in r.get('items',[]) for f in it['flags']]);print(' R',json.dumps(r.get('R',{}).get('runs')))
