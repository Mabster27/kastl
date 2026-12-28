import asyncio,json,sys,os,subprocess,threading,http.server,functools,hashlib,base64
from playwright.async_api import async_playwright
D='/tmp/t'
subprocess.run('rm -rf /tmp/t && cp -r docs /tmp/t && node_modules/.bin/esbuild test/entry.js --bundle --format=iife --outfile=/tmp/t/app.js --external:node:fs --external:node:crypto --external:fs --external:path --external:crypto --define:process.versions.node=undefined --log-level=error',shell=True,check=True)
open(D+'/config.js','w').write("window.KASTL_CONFIG={dropboxAppKey:'dbx',onedriveClientId:'od'}")
class H(http.server.SimpleHTTPRequestHandler):
    def log_message(*a): pass
threading.Thread(target=http.server.ThreadingHTTPServer(('127.0.0.1',8123),functools.partial(H,directory=D)).serve_forever,daemon=True).start()
U='http://localhost:8123/'
class Cloud:
    def __init__(s): s.f={}; s.n=0; s.log=[]; s.expired=False
    def put(s,p,b): s.n+=1; s.f[p]=(f'r{s.n}',b); return f'r{s.n}'
C={'access-control-allow-origin':'*','access-control-expose-headers':'dropbox-api-result','access-control-allow-headers':'*, authorization, content-type, dropbox-api-arg, if-match','access-control-allow-methods':'*'}
def handler(cl,name):
    async def h(route):
        r=route.request; u=r.url; J=lambda o,st=200: route.fulfill(status=st,headers=C,content_type='application/json',body=json.dumps(o))
        if r.method=='OPTIONS': return await route.fulfill(status=204,headers=C)
        cl.log.append(r.method+' '+u.split('?')[0])
        if 'authorize' in u:
            from urllib.parse import urlparse,parse_qs
            q=parse_qs(urlparse(u).query); cl.chal=q['code_challenge'][0]; cl.scope=q.get('scope')
            return await route.fulfill(status=302,headers={'location':q['redirect_uri'][0]+'?code=abc&state='+q['state'][0]})
        if u.endswith('/token'):
            from urllib.parse import parse_qs
            q=parse_qs(r.post_data)
            if 'code_verifier' in q:
                v=base64.urlsafe_b64encode(hashlib.sha256(q['code_verifier'][0].encode()).digest()).decode().rstrip('='); assert v==cl.chal,'PKCE'
            elif cl.expired: return await J({'error':'invalid_grant'},400)
            return await J({'access_token':'T','refresh_token':'R','expires_in':3600})
        assert r.headers.get('authorization')=='Bearer T' or 'dl.example' in u
        b=r.post_data_buffer
        if name=='dropbox':
            if u.endswith('get_metadata'):
                p=json.loads(b)['path'][1:]; return await (J({'rev':cl.f[p][0]}) if p in cl.f else J({'error_summary':'path/not_found'},409))
            if u.endswith('list_folder'):
                p=json.loads(b)['path'][1:]+'/'; return await J({'entries':[{'name':k[len(p):]} for k in cl.f if k.startswith(p)],'has_more':False})
            a=json.loads(r.headers['dropbox-api-arg']); p=a['path'][1:]
            if u.endswith('download'):
                if p not in cl.f: return await J({},409)
                return await route.fulfill(status=200,headers={**C,'dropbox-api-result':json.dumps({'rev':cl.f[p][0]})},body=cl.f[p][1])
            m=a['mode']
            if (m=='add' and p in cl.f) or (isinstance(m,dict) and cl.f[p][0]!=m['update']): return await J({'error_summary':'path/conflict/file'},409)
            return await J({'rev':cl.put(p,b)})
        if 'dl.example' in u: return await route.fulfill(status=200,headers=C,body=cl.f[u.split('dl.example/')[1]][1])
        p=u.split('approot:/')[1]
        if ':/children' in p:
            p=p.split(':/children')[0]+'/'; k=[x[len(p):] for x in cl.f if x.startswith(p)]
            return await (J({'value':[{'name':x} for x in k]}) if k else J({},404))
        if r.method=='PUT':
            p=p.split(':/content')[0]; m=r.headers.get('if-match')
            if m and cl.f[p][0]!=m: return await J({},412)
            return await J({'eTag':cl.put(p,b)},201)
        return await (J({'eTag':cl.f[p][0],'@microsoft.graph.downloadUrl':'https://dl.example/'+p}) if p in cl.f else J({},404))
    return h
async def ctx(b,cl=None,name='dropbox',**k):
    c=await b.new_context(service_workers='block' if cl else 'allow',locale='de-AT',**k); p=await c.new_page()
    p.on('pageerror',lambda e:print('PAGEERROR',e)); p.on('console',lambda m:m.type=='error' and print('CONSOLE',m.text[:300]))
    if cl:
        import re; await c.route(re.compile(r'https://.*(dropbox|microsoft|dl\.example).*'),handler(cl,name))
    await p.goto(U); await p.wait_for_selector('.home'); return c,p
IMP='''async u=>{const r=await fetch(u);const p=await K.anki.readPackage(new Uint8Array(await r.arrayBuffer()));return K.anki.importPackage(p)}'''
async def main():
    os.system('cp /tmp/fx/*pkg /tmp/t/')
    async with async_playwright() as pw:
        b=await pw.chromium.launch()
        for f in ['neu.apkg','alt.apkg','alles.colpkg']:
            c,p=await ctx(b); print('IMPORT',f,await p.evaluate(IMP,f))
            print(' nochmal',await p.evaluate(IMP,f))
            x=await p.evaluate('''async()=>{const {store,html}=K;const cs=store.all('cards');const last=cs.slice(-4);
              const u=await K.anki.exportPackage(); let s='';for(let i=0;i<u.length;i+=8000)s+=String.fromCharCode(...u.subarray(i,i+8000));
              return {q:last.map(c=>[html(c,false).slice(0,140),html(c,true).slice(0,140)]),media:store.all('media'),decks:store.all('decks').map(d=>d.name),b:btoa(s)}}''')
            open('/tmp/fx/back_'+f+'.apkg','wb').write(base64.b64decode(x.pop('b')))
            if f=='neu.apkg': print(json.dumps(x,ensure_ascii=False,indent=1))
            await c.close()
            print(subprocess.run(['python3','test/back.py','/tmp/fx','/tmp/fx/back_'+f+'.apkg'],capture_output=True,text=True))if 0 else os.system(f'python3 test/back.py /tmp/fx "/tmp/fx/back_{f}.apkg"')
        # Synchronisation
        for name,label in [('dropbox','Dropbox'),('onedrive','OneDrive')]:
            cl=Cloud(); c1,a=await ctx(b,cl,name); c2,z=await ctx(b,cl,name)
            await a.evaluate(IMP,'neu.apkg'); await a.evaluate("K.store.setPref('newPerDay',60)")
            for p in (a,z):
                await p.click('nav >> text=Einstellungen'); await p.click(f'text=Mit {label} verbinden'); await p.wait_for_selector('.sync.ok',timeout=15000)
            n='''()=>({c:K.store.all('cards').length,r:K.store.all('reviews').length,d:K.store.all('decks').map(d=>d.name).sort()})'''
            print(name,'A',await a.evaluate(n),'B',await z.evaluate(n),'blobs',await z.evaluate('async()=>(await K.store.blobs.keys()).size'),'scope',cl.scope)
            # beide ändern offline Verschiedenes, dann Abgleich gleichzeitig
            ed='''async([i,r])=>{const c=K.sched.queue(null).fresh[i];const o=K.sched.preview(c);await K.sched.answer(c,o[r-1],r,1000);return c.id}'''
            await a.evaluate(ed,[0,3]); await a.evaluate(ed,[1,4]); await z.evaluate(ed,[5,3])
            await z.evaluate('''async()=>{const n=K.store.all('notes')[3];await K.store.save({notes:[{...n,fields:['geändert auf B',n.fields[1]]}]});const c=K.store.all('cards')[20];await K.store.remove({cards:[c.id]})}''')
            await asyncio.gather(a.evaluate('K.sync.sync()'),z.evaluate('K.sync.sync()'))
            for _ in range(2):
                await a.evaluate('K.sync.sync()'); await z.evaluate('K.sync.sync()')
            dump='''()=>JSON.stringify(K.store.TABLES.map(t=>[...K.store.S[t].values()].sort((x,y)=>x.id>y.id?1:-1)))'''
            da,dz=await a.evaluate(dump),await z.evaluate(dump); print(' gleich:',da==dz,await a.evaluate(n),await a.evaluate("()=>K.store.all('notes').filter(n=>n.fields[0]=='geändert auf B').length"),await a.evaluate('K.sync.status'))
            k=cl.n; L=len(cl.log); await a.evaluate('K.sync.sync()'); await z.evaluate('K.sync.sync()'); print(' Ruhe: Uploads',cl.n-k,'Aufrufe',cl.log[L:])
            cl.expired=True; await a.evaluate("async()=>{const c=await K.store.kv.get('cloud');await K.store.kv.set('cloud',{...c,until:0})}"); await a.evaluate('K.sync.sync()'); print(' abgelaufen:',await a.evaluate('K.sync.status.state'))
            await c1.close(); await c2.close()
        # Lernlogik
        c,p=await ctx(b); await p.evaluate(IMP,'neu.apkg')
        print(await p.evaluate('''async()=>{const s=K.sched,o=[];const c=K.store.all('cards').find(c=>c.state===2&&c.ivl>=3)||K.store.all('cards').find(c=>c.state===2);
          o.push(c.s, s.preview(c).map(x=>[x.state,Math.round(x.wait/864e5*100)/100]));const f=K.store.all('cards').find(c=>c.state===0&&!c.susp);o.push(s.preview(f).map(x=>[x.state,x.wait/6e4]));
          const before=JSON.stringify({...f,mod:0}),a=await s.answer(f,s.preview(f)[2],3,500);const t1=s.today().done;await a.undo();o.push(JSON.stringify({...K.store.get('cards',f.id),mod:0})===before,t1-s.today().done);
          o.push(K.parseList('Tibia; Schienbein\\n- Fibula – Wadenbein\\nx\\ty z\\nkaputt'));return o}'''))
        await b.close()
asyncio.run(main())
