from pathlib import Path
import tomllib, os, subprocess, time
from playwright.sync_api import sync_playwright, expect
root=Path(__file__).resolve().parents[1]
cfg=tomllib.loads((root/'netlify.toml').read_text())
assert cfg['build']==dict(publish='public',functions='panel-functions',command='node mobile-entry.mjs')
subprocess.run(['node','mobile-entry.mjs'],cwd=root,check=True)
errors=[]
posts=[]
queue=[]
def mock(route):
    req=route.request
    url=req.url
    assert url.startswith('https://ritmo.invalid/')
    path=url.split('/',3)[3]
    if path=='.netlify/functions/ritmo-api':
        if req.method=='POST':
            if req.post_data_json['action']=='pair-status':
                if posts[-1]['action']=='restore':
                    return route.fulfill(json={'pairing':dict(status='restored',at=int(time.time()*1000))})
                return route.fulfill(json={'pairing':dict(status='scan',at=int(time.time()*1000),expiresAt=int(time.time()*1000)+25000,image='data:image/gif;base64,R0lGODlhAQABAAD/ACwAAAAAAQABAAACADs=')})
            if req.post_data_json['action']=='directory':
                return route.fulfill(json={'names':['Gruppo prova']})
            if req.post_data_json['action']=='add' and req.headers.get('x-ritmo-view')=='app':
                assert len(req.headers['x-ritmo-add'])==32
                if req.post_data_json['text']=='Rifiutato':
                    return route.fulfill(status=400,json={'error':'campi'})
                posts.append(req.post_data_json)
                return route.fulfill(json={'ok':True,'alarmOk':False})
            if req.post_data_json['action']=='catalog':
                return route.fulfill(json={'catalog':[dict(name='Demo',count=2,revision='a'*64)]})
            posts.append(req.post_data_json)
            if req.post_data_json['action']=='add':
                if req.post_data_json['text']=='Risposta persa':
                    return route.fulfill(status=503,json={})
                return route.fulfill(json={'ok':True,'alarmOk':True})
        route.fulfill(json=dict(settingsVersion='active',settings=dict(paused=True,dryRun=True),rows=queue,lists=['Demo'],economy={'stop':not posts,'reason':'WHATSAPP_SCOLLEGATO','failures':3} if not posts else {}))
    elif path.startswith('app/') and '..' not in path:
        route.fulfill(path=root/'public'/('app/index.html' if path=='app/' else path),headers=cfg['headers'][0]['values'])
    elif path in ('','ritmo.css','ritmo.js'):
        route.fulfill(path=root/'public'/(path or 'index.html'),headers=cfg['headers'][0]['values'])
    else: route.abort()
def check_warning(page):
    # Measure painted text as well as button boxes. Flex items can shrink
    # while their labels still bleed into the padding or adjacent text.
    page.evaluate("document.fonts.ready")
    warning=page.locator('#warning')
    expect(warning).to_be_visible()
    original=page.locator('#warningText').inner_text()
    assert 'Gli invii sono in pausa' in original
    for width in (320,360,375,390,520,768,1024):
        page.set_viewport_size(dict(width=width,height=800))
        for size,message in [(None,original.split(' Simulazione')[0]),(None,original),(26,original+' '+('X'*80))]:
            result=warning.evaluate("""(box,[size,message])=>{
                const text=box.querySelector('#warningText'), button=box.querySelector('#retry');
                text.textContent=message;
                box.style.fontSize=size?size+'px':'';
                const outer=box.getBoundingClientRect(), css=getComputedStyle(box);
                const range=document.createRange();
                range.selectNodeContents(button);
                const label=range.getBoundingClientRect(), action=button.getBoundingClientRect();
                const body=text.getBoundingClientRect();
                return {right:outer.right-Math.max(label.right,action.right,body.right),
                    left:Math.min(label.left,action.left,body.left)-outer.left,
                    padding:parseFloat(css.paddingRight),
                    gap:Math.max(action.left-body.right,action.top-body.bottom),
                    fit:[text,button,box].every(el=>el.scrollWidth<=el.clientWidth+1)
                        && label.left>=action.left-1 && label.right<=action.right+1};
            }""",[size,message])
            assert result['fit'] and min(result['left'],result['right'])>=result['padding']>=10 and result['gap']>=6, (width,size,result)
    warning.evaluate("""(box,value)=>{box.style.fontSize='';box.querySelector('#warningText').textContent=value}""",original)
    page.set_viewport_size(dict(width=375,height=800))

with sync_playwright() as pw:
    browser=pw.chromium.launch(executable_path=os.getenv('CHROMIUM_PATH'))
    p=browser.new_page()
    p.set_default_timeout(2500)
    p.route('**/*',mock)
    p.on('pageerror',lambda e: errors.append(str(e)))
    p.goto('https://ritmo.invalid/')
    p.wait_for_selector('#restart-auto',state='visible')
    p.on('dialog',lambda dialog:dialog.accept())
    p.click('#restart-auto')
    p.wait_for_selector('#restart-auto',state='hidden')
    # The configured watchdog can still run when Apps Script is missing.
    assert not p.evaluate("lateClock({settings:{},clock:{at:Date.now()-1200000},alarm:{configured:false,safetyMinutes:30}})")
    assert p.evaluate("lateClock({settings:{},clock:{at:Date.now()-1200000},alarm:{configured:false,safetyMinutes:1}})")
    assert posts[0]['action']=='reset-auto'
    p.get_by_role('button',name='Importa lista',exact=True).click()
    p.get_by_role('button',name='Elimina lista salvata',exact=True).click()
    p.wait_for_selector('dialog[open]',state='hidden')
    assert posts[-1]==dict(action='delete-list',name='Demo',revision='a'*64)
    queue.append(['04/01/2027 10:00','Mario','Prima in coda','DA INVIARE'])
    queue.extend([['03/01/2027 11:10','Ada','Storico','INVIATO'] for _ in range(41)])
    p.click('#refresh')
    expect(p.locator('#rows tr')).to_have_count(40)
    expect(p.locator('#rows tr').first).to_contain_text('Prima in coda')
    p.get_by_role('button',name='Successivi',exact=True).click()
    expect(p.locator('#rows tr')).to_have_count(2)
    p.get_by_role('button',name='Precedenti',exact=True).click()
    queue.clear()
    p.click('#refresh')
    expect(p.locator('#rows tr')).to_have_count(0)
    for poll in [True,False]:
        p.click('#compose')
        p.select_option('#composer select','Demo')
        if poll:
            p.check('#poll-mode')
            assert p.locator('#text').evaluate('(el)=>el.maxLength')==255
            p.fill('#text','Confermi?')
            p.fill('#poll-option-1','Si')
            p.fill('#poll-option-2','No')
        else:
            p.set_input_files('input[type=file]',dict(name='demo.pdf',mimeType='application/pdf',buffer=b'%PDF-test'))
        p.click('#save')
        p.wait_for_selector('#composer',state='hidden')
        assert posts[-1]['settingsVersion']=='active'
    assert posts[-1]['simulation'] and posts[-1]['list']=='Demo'
    assert posts[-2]['poll']['values']==['Si','No'] and posts[-1]['attachment']['name']=='demo.pdf'
    p.click('#compose')
    p.fill('#recipient','Demo')
    p.fill('#text','Esistente')
    queue.append([p.input_value('#date').replace('T',' '),'Demo','Esistente','','','known'])
    p.click('#save')
    expect(p.locator('#compose-mode')).to_contain_text('già presente')
    assert sum(cmd['action']=='add' for cmd in posts)==2
    queue.clear()
    p.fill('#text','Risposta persa')
    p.click('#save')
    expect(p.locator('#compose-mode')).to_contain_text('non confermato')
    assert p.evaluate("sessionStorage.getItem('ritmo-pending-add')")==posts[-1]['requestId']
    p.fill('#text','Modificato')
    p.evaluate("window.originalConfirm=window.confirm;window.confirm=()=>false")
    p.click('#save')
    expect(p.locator('#save')).to_be_enabled()
    assert sum(cmd['action']=='add' for cmd in posts)==3
    p.evaluate("window.confirm=window.originalConfirm")
    p.evaluate("document.getElementById('composer').close()")
    p.click('#restore')
    expect(p.locator('#pairing-status')).to_contain_text('Richiesta')
    assert posts[-1]['action']=='restore' and not errors,errors
    expect(p.locator('#pairing-status')).to_contain_text('Ultima verifica riuscita',timeout=6500)
    p.click('#pair')
    p.wait_for_selector('#qr:visible',timeout=6500)
    assert posts[-1]['action']=='pair'
    assert 'Scansiona' in p.inner_text('#pairing-status')
    p.set_viewport_size(dict(width=375,height=800))
    p.goto('https://ritmo.invalid/app/')
    p.wait_for_selector('#schedule:enabled')
    assert not p.locator('.metrics').count()
    assert p.evaluate('document.documentElement.scrollWidth <= innerWidth')
    p.click('#options')
    expect(p.locator('#settings a[href="/"]')).to_have_text('Pannello di controllo')
    p.click('#settings [data-close]')
    p.click('#toggle')
    p.wait_for_selector('text=Gruppo prova')
    assert not p.locator('#contact-1').count()
    p.click('#list-0')
    p.fill('#message','Rifiutato')
    p.click('#schedule')
    expect(p.locator('#error')).to_contain_text('non salvato')
    expect(p.locator('#schedule')).to_be_enabled()
    p.set_input_files('#upload',dict(name='limite.pdf',mimeType='application/pdf',buffer=b'x'*4000000))
    p.fill('#message','Prova locale')
    p.click('#schedule')
    p.wait_for_selector('#history:visible')
    expect(p.locator('#toast')).to_contain_text('Sveglia non confermata')
    assert posts[-1]['settingsVersion']=='active'
    assert posts[-1]['simulation'] and posts[-1]['list']=='Demo'
    assert posts[-1]['text']=='Prova locale'
    assert len(posts[-1]['attachment']['base64'])==5333336
    check_warning(p)
    p.click('#retry')
    expect(p.locator('#warningText')).to_contain_text('Gli invii sono in pausa')
    p.click('#history')
    p.click('#write')
    p.wait_for_selector('#composer:visible')
    assert not errors,errors
    # A slow GET must never paint an older mode over the saved settings.
    p.goto('https://ritmo.invalid/')
    p.wait_for_selector('#compose:enabled')
    p.evaluate("""() => {
      let current={settings:{paused:false,dryRun:true},settingsVersion:'a',rows:[],lists:[],
        queue:{version:'v',count:0,due:0,manual:0},economy:{},clock:{at:Date.now()}};
      window.changes=[];
      window.fetch=async (url,options)=>{
        if(options.method==='POST'){
          const cmd=JSON.parse(options.body);changes.push(cmd);
          if(cmd.version!==current.settingsVersion)throw Error('version');
          current={...current,settings:{paused:true,dryRun:cmd.dryRun},settingsVersion:'b'};
          return Response.json({ok:true});
        }
        if(window.failRead){window.failRead=false;return new Response(null,{status:404});}
        const response=Response.json(current);
        if(window.hold){window.hold=false;await new Promise(r=>window.release=r);}
        return response;
      };
    }""")
    p.click('#refresh')
    expect(p.locator('#mode')).to_have_text('Simulazione attiva')
    for target in ['live','simulation']:
        p.evaluate("window.hold=true;window.release=null")
        p.click('#refresh')
        p.wait_for_function('!!window.release')
        p.select_option('#delivery',target)
        expect(p.locator('#mode')).to_have_text('In pausa')
        p.evaluate('window.release()')
        expect(p.locator('#delivery')).to_have_value(target)
        expect(p.locator('#mode')).to_have_text('In pausa')
    assert all('paused' not in cmd for cmd in p.evaluate('window.changes'))
    p.evaluate('window.failRead=true')
    p.click('#refresh')
    expect(p.locator('#alert')).to_contain_text('Percorso')
    p.click('#refresh')
    expect(p.locator('#alert')).to_be_hidden()
    demo=root.parents[1]/'wa-scheduler/ritmo-demo.html'
    p.route('https://ritmo.invalid/demo',lambda route:route.fulfill(path=demo))
    p.goto('https://ritmo.invalid/demo')
    p.wait_for_selector('#new-message')
    result=p.evaluate("""async()=>{
      const rows=await (await fetch('/api/state')).json();
      const decide=(id,code,decision)=>fetch('/api/messages/'+id+'/decision',{method:'POST',
        body:JSON.stringify({code,decision})}).then(r=>r.status);
      const sample=rows.rows[0];
      return [sample.date===new Intl.DateTimeFormat('en-GB',{timeZone:'Europe/Rome',dateStyle:'short',
        timeStyle:'short'}).format(sample.when).replace(',',''),
        await decide('demo-1',null,'RICEVUTO'),await decide('demo-2','abcd1234','ALTRO'),
        await decide('demo-2','abcd1234','RICEVUTO'),await decide('demo-2','abcd1234','RICEVUTO')];
    }""")
    assert result==[True,400,400,200,400],result
    assert not errors,errors
    p.locator('[data-view=history]').first.click()
    expect(p.locator('[data-filter=pending]')).to_be_hidden()
    p.locator('[data-view=agenda]').first.click()
    p.locator('[data-filter=pending]').click()
    assert p.locator('.message-row').count()>0
    p.add_init_script("Date.now=()=>Date.parse(sessionStorage.day)")
    for stamp,days in [('2026-10-25T00:30:00+02:00',['25','26']),('2026-03-28T23:30:00+01:00',['28','29'])]:
        p.evaluate("stamp=>{sessionStorage.day=stamp}",stamp)
        p.reload()
        p.wait_for_selector('#week-strip .day-number')
        assert p.locator('#week-strip .day-number').all_text_contents()[:2]==days
    assert not errors,errors
    browser.close()
    print('OK Chromium')
