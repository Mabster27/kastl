import sys,os,json,shutil
from anki.collection import Collection, ImportAnkiPackageRequest, ImportAnkiPackageOptions
d,f=sys.argv[1:3]
shutil.rmtree(d+'/b',ignore_errors=True); os.makedirs(d+'/b'); c=Collection(d+'/b/b.anki2')
r=c.import_anki_package(ImportAnkiPackageRequest(package_path=f,options=ImportAnkiPackageOptions(with_scheduling=True,merge_notetypes=False)))
print('new',len(r.log.new),'found',r.log.found_notes,'conflicting',len(r.log.conflicting))
ref={x[0]:x for x in json.load(open(d+'/ref.json'))} if os.path.exists(d+'/ref.json') else {}
bad=0
for id,ty,q,due,ivl,reps,l,data,crt in c.db.execute('select id,type,queue,due,ivl,reps,lapses,data,(select crt from col) from cards'):
    a=ref.get(id)
    if not a: continue
    dd=lambda t,due,crt: due*86400+crt if t==2 else due
    j=lambda s: json.loads(s or '{}')
    same = a[1]==ty and a[2]==q and a[5]==reps and a[6]==l and (ty==0 or abs(dd(a[1],a[3],a[8])-dd(ty,due,crt))<7201) and (ty!=2 or a[4]==ivl) and abs(j(a[7]).get('s',0)-j(data).get('s',0))<.01
    if not same: bad+=1; print('ABWEICHUNG',a,(id,ty,q,due,ivl,reps,l,data,crt))
print('cards',c.card_count(),'vergleichbar',len(ref),'abweichend',bad,'revlog',c.db.scalar('select count() from revlog'),'medien',sorted(os.listdir(c.media.dir()))[:6])
print('decks',[x.name for x in c.decks.all_names_and_ids()]); print('typen', [x[0] for x in c.db.all('select distinct (select name from notetypes where id=mid) from notes')])
print(c.fix_integrity()); print('media check missing', list(c.media.check().missing))
for x in c.db.list('select id from cards')[:400]:
    o=c.get_card(x).render_output(); assert 'error' not in o.question_text.lower() or 'exc' in o.question_text, o.question_text
