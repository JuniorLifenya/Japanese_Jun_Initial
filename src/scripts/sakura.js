import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

// §1 RENDERER, SCENE, CAMERA ─────────────────────────────
const isMobile = matchMedia('(max-width:768px)').matches;
const calm = matchMedia('(prefers-reduced-motion:reduce)').matches;
const canvas = document.getElementById('Jun_bg');

if (!(canvas instanceof HTMLCanvasElement)) {
  throw new Error('JUN: canvas#Jun_bg was not found.');
}

const renderer = new THREE.WebGLRenderer({ canvas, antialias: !isMobile, powerPreference: 'high-performance' });
const dpr = Math.min(devicePixelRatio, isMobile ? 1.25 : 1.75);
renderer.setPixelRatio(dpr);

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(50, 1, 0.1, 200);

const U = { uTime: { value: 0 }, uP: { value: 0 } };
const V = (x, y, z) => new THREE.Vector3(x, y, z);
const lerp = (a, b, t) => a + (b - a) * t;
const ss = (a, b, x) => { const t = Math.min(Math.max((x - a) / (b - a), 0), 1); return t * t * (3 - 2 * t); };
const rnd = (a, b) => a + Math.random() * (b - a);
const sm = (vs, fs, uniforms, opts = {}) =>
  new THREE.ShaderMaterial({ uniforms, vertexShader: vs, fragmentShader: fs, ...opts });

const DEPTH = 64;
const FOG_COLOR = new THREE.Color(0xd8e2f6);
scene.fog = new THREE.Fog(FOG_COLOR, 16, 46);

// §2 SKY: cool blue → warm rose as you scroll down ─────────
const sky = new THREE.Mesh(
  new THREE.SphereGeometry(100, 24, 16),
  new THREE.ShaderMaterial({
    uniforms: U, side: THREE.BackSide, depthWrite: false, depthTest: false, fog: false,
    vertexShader: `varying vec3 vD;void main(){vD=position;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,
    fragmentShader: `uniform float uP;varying vec3 vD;void main(){
      float h=normalize(vD).y*.5+.5;
      vec3 lo=mix(vec3(.91,.94,1.),vec3(.99,.90,.91),uP);
      vec3 hi=mix(vec3(.55,.72,.96),vec3(.86,.72,.92),uP);
      gl_FragColor=vec4(mix(lo,hi,smoothstep(.35,.85,h)),1.);
    }`,
  })
);
sky.renderOrder = -10; sky.frustumCulled = false; scene.add(sky);

scene.add(new THREE.HemisphereLight(0xe8f0ff, 0x8a95c0, 1.6));
const sun = new THREE.DirectionalLight(0xfff0e0, 2.4); sun.position.set(4, 8, 10); scene.add(sun);
const rim = new THREE.DirectionalLight(0xb8c8ff, 1.2); rim.position.set(-6, -2, -6); scene.add(rim);

// §3 SAKURA GEOMETRY ───────────────────────────────────────
// One sakura petal: wide rounded tip, notched center, slight cupping.
// Base at origin, extends +Y (petal length = H).
function sakuraPetal({ W = 1, H = 1, cup = 0.08, shade = 1 } = {}) {
  const g = new THREE.PlaneGeometry(1, 1, 6, 10);
  const p = g.attributes.position, col = [];
  for (let i = 0; i < p.count; i++) {
    const u = p.getX(i) + 0.5;        // 0..1 across
    const v = p.getY(i) + 0.5;        // 0..1 base → tip
    // Width profile: narrow base, wide by 70%, slight taper to tip.
    const wProfile =
      Math.sin(Math.PI * 0.5 * Math.min(v / 0.7, 1)) *
      (1 - 0.3 * Math.max(0, (v - 0.7) / 0.3));
    const halfW = wProfile * W * 0.5;
    const e = Math.abs(u - 0.5) * 2;  // 0 center, 1 edge
    const x = (u - 0.5) * 2 * halfW;
    // Notch: V-shape carved into the tip center.
    const notch = v > 0.75 ? (v - 0.75) * (1 - e * e) * 0.8 : 0;
    // Cupping: lift edges toward viewer (negative z for -z facing).
    const z = -cup * e * e * halfW;
    p.setXYZ(i, x, v * H - notch, z);
    const c = (0.62 + 0.38 * Math.pow(v, 0.6)) * shade;
    col.push(c, c * 0.98, c * 0.99);
  }
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  return g;
}

// Full sakura: 5 petals radially arranged in XY plane, yellow stamen center.
function sakura() {
  const parts = [], m = new THREE.Matrix4();
  for (let i = 0; i < 5; i++) {
    const g = sakuraPetal({ W: 1.0, H: 0.9, cup: 0.08, shade: 1 });
    g.applyMatrix4(m.makeRotationZ((i / 5) * Math.PI * 2));
    parts.push(g);
  }
  const center = new THREE.CircleGeometry(0.13, 12);
  const cc = [];
  for (let j = 0; j < center.attributes.position.count; j++) cc.push(1.0, 0.88, 0.45);
  center.setAttribute('color', new THREE.Float32BufferAttribute(cc, 3));
  parts.push(center);

  const g = mergeGeometries(parts);
  g.computeVertexNormals();
  return g;
}

const petalMat = new THREE.MeshStandardMaterial({
  vertexColors: true, side: THREE.DoubleSide, roughness: .6, metalness: 0,
});

// Weighted palette: ~50% white-pink sakura, ~30% rose, ~10% red, ~10% blue.
const HUES = [
  ...Array(5).fill(0xfff5f8),
  ...Array(4).fill(0xfde4eb),
  ...Array(3).fill(0xfbc7d8),
  ...Array(2).fill(0xf2a7b8),
  ...Array(2).fill(0xe0607e),
  ...Array(1).fill(0xc2335a),
  ...Array(1).fill(0xe63946),
  ...Array(1).fill(0xd8402a),
  ...Array(1).fill(0x2b56c4),
  ...Array(1).fill(0x5b8def),
].map(c => new THREE.Color(c));

// §4 SAKURA along the descent ─────────────────────────────
const RN = isMobile ? 16 : 30;
const sakuras = new THREE.InstancedMesh(sakura(), petalMat, RN);
sakuras.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
const R = [];
for (let k = 0; k < RN; k++) {
  const side = k % 2 ? 1 : -1;
  const spread = isMobile ? [1.6, 3.6] : [3.2, 8.5];
  R.push({
    p: V(side * rnd(...spread), 4 - (k + Math.random()) * (DEPTH + 10) / RN, rnd(-6, 1.5)),
    s: rnd(.8, 1.4),
    ph: rnd(0, 6.28),
    spin: rnd(.1, .3) * (Math.random() < .5 ? -1 : 1),
    tilt: rnd(0.2, 1.3),      // X rotation — variety between facing and tilted
    lean: rnd(-0.6, 0.6),     // Z rotation
  });
  sakuras.setColorAt(k, HUES[k % HUES.length]);
}
scene.add(sakuras);

// §5 LOOSE PETALS around the camera ────────────────────────
const LN = isMobile ? 70 : 160, BOX = V(26, 30, 18);
const loose = new THREE.InstancedMesh(
  sakuraPetal({ W: .6, H: .6, cup: .06 }),
  petalMat, LN
);
loose.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
const L = [];
for (let k = 0; k < LN; k++) {
  L.push({
    p: V(rnd(-.5, .5) * BOX.x, rnd(-.5, .5) * BOX.y, rnd(-12, 6)),
    v: rnd(.5, 1.2), ph: rnd(0, 6.28),
    r: V(rnd(0, 6), rnd(0, 6), rnd(0, 6)), s: rnd(.5, 1),
  });
  loose.setColorAt(k, HUES[k % HUES.length]);
}
loose.frustumCulled = false; sakuras.frustumCulled = false;
scene.add(loose);

// §6 SAKURA POINTS: GPU-animated sakura petals ─────────────
const PN = isMobile ? 600 : 1400, SZ = V(60, 36, 60);
const pp = new Float32Array(PN * 3), ps = new Float32Array(PN);
for (let i = 0; i < PN; i++) {
  pp.set([Math.random() * SZ.x, Math.random() * SZ.y, Math.random() * SZ.z], i * 3);
  ps[i] = Math.random();
}
const pg = new THREE.BufferGeometry();
pg.setAttribute('position', new THREE.BufferAttribute(pp, 3));
pg.setAttribute('aSeed', new THREE.BufferAttribute(ps, 1));
const PU = { uTime: U.uTime, uCam: { value: camera.position }, uSize: { value: SZ }, uPx: { value: dpr } };

const petals = new THREE.Points(pg, sm(
  `uniform float uTime,uPx;uniform vec3 uCam,uSize;attribute float aSeed;varying float vA,vR,vS;
   void main(){vec3 p=position;
     p.y-=uTime*(.9+aSeed*.8);p.x+=uTime*.4+sin(uTime*.8+aSeed*40.)*1.2;p.z+=cos(uTime*.7+aSeed*30.)*1.2;
     vec3 r=mod(p-uCam,uSize)-.5*uSize;vec3 u=r/uSize+.5;
     vec3 w=uCam+r;w.y=max(w.y,.06);
     vec4 mv=viewMatrix*vec4(w,1.);gl_Position=projectionMatrix*mv;
     gl_PointSize=clamp(.3*uPx/-mv.z,1.,60.);
     vA=smoothstep(0.,.12,u.y)*(1.-smoothstep(.88,1.,u.y))*(1.-smoothstep(.38,.5,max(abs(r.x)/uSize.x,abs(r.z)/uSize.z)))*smoothstep(1.,5.,-mv.z);
     vR=aSeed*6.283+uTime*(.6+aSeed);vS=aSeed;}`,
  `varying float vA,vR,vS;void main(){
     // Sakura petal silhouette: oval body + V notch at tip.
     vec2 c=gl_PointCoord-.5;
     float s=sin(vR),k=cos(vR);
     vec2 q=vec2(k*c.x-s*c.y,s*c.x+k*c.y);
     float ax=abs(q.x);
     float oval=length(vec2(q.x*1.6,q.y*0.95))-0.42;
     float notch=smoothstep(0.22,0.44,q.y)*(1.0-smoothstep(0.0,0.15,ax))*0.22;
     float d=oval+notch;
     float a=(1.0-smoothstep(-0.02,0.02,d))*vA;if(a<0.02)discard;
     // White-pink sakura base → blue → red by seed.
     vec3 col=mix(vec3(1.0,0.94,0.96),vec3(1.0,0.74,0.84),vS);
     col=mix(col,vec3(0.66,0.80,1.0),smoothstep(0.55,1.0,vS)*0.75);
     col=mix(col,vec3(0.90,0.30,0.36),smoothstep(0.86,1.0,vS)*0.85);
     // Darker at base (stamen shadow).
     col*=mix(0.72,1.0,smoothstep(0.0,0.28,q.y+0.5));
     gl_FragColor=vec4(col,a);}`,
  PU, { transparent: true, depthWrite: false }
));
petals.frustumCulled = false; petals.renderOrder = 2; scene.add(petals);

// §7 SCROLL → CAMERA TARGET ───────────────────────────────
let tY = 0, camY = 0, mx = 0, my = 0;
function onScroll() {
  const max = document.documentElement.scrollHeight - innerHeight;
  const p = max > 0 ? Math.min(Math.max(scrollY / max, 0), 1) : 0;
  tY = -p * DEPTH; U.uP.value = p;
}
addEventListener('scroll', onScroll, { passive: true });
addEventListener('pointermove', e => {
  mx = e.clientX / innerWidth - .5; my = e.clientY / innerHeight - .5;
}, { passive: true });

// §8 LOOP + RESIZE ─────────────────────────────────────────
const clock = new THREE.Clock(), o = new THREE.Object3D();
function animate() {
  requestAnimationFrame(animate);
  const dt = Math.min(clock.getDelta(), .1);
  U.uTime.value += dt * (calm ? .2 : 1);
  const T = U.uTime.value;

  camY = calm ? tY : lerp(camY, tY, 1 - Math.exp(-4 * dt));
  camera.position.set(mx * 1.6, camY - my * .8, 12);
  camera.lookAt(mx * .6, camY - 1.2, 0);
  sky.position.copy(camera.position);

  // Sakura: closed bud when far, fully open as you approach.
  R.forEach((r, k) => {
    const b = ss(-16, -1, r.p.y - camY), open = lerp(.25, 1, b);
    o.position.set(r.p.x, r.p.y + Math.sin(T * .6 + r.ph) * .25, r.p.z);
    o.rotation.set(
      r.tilt + Math.sin(T * .4 + r.ph) * .08,
      r.ph + T * r.spin + (1 - b) * 2.5,
      r.lean
    );
    o.scale.setScalar(r.s * open);
    o.updateMatrix(); sakuras.setMatrixAt(k, o.matrix);
  });
  sakuras.instanceMatrix.needsUpdate = true;

  // Loose petals: fall, sway, tumble, wrap around camera.
  L.forEach((l, k) => {
    l.p.y -= l.v * dt * (calm ? .2 : 1);
    let y = ((l.p.y - camY) % BOX.y + BOX.y * 1.5) % BOX.y - BOX.y / 2 + camY;
    o.position.set(l.p.x + Math.sin(T * .7 + l.ph) * 1.2, y, l.p.z + Math.cos(T * .5 + l.ph) * .6);
    o.rotation.set(l.r.x + T * .9 * l.s, l.r.y + T * .6, l.r.z + T * .4);
    o.scale.setScalar(l.s);
    o.updateMatrix(); loose.setMatrixAt(k, o.matrix);
  });
  loose.instanceMatrix.needsUpdate = true;

  renderer.render(scene, camera);
}
function resize() {
  renderer.setSize(innerWidth, innerHeight, false);
  camera.aspect = innerWidth / innerHeight;
  camera.fov = innerWidth < 768 ? 62 : 50;
  camera.updateProjectionMatrix();
  onScroll();
}
addEventListener('resize', resize);
resize(); camY = tY; animate();