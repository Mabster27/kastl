import os,shutil,sys,time,zlib,struct
from anki.collection import Collection, ExportAnkiPackageOptions, DeckIdLimit
from anki import import_export_pb2
d=sys.argv[1]; shutil.rmtree(d,ignore_errors=True); os.makedirs(d)
c=Collection(d+'/a.anki2')
c.set_config('fsrs',True)
def png(w,h):
    raw=b''.join(b'\0'+b'\xdd\xcc\xee'*w for _ in range(h))
    ch=lambda t,b: struct.pack('>I',len(b))+t+b+struct.pack('>I',zlib.crc32(t+b))
    return b'\x89PNG\r\n\x1a\n'+ch(b'IHDR',struct.pack('>IIBBBBB',w,h,8,2,0,0,0))+ch(b'IDAT',zlib.compress(raw))+ch(b'IEND',b'')
open(d+'/bö ld.png','wb').write(png(400,300)); m=c.media.add_file(d+'/bö ld.png')
did=c.decks.id('BME::Anatomie'); did2=c.decks.id('BME::Werkstoffe')
B=c.models.by_name('Basic'); CL=c.models.by_name('Cloze'); IO=c.models.by_name('Image Occlusion')
if not IO: c.add_image_occlusion_notetype(); IO=c.models.by_name('Image Occlusion')
def add(t,f,dk,tags=''):
    n=c.new_note(t)
    for i,x in enumerate(f): n.fields[i]=x
    n.tags=tags.split(); c.add_note(n,dk); return n
for i in range(30): add(B,[f'Frage {i} <img src="{m}">' if i==0 else f'Frage {i}',f'Antwort {i} &amp; mehr'],did,'knochen bein')
add(CL,['Die {{c1::Tibia::Knochen}} liegt neben der {{c2::Fibula}} {{c1::innen}}','Extra'],did2)
add(IO,['{{c1::image-occlusion:rect:left=.1:top=.1:width=.2:height=.2:oi=1}}<br>{{c2::image-occlusion:ellipse:left=.5:top=.5:rx=.1:ry=.1:oi=1}}',f'<img src="{m}">','Kopf','Hinten',''],did2)
# echtes Lernen simulieren
from anki.scheduler.v3 import CardAnswer
c.decks.select(c.decks.id('BME'))
k=0
while k<25:
    card=c.sched.getCard()
    if not card: break
    card.start_timer(); c.sched.answerCard(card,[4,4,3,1,2][k%5]); k+=1
# einige Karten älter machen
ids=c.db.list('select id from cards where type=2')
for i,x in enumerate(ids[:6]): c.sched.set_due_date([x],str(i*3)+('!' if i%2 else ''))
c.sched.suspend_cards([c.db.list('select id from cards where type=0')[0]])
opt=lambda legacy: ExportAnkiPackageOptions(with_scheduling=True,with_deck_configs=True,with_media=True,legacy=legacy)
lim=DeckIdLimit(c.decks.id('BME'))
c.export_anki_package(out_path=d+'/neu.apkg',options=opt(False),limit=lim)
c.export_anki_package(out_path=d+'/alt.apkg',options=opt(True),limit=lim)
import json
json.dump([list(r) for r in c.db.execute('select id,type,queue,due,ivl,reps,lapses,data,(select crt from col) from cards order by id')],open(d+'/ref.json','w'))
json.dump(c.db.scalar('select count() from revlog'),open(d+'/rev.json','w'))
print('cards',c.card_count(),'types',c.db.all('select type,queue,count() from cards group by 1,2'))
c.export_collection_package(d+'/alles.colpkg',True,False)
