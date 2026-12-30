from pathlib import Path
import tomllib, os, subprocess, time
from playwright.sync_api import sync_playwright, expect
root=Path(__file__).resolve().parents[1]
cfg=tomllib.loads((root/'netlify.toml').read_text())
assert cfg['build']==dict(publish='public',functions='panel-functions',command='node mobile-entry.mjs')
subprocess.run(['node','mobile-entry.mjs'],cwd=root,check=True)
errors=[]
posts=[]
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
                posts.append(req.post_data_json)
                return route.fulfill(json={'ok':True,'alarmOk':False})
            if req.post_data_json['action']=='catalog':
                return route.fulfill(json={'catalog':[dict(name='Demo',count=2,revision='a'*64)]})
            posts.append(req.post_data_json)
        route.fulfill(json=dict(settings=dict(paused=True,dryRun=True),rows=[],lists=['Demo'],economy={'stop':not posts,'reason':'WHATSAPP_SCOLLEGATO','failures':3} if not posts else {}))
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
    assert posts[0]['action']=='reset-auto'
    for poll in [True,False]:
        p.click('#compose')
        p.select_option('#composer select','Demo')
        if poll:
            p.check('#poll-mode')
            p.fill('#text','Confermi?')
            p.fill('#poll-option-1','Si')
            p.fill('#poll-option-2','No')
        else:
            p.set_input_files('input[type=file]',dict(name='demo.pdf',mimeType='application/pdf',buffer=b'%PDF-test'))
        p.click('#save')
        p.wait_for_selector('#composer',state='hidden')
        assert posts[-1]['simulation'] and posts[-1]['list']=='Demo'
    assert posts[1]['poll']['values']==['Si','No'] and posts[2]['attachment']['name']=='demo.pdf'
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
    p.click('#list-0')
    p.fill('#message','Prova locale')
    p.click('#schedule')
    p.wait_for_selector('#history:visible')
    expect(p.locator('#toast')).to_contain_text('Sveglia non confermata')
    assert posts[-1]['simulation'] and posts[-1]['list']=='Demo'
    assert posts[-1]['text']=='Prova locale'
    check_warning(p)
    p.click('#retry')
    expect(p.locator('#warningText')).to_contain_text('Gli invii sono in pausa')
    p.click('#history')
    p.click('#write')
    p.wait_for_selector('#composer:visible')
    assert not errors,errors
    browser.close()
    print('OK Chromium')
