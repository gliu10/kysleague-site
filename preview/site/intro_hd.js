// HD profile intro: a real-time WebGL room behind the same intro UI.
// Active only with ?intro=hd. Planar reflections, PBR floor, volumetric light, dust particles,
// smoke, emissive bloom, color grade and camera motion blur on the push-in.
if (new URLSearchParams(location.search).get('intro') === 'hd') {
const THREE = await import('three');
const { Reflector } = await import('three/addons/objects/Reflector.js');
const { RoomEnvironment } = await import('three/addons/environments/RoomEnvironment.js');
const { EffectComposer } = await import('three/addons/postprocessing/EffectComposer.js');
const { RenderPass } = await import('three/addons/postprocessing/RenderPass.js');
const { UnrealBloomPass } = await import('three/addons/postprocessing/UnrealBloomPass.js');
const { ShaderPass } = await import('three/addons/postprocessing/ShaderPass.js');

const el = document.getElementById('intro'), stage = el.querySelector('.stage'), video = el.querySelector('.scr video');
const mobile = matchMedia('(max-width:700px)').matches, DPR = Math.min(devicePixelRatio, mobile ? .85 : 1);   // perf: 1 pixel per screen point (Retina would be 4x the work)
const renderer = new THREE.WebGLRenderer({ antialias: false, powerPreference: 'high-performance', preserveDrawingBuffer: /dbg/.test(location.search) });
renderer.setPixelRatio(DPR); renderer.setSize(innerWidth, innerHeight);
renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = 1.0;
renderer.domElement.className = 'hdc'; stage.prepend(renderer.domElement);
const scene = new THREE.Scene(); scene.background = new THREE.Color(0x030206); scene.fog = new THREE.FogExp2(0x040308, 0.02);
const pmrem = new THREE.PMREMGenerator(renderer); scene.environment = pmrem.fromScene(new RoomEnvironment(renderer), 0.04).texture; scene.environmentIntensity = .12;
const camera = new THREE.PerspectiveCamera(mobile ? 62 : 40, innerWidth / innerHeight, .1, 200);
const maxAniso = renderer.capabilities.getMaxAnisotropy();
const canvasTex = (w, h, draw, srgb = true) => { const c = document.createElement('canvas'); c.width = w; c.height = h; draw(c.getContext('2d'), w, h); const t = new THREE.CanvasTexture(c); if (srgb) t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = maxAniso; t.wrapS = t.wrapT = THREE.RepeatWrapping; return t; };

// video screen with soft, feathered edges
const vtex = new THREE.VideoTexture(video); vtex.colorSpace = THREE.NoColorSpace; vtex.minFilter = THREE.LinearFilter; vtex.generateMipmaps = false;
const screenMat = new THREE.ShaderMaterial({ transparent: true, depthWrite: false, uniforms: { map: { value: vtex }, op: { value: 0 } },
  vertexShader: `varying vec2 vUv;void main(){vUv=uv;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,
  fragmentShader: `uniform sampler2D map;uniform float op;varying vec2 vUv;void main(){vec3 c=texture2D(map,vUv).rgb;vec2 d=abs(vUv-.5)*2.;
    float e=(1.-smoothstep(.64,1.,d.x))*(1.-smoothstep(.58,1.,d.y));gl_FragColor=vec4(pow(c,vec3(2.2))*1.35,e*op);}` });
const screen = new THREE.Mesh(new THREE.PlaneGeometry(24, 13.5), screenMat); screen.position.set(0, 7.0, -12); scene.add(screen);

// procedural noise normal + roughness maps for a wet-stone floor, over a planar reflection
const N = 256, Hf = new Float32Array(N * N);
for (let o = 0; o < 5; o++) { const f = 4 << o, a = 1 / (1 << o), g = []; for (let i = 0; i <= f; i++) { g[i] = []; for (let j = 0; j <= f; j++) g[i][j] = Math.random(); }
  for (let i = 0; i <= f; i++) { g[i][f] = g[i][0]; g[f][i] = g[0][i]; }
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) { const fx = x / N * f, fy = y / N * f, ix = fx | 0, iy = fy | 0, tx = fx - ix, ty = fy - iy;
    const sx = tx * tx * (3 - 2 * tx), sy = ty * ty * (3 - 2 * ty), A = g[iy][ix] + (g[iy][ix + 1] - g[iy][ix]) * sx, B = g[iy + 1][ix] + (g[iy + 1][ix + 1] - g[iy + 1][ix]) * sx; Hf[y * N + x] += a * (A + (B - A) * sy); } }
const nrm = canvasTex(N, N, (c, w, h) => { const im = c.createImageData(w, h); for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const hx = Hf[y * w + (x + 1) % w] - Hf[y * w + (x - 1 + w) % w], hy = Hf[((y + 1) % h) * w + x] - Hf[((y - 1 + h) % h) * w + x];
  let nx = -hx * 2, ny = -hy * 2, l = Math.hypot(nx, ny, 1), i = (y * w + x) * 4; im.data[i] = (nx / l * .5 + .5) * 255; im.data[i + 1] = (ny / l * .5 + .5) * 255; im.data[i + 2] = (1 / l * .5 + .5) * 255; im.data[i + 3] = 255; } c.putImageData(im, 0, 0); }, false);
const rgh = canvasTex(N, N, (c, w, h) => { const im = c.createImageData(w, h); for (let i = 0; i < w * h; i++) { const v = (.15 + .55 * Math.max(0, Hf[i] - .7)) * 255; im.data[i * 4] = im.data[i * 4 + 1] = im.data[i * 4 + 2] = v; im.data[i * 4 + 3] = 255; } c.putImageData(im, 0, 0); }, false);
nrm.repeat.set(10, 10); rgh.repeat.set(10, 10);
const mirror = new Reflector(new THREE.PlaneGeometry(90, 90), { textureWidth: innerWidth * DPR * .5, textureHeight: innerHeight * DPR * .5, color: 0x55525c });
mirror.rotation.x = -Math.PI / 2; scene.add(mirror);
const floor = new THREE.Mesh(new THREE.PlaneGeometry(90, 90), new THREE.MeshPhysicalMaterial({ color: 0x070609, normalMap: nrm, normalScale: new THREE.Vector2(.35, .35), roughnessMap: rgh, roughness: 1, clearcoat: 1, clearcoatRoughness: .1, transparent: true, opacity: .78 }));
floor.rotation.x = -Math.PI / 2; floor.position.y = .01; scene.add(floor);

// emissive purple floor lights (bloom). The purple pool on the floor used to be 7 real point lights; now a painted additive glow (same look, no lighting cost)
const poolMat = new THREE.ShaderMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
  vertexShader: `varying vec2 vUv;void main(){vUv=uv;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,
  fragmentShader: `varying vec2 vUv;void main(){float d=length(vUv-.5)*2.;float a=exp(-d*d*3.2)*1.1;gl_FragColor=vec4(vec3(.49,.23,.93)*a,1.);}` });
for (let i = -3; i <= 3; i++) { const p = new THREE.Mesh(new THREE.PlaneGeometry(9, 9), poolMat); p.rotation.x = -Math.PI / 2; p.position.set(i * 4.6, .015, -2); scene.add(p);
  const b = new THREE.Mesh(new THREE.SphereGeometry(.07, 16, 16), new THREE.MeshBasicMaterial({ color: new THREE.Color(.66, .44, 1).multiplyScalar(4) })); b.position.set(i * 4.6, .07, -2); scene.add(b); }
const key = new THREE.SpotLight(0xffe6c4, 160, 40, .32, .7, 1.2); key.position.set(0, 16, -3); key.target.position.set(0, 0, -3); scene.add(key, key.target);
const lamp = new THREE.Mesh(new THREE.SphereGeometry(.18, 24, 24), new THREE.MeshBasicMaterial({ color: new THREE.Color(1, .95, .85).multiplyScalar(6) })); lamp.position.set(0, 16, -3); scene.add(lamp);

// volumetric light cone with 3D noise
const beam = new THREE.ShaderMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, uniforms: { t: { value: 0 } },
  vertexShader: `varying float vH;varying vec3 vW;varying float vF;void main(){vH=clamp((8.-position.y)/16.,0.,1.);vec4 w=modelMatrix*vec4(position,1.);vW=w.xyz;vec4 mv=viewMatrix*w;vF=clamp(abs(dot(normalize(normalMatrix*normal),normalize(-mv.xyz))),1e-3,1.);gl_Position=projectionMatrix*mv;}`,
  fragmentShader: `uniform float t;varying float vH;varying vec3 vW;varying float vF;float hs(vec3 p){return fract(sin(dot(p,vec3(127.1,311.7,74.7)))*43758.5453);}
    float n3(vec3 p){vec3 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(mix(hs(i),hs(i+vec3(1,0,0)),f.x),mix(hs(i+vec3(0,1,0)),hs(i+vec3(1,1,0)),f.x),f.y),mix(mix(hs(i+vec3(0,0,1)),hs(i+vec3(1,0,1)),f.x),mix(hs(i+vec3(0,1,1)),hs(i+vec3(1,1,1)),f.x),f.y),f.z);}
    void main(){float n=n3(vW*.9+vec3(0.,t*.15,t*.05))*.6+n3(vW*2.6-t*.08)*.4;float a=pow(vF,1.8)*mix(1.,.35,vH)*smoothstep(0.,.05,vH)*(.45+.75*n)*.11;gl_FragColor=vec4(vec3(1.,.9,.74)*a,a);}` });
const cone = new THREE.Mesh(new THREE.ConeGeometry(5.6, 16, 64, 1, true), beam); cone.position.set(0, 8, -3); scene.add(cone);
{ const ob = mirror.onBeforeRender; mirror.onBeforeRender = function (...a) { cone.visible = false; ob.apply(this, a); cone.visible = true; }; } // keep the volumetric cone out of the mirror pass

// dust particles in the beam + drifting smoke sheets
const dustTex = canvasTex(64, 64, (g) => { const r = g.createRadialGradient(32, 32, 0, 32, 32, 32); r.addColorStop(0, 'rgba(255,255,255,1)'); r.addColorStop(.35, 'rgba(255,255,255,.35)'); r.addColorStop(1, 'rgba(255,255,255,0)'); g.fillStyle = r; g.fillRect(0, 0, 64, 64); });
const DN = mobile ? 900 : 2000, dp = new Float32Array(DN * 3), ds = new Float32Array(DN);
for (let i = 0; i < DN; i++) { const inBeam = i < DN * .7, r = inBeam ? Math.random() * 4.5 : Math.random() * 14, a = Math.random() * 6.283;
  dp.set([Math.cos(a) * r, Math.random() * 14, -3 + Math.sin(a) * r * (inBeam ? 1 : .8)], i * 3); ds[i] = Math.random(); }
const dg = new THREE.BufferGeometry(); dg.setAttribute('position', new THREE.BufferAttribute(dp, 3)); dg.setAttribute('seed', new THREE.BufferAttribute(ds, 1));
const dm = new THREE.ShaderMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, uniforms: { t: { value: 0 }, map: { value: dustTex }, sz: { value: 30 * DPR } },
  vertexShader: `uniform float t,sz;attribute float seed;varying float vA;void main(){vec3 p=position+vec3(sin(t*.2+seed*40.)*.4,sin(t*.11+seed*17.)*.3+t*.04*seed,cos(t*.16+seed*23.)*.4);p.y=mod(p.y,14.);
    vec4 mv=modelViewMatrix*vec4(p,1.);gl_PointSize=sz*(.35+seed*.65)/-mv.z;vA=(.2+.8*seed)*(.6+.4*sin(t*1.4+seed*60.))*(1.-smoothstep(3.,6.,length(p.xz-vec2(0.,-3.))))*.9+.1;gl_Position=projectionMatrix*mv;}`,
  fragmentShader: `uniform sampler2D map;varying float vA;void main(){float a=texture2D(map,gl_PointCoord).a*vA*.5;gl_FragColor=vec4(vec3(1.,.9,.78)*a,a);}` });
scene.add(new THREE.Points(dg, dm));
const smokeTex = canvasTex(256, 256, (g, w, h) => { for (let i = 0; i < 30; i++) { const x = w / 2 + (Math.random() - .5) * 120, y = h / 2 + (Math.random() - .5) * 120, r = 40 + Math.random() * 70; const gr = g.createRadialGradient(x, y, 0, x, y, r); gr.addColorStop(0, 'rgba(255,255,255,.1)'); gr.addColorStop(1, 'rgba(255,255,255,0)'); g.fillStyle = gr; g.fillRect(0, 0, w, h); } });
const smoke = []; for (let i = 0; i < (mobile ? 18 : 32); i++) { const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: smokeTex, color: 0xd8d0ff, transparent: true, opacity: .045, depthWrite: false }));
  s.position.set((Math.random() - .5) * 34, Math.random() * 5, -Math.random() * 18 + 2); const k = 9 + Math.random() * 10; s.scale.set(k, k, 1); s.userData.v = (Math.random() - .5) * .3; scene.add(s); smoke.push(s); }

// post: MSAA, HDR bloom, ACES, color grade, motion blur
const rt = new THREE.WebGLRenderTarget(innerWidth * DPR, innerHeight * DPR, { type: THREE.HalfFloatType, samples: 0 });
const composer = new EffectComposer(renderer, rt); composer.setPixelRatio(DPR);
composer.addPass(new RenderPass(scene, camera));
composer.addPass(new ShaderPass({ uniforms: { tDiffuse: { value: null } }, vertexShader: `varying vec2 vUv;void main(){vUv=uv;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,
  fragmentShader: `uniform sampler2D tDiffuse;varying vec2 vUv;void main(){vec3 c=texture2D(tDiffuse,vUv).rgb;if(!(c.r>=0.&&c.r<1e4)||!(c.g>=0.&&c.g<1e4)||!(c.b>=0.&&c.b<1e4))c=vec3(0.);gl_FragColor=vec4(min(c,vec3(40.)),1.);}` })); // strip NaN/Inf before bloom
const bloom = new UnrealBloomPass(new THREE.Vector2(innerWidth, innerHeight), .5, .45, .95); composer.addPass(bloom);
const VS = `varying vec2 vUv;void main(){vUv=uv;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`;
composer.addPass(new ShaderPass({ uniforms: { tDiffuse: { value: null } }, vertexShader: VS,
  fragmentShader: `uniform sampler2D tDiffuse;varying vec2 vUv;vec3 aces(vec3 x){return clamp((x*(2.51*x+.03))/(x*(2.43*x+.59)+.14),0.,1.);}
    void main(){vec3 c=texture2D(tDiffuse,vUv).rgb;c=aces(max(c,0.)*.85);c=pow(c,vec3(1./2.2));c=mix(c,c*c*(3.-2.*c),.3);float l=dot(c,vec3(.2126,.7152,.0722));
    c*=mix(vec3(.92,.95,1.08),vec3(1.06,1.,.9),smoothstep(.08,.6,l));c=mix(vec3(l),c,1.05);float v=1.-smoothstep(.3,1.2,length((vUv-.5)*vec2(1.15,1.)));c*=mix(.6,1.,v);gl_FragColor=vec4(clamp(c,0.,1.),1.);}` }));
const mblur = new ShaderPass({ uniforms: { tDiffuse: { value: null }, zoom: { value: 0 } }, vertexShader: VS,
  fragmentShader: `uniform sampler2D tDiffuse;uniform float zoom;varying vec2 vUv;void main(){vec2 v=(vUv-.5)*zoom;vec4 a=vec4(0.);for(int i=0;i<10;i++){float f=float(i)/9.-.5;a+=texture2D(tDiffuse,vUv-v*f);}gl_FragColor=a/10.;}` });
mblur.enabled = false; composer.addPass(mblur);

// camera: dolly in from far back, ease-out (motion blur scales with speed)
const START = new THREE.Vector3(0, 2.4, mobile ? 46 : 30), END = new THREE.Vector3(0, 6.2, mobile ? 26 : 9), LOOK = new THREE.Vector3(0, 6.6, -12);
let t0 = 0, running = false, frozenFrames = 0, prevZ = START.z, fadeT = 0;
const ease = x => 1 - Math.pow(1 - x, 4);
let lastF = 0;
function frame(now) {
  if (!running) return;
  if (now - lastF < 14) { requestAnimationFrame(frame); return; }   // cap at 60 fps (120 Hz screens would draw twice as often)
  lastF = now;
  const t = (now - t0) / 1000, k = Math.min(1, t / 6.5), e = ease(k);
  camera.position.lerpVectors(START, END, e); camera.position.x += Math.sin(t * .4) * .08; camera.position.y += Math.sin(t * .3) * .05; camera.lookAt(LOOK);
  const dz = prevZ - camera.position.z; prevZ = camera.position.z; mblur.enabled = dz > .02; mblur.uniforms.zoom.value = Math.min(.05, dz * .25);
  screenMat.uniforms.op.value = Math.min(1, Math.max(0, (t - .3) / 1.3));
  beam.uniforms.t.value = t; dm.uniforms.t.value = t;
  for (const s of smoke) { s.position.x += s.userData.v * .02; s.material.rotation += .0005; if (Math.abs(s.position.x) > 17) s.userData.v *= -1; }
  composer.render();
  if (frozenFrames > 0 && --frozenFrames === 0) { running = false; return; }   // backdrop mode: settle, then stop drawing
  requestAnimationFrame(frame);
}
window.introHD = {
  start() { el.classList.add('hd'); t0 = performance.now(); prevZ = START.z; frozenFrames = 0; if (!running) { running = true; requestAnimationFrame(frame); } },
  freeze() { mblur.enabled = false; frozenFrames = 30; if (!running) { running = true; requestAnimationFrame(frame); } },
  stop() { running = false; }
};
addEventListener('resize', () => { camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix(); renderer.setSize(innerWidth, innerHeight); composer.setSize(innerWidth, innerHeight); });
}
