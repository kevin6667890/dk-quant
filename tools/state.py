import json,urllib.request as u
d=json.load(u.urlopen('https://52-196-236-117.sslip.io/status',timeout=10));a=d['arb']
print('v',d['version'],'all MB',a.get('allMB'),'arb MB',a.get('mb'),'cpu',a.get('cpu'),'late',a.get('late'),'asked',a.get('asked'),'weight',a.get('weight'),'min',a['minutes'],'starts',a['starts'],'sig',a.get('signals'),a.get('missed'),a.get('single'),'coins',a.get('coins'),'watch',len(a.get('watch',[])))
print({k:(v['quote'],v['books'],v['live'],v['lag'],v['bad']) for k,v in a['venues'].items()})
print('rules',a['rules']);print('pos',a['pos']);print('faults',a['faults']);print('page',d['flow']['BTCUSDT']['lagMs'],d['flow']['BTCUSDT']['up'],'home',d['home']['lagP50'])
