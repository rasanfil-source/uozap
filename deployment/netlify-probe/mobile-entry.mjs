import {readFileSync,writeFileSync} from 'node:fs';

// Keep the installed shortcut at /app/ in sync with the authenticated web panel.
const root=new URL('./public/',import.meta.url);
const html=readFileSync(new URL('index.html',root),'utf8');
if (!html.includes('</head>') || !html.includes('src="/ritmo.js"')) throw Error('Pannello Ritmo incompleto');
const head=`<meta name="theme-color" content="#245b49">
<link rel="manifest" href="/app/manifest.webmanifest">
<link rel="apple-touch-icon" href="/app/icon-180.png">
<link rel="icon" href="/app/icon.svg">
<script defer src="/app/install.js"></script>
</head>`;
writeFileSync(new URL('app/index.html',root),html.replace('</head>',head).replace('class="brand" href="/"','class="brand" href="/app/"'));
