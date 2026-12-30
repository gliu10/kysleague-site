s=open('index.html').read()
def R(a,b,c=1):
  global s
  assert s.count(a)==c,(s.count(a),a[:60]); s=s.replace(a,b)
s=s.replace('"videos/','"../../videos/')
s=s.replace('<title>','<meta name="robots" content="noindex">\n<title>',1)
css=open('preview/tools/intro.css').read()
R('</head>',css+'\n<script type="importmap">{"imports":{"three":"../vendor/three.module.js","three/addons/":"../vendor/addons/"}}</script>\n</head>')
R('</body>',open('preview/tools/intro.html').read()+'\n<script type="module" src="intro_hd.js"></script>\n</body>')
R("  if(n){openField(n,zone);document.documentElement.classList.add('plock')}",
"""  if(n){const fresh=!(prevH&&prevH.startsWith('m-'+slug(n)));
    openField(n,zone);document.documentElement.classList.add('plock');
    if(fresh&&!zone&&window.playIntro){const r=standings.find(x=>x[0]===n)||[];const seed=standings.findIndex(x=>x[0]===n)+1;
      window.playIntro(slug(n),n,`${r[1]}–${r[2]} · No. ${seed} seed${r[5]&&!/^No\\. /.test(r[5])?' · '+r[5]:''}`);}}""")
R("  else{closeField();prof.hidden=true;","  else{closeField();prof.hidden=true;window.hideIntroBg&&window.hideIntroBg();")
open('preview/site/index.html','w').write(s)
