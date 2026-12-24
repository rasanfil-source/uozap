from pathlib import Path
import tomllib
from playwright.sync_api import sync_playwright
root=Path(__file__).resolve().parents[1]
cfg=tomllib.loads((root/'netlify.toml').read_text())
assert cfg['build']==dict(publish='public',functions='panel-functions')
errors=[]
posts=[]
def mock(route):
    req=route.request
    url=req.url
    assert url.startswith('https://ritmo.invalid/')
    path=url.split('/',3)[3]
    if path=='.netlify/functions/ritmo-api':
        if req.method=='POST':
            if req.post_data_json['action']=='catalog':
                return route.fulfill(json={'catalog':[dict(name='Demo',count=2,revision='sample')]})
            posts.append(req.post_data_json)
        route.fulfill(json=dict(settings=dict(paused=True,dryRun=True),rows=[],lists=['Demo'],economy={'stop':not posts,'reason':'WHATSAPP_SCOLLEGATO','failures':3} if not posts else {}))
    elif path in ('','ritmo.css','ritmo.js'):
        route.fulfill(path=root/'public'/(path or 'index.html'),headers=cfg['headers'][0]['values'])
    else: route.abort()
with sync_playwright() as pw:
    browser=pw.chromium.launch()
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
    p.wait_for_function("document.querySelector('#pairing-status').textContent.includes('Richiesta')")
    assert posts[-1]['action']=='restore' and not errors,errors
    browser.close()
    print('OK Chromium')
