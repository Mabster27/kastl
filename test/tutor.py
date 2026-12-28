import asyncio
exec(open('test/run.py').read().split('async def main')[0])
async def main():
    os.makedirs('/tmp/s',exist_ok=True)
    async with async_playwright() as pw:
        b=await pw.chromium.launch(); c,p=await ctx(b,viewport={'width':390,'height':844}); await c.grant_permissions(['clipboard-read','clipboard-write'])
        await c.route('https://claude.ai/**',lambda r:r.fulfill(body='claude'))
        await p.click('text=Beispielkarten'); await p.wait_for_timeout(300); await p.click('text=Alles lernen'); await p.click('text=Frag Claude'); await p.wait_for_timeout(200); await p.screenshot(path='/tmp/s/t1.png')
        await p.click('text=Eselsbrücke'); await p.wait_for_timeout(300); print(await p.evaluate('navigator.clipboard.readText()')); await p.click('text=Bild kopieren'); await p.wait_for_selector('text=Bild kopiert')
        x=await p.evaluate("async()=>{const i=await navigator.clipboard.read();const b=await i[0].getType('image/png');const r=new FileReader();return new Promise(ok=>{r.onload=()=>ok(r.result);r.readAsDataURL(b)})}"); open('/tmp/s/bild.png','wb').write(base64.b64decode(x.split(',')[1]))
        await p.click('dialog [aria-label="Schließen"]')
        for _ in range(30):
            if 'avaskulär' in await p.evaluate("document.querySelector('.face').shadowRoot.textContent"): break
            await p.click('.dock .big'); await p.click('.r4'); await p.wait_for_timeout(80)
        await p.click('.dock .big'); await p.click('text=Frag Claude'); await p.fill('#ask','Warum heilt Knorpel schlecht?')
        async with c.expect_page() as n: await p.click('text=Frage kopieren')
        print('geöffnet',(await n.value).url); await p.bring_to_front(); print(await p.evaluate('navigator.clipboard.readText()'))
        await p.fill('#reply','Langer Text.\n\n**Für die Karte:**\n**Knorpel** heilt schlecht, weil kein Blut hinkommt. <script>alert(1)</script>\n- wenig Zellen\n- keine Gefäße'); await p.wait_for_timeout(100); await p.screenshot(path='/tmp/s/t2.png',full_page=False)
        await p.click('text=In Karte übernehmen'); await p.wait_for_timeout(300); await p.screenshot(path='/tmp/s/t3.png')
        f="()=>K.store.all('notes').find(n=>n.fields[0].includes('avaskulär')).fields"; print(await p.evaluate(f)); await p.click('.toast button'); await p.wait_for_timeout(200); print(await p.evaluate(f))
        print('beide Richtungen', await p.evaluate("""async()=>{const nt=1700000000002,n={id:9e12,guid:'x',ntid:nt,fields:['A','B'],tags:''},d=K.store.all('decks')[0];await K.store.save({notes:[n],cards:K.anki.syncCards(n,d.id,[]).add});await K.tutor.addExtra(9e12,'Geheim');const m=K.store.get('notes',9e12),cs=K.store.all('cards').filter(c=>c.nid===9e12);return [m.fields,cs.length]}"""))
        await p.click('.study header .round >> nth=0'); await p.evaluate("async()=>{for(const c of K.store.all('cards'))if(c.nid!==9e12)await K.store.save({cards:[{...c,susp:1}]});await K.store.setPref('newPerDay',60)}")
        await p.click('text=Alles lernen'); await p.wait_for_timeout(200)
        t="()=>document.querySelector('.face').shadowRoot.querySelector('.card').textContent"
        for _ in range(2):
            q=await p.evaluate(t); await p.click('.dock .big'); await p.wait_for_timeout(100); print('Frage',repr(q),'Antwort',repr(await p.evaluate(t))); assert 'Geheim' not in q; await p.click('.r4'); await p.wait_for_timeout(150)
        await b.close()
asyncio.run(main())
