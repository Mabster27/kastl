import asyncio,re,sys,time
src=open('test/run.py').read().split('async def main')[0]; exec(src)
async def main():
    os.system('cp /tmp/fx/*pkg /tmp/t/; mkdir -p /tmp/s; rm -f /tmp/s/*')
    async with async_playwright() as pw:
        b=await pw.chromium.launch(); S=lambda p,n:p.screenshot(path=f'/tmp/s/{n}.png')
        c,p=await ctx(b,viewport={'width':390,'height':844},device_scale_factor=1,has_touch=True,is_mobile=True)
        await S(p,'1leer'); await p.click('text=Beispielkarten'); await p.wait_for_selector('.plate strong:has-text("Karten für")')
        await p.evaluate(IMP,'neu.apkg'); await p.evaluate("async()=>{for(const [n,k] of [['Englisch Vokabeln',9],['Regelungstechnik',4]]){const d=await K.store.ensureDeck(n);const notes=[...Array(k)].map((_,i)=>({id:Date.now()+i+k*1000,guid:n+i,ntid:1700000000001,fields:['f'+i,'b'+i],tags:''}));await K.store.save({notes,cards:notes.flatMap(x=>K.anki.syncCards(x,d.id,[]).add)})}await K.store.setPref('newPerDay',60)}")
        await p.click('.kidsbtn'); await p.wait_for_timeout(300); await S(p,'2home')
        await p.click('.tab:has-text("Beispiel")'); await p.wait_for_timeout(300); await S(p,'3frage'); await p.click('.paper'); await p.wait_for_timeout(200); await S(p,'4antwort')
        await p.click('.r3'); await p.wait_for_timeout(80)
        for _ in range(40):
            if not await p.query_selector('.dock .big'): break
            await p.click('.dock .big'); await p.click('.r4'); await p.wait_for_timeout(60)
        await p.wait_for_timeout(200); await S(p,'5fertig'); print('undo', await p.evaluate('K.sched.today()')); await p.click('[aria-label="Rückgängig"]'); await p.wait_for_timeout(150); print(await p.evaluate('K.sched.today()'))
        await p.click('[aria-label="Lernen beenden"]')
        await p.click('nav >> text=Neue Karte'); await S(p,'6neu')
        await p.click('nav >> text=Einstellungen'); await p.wait_for_timeout(100); await S(p,'7einst'); 
        print('Breite', await p.evaluate('document.documentElement.scrollWidth')); await c.close()
        # Desktop
        c,p=await ctx(b,viewport={'width':1200,'height':800},color_scheme='dark'); await p.click('text=Beispielkarten'); await p.wait_for_timeout(200); await p.evaluate(IMP,'neu.apkg'); await p.wait_for_timeout(200); await S(p,'8dunkel')
        await p.click('nav >> text=Neue Karte'); A=p.locator('.area')
        await A.nth(0).click(); await p.keyboard.type('Was ist ein '); await p.keyboard.press('Control+b'); await p.keyboard.type('Stent'); await A.nth(1).click(); await p.keyboard.type('Gefäßstütze <b>x</b>'); await p.click('text=Auch umgekehrt'); await p.keyboard.press('Control+Enter'); 
        await p.locator('.area').nth(1).click(); await p.keyboard.press('Control+Enter'); await p.wait_for_timeout(200)
        print(await p.evaluate("K.store.all('notes').slice(-1)[0]"), await p.evaluate("K.store.all('cards').length"))
        await p.click('text=Bild abdecken'); 
        async with p.expect_file_chooser() as fc: await p.click('.drop')
        await (await fc.value).set_files('/tmp/t/icon-512.png'); await p.wait_for_selector('.layer'); await p.wait_for_timeout(300)
        bx=await p.locator('.layer').bounding_box(); print(bx)
        for (x,y,X,Y) in [(.1,.1,.4,.3),(.5,.5,.8,.7)]:
            await p.mouse.move(bx['x']+x*bx['width'],bx['y']+y*bx['height']); await p.mouse.down(); await p.mouse.move(bx['x']+X*bx['width'],bx['y']+Y*bx['height'],steps=4); await p.mouse.up()
        await S(p,'9occ'); await p.click('text=2 Karten speichern'); await p.wait_for_timeout(300); print(await p.evaluate("K.store.all('notes').slice(-1)[0].fields"), await p.evaluate("K.store.all('cards').length"))
        await p.click('nav button:nth-child(3)'); await p.wait_for_timeout(200); await S(p,'10liste'); await p.click('.cardrow .hit >> nth=0'); await p.wait_for_timeout(400); await S(p,'11edit')
        await p.keyboard.press('Escape'); await p.wait_for_timeout(100)
        await p.click('nav >> text=Lernen'); await p.wait_for_timeout(200)
        async with p.expect_download() as d:
            await p.click('nav >> text=Einstellungen'); await p.click('text=Alles exportieren')
        await (await d.value).save_as('/tmp/fx/kastl.apkg')
        # offline
        await p.wait_for_timeout(800); await c.set_offline(True); await p.reload(); await p.wait_for_selector('.kasten'); print('offline ok', await p.evaluate("K.store.all('cards').length"))
        await p.click('text=Alles lernen'); await p.wait_for_timeout(200); await p.keyboard.press('Space'); await p.keyboard.press('3'); await p.wait_for_timeout(200); print(await p.evaluate('K.sched.today()')); await c.close()
        c,p=await ctx(b,viewport={'width':820,'height':1180}); await p.click('text=Beispielkarten'); await p.wait_for_timeout(300); await p.click('text=Alles lernen'); await p.wait_for_timeout(300); await S(p,'12ipad')
        print('gross',await p.evaluate('''async()=>{const d=await K.store.ensureDeck('Gross::A');const N=20000,t0=performance.now(),notes=[],cards=[],reviews=[];for(let i=0;i<N;i++){notes.push({id:5e12+i,guid:'g'+i,ntid:1700000000001,fields:['Frage Nummer '+i,'Antwort '+i],tags:''});cards.push({id:5e12+i,nid:5e12+i,did:d.id,ord:0,state:i%2?2:0,due:Date.now()+(i%300-20)*864e5,pos:i,s:9,d:5,ivl:9,reps:2,lapses:0,step:0,last:Date.now()-9e8,susp:0});for(let k=0;k<4;k++)reviews.push({id:1e12+i*10+k,cid:5e12+i,r:3,state:2,ivl:864e5,last:1,t:900})}
          await K.store.save({notes,cards,reviews});const t1=performance.now();K.sched.queue(null);K.sched.counts();const t2=performance.now();const S=K.store.S,j=JSON.parse(JSON.stringify(Object.fromEntries(K.store.TABLES.map(t=>[t,[...S[t].values()]]))));const t3=performance.now();K.sync.compare(S,j);return {speichern:t1-t0|0,queue:t2-t1|0,json:t3-t2|0,vergleich:performance.now()-t3|0}}'''))
        t=time.time(); await p.reload(); await p.wait_for_selector('.kasten'); print('Start mit 20.000 Karten',round(time.time()-t,2)); await c.close()
        await b.close()
asyncio.run(main())
os.system('cd /tmp/s && python3 -c "import PIL" && montage 1leer.png 2home.png 4antwort.png 5fertig.png 7einst.png -tile 3x2 -geometry 390x844+8+8 m.png; montage 8dunkel.png 12ipad.png -tile 2x2 -geometry 900x600+8+8 d.png')
os.system('mkdir -p /tmp/fz; python3 test/back.py /tmp/fz /tmp/fx/kastl.apkg')
