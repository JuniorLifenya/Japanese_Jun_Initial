import * as THREE from 'three';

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


// Helper if you want to keep scene.fog synced with scroll progress p in [0, 1]
function updateFogForScroll(p) {
  const t1 = THREE.MathUtils.smoothstep(p, 0.0, 0.5);
  const t2 = THREE.MathUtils.smoothstep(p, 0.5, 1.0);

  const whiteLo = new THREE.Color(0.99, 0.99, 1.0);
  const blueLo  = new THREE.Color(0.76, 0.86, 0.98);
  const roseLo  = new THREE.Color(0.99, 0.88, 0.90);

  FOG_COLOR.copy(whiteLo).lerp(blueLo, t1).lerp(roseLo, t2);
}

// §2 SKY: white → blue → warm rose as you scroll down ──────
const sky = new THREE.Mesh(
  new THREE.SphereGeometry(100, 24, 16),
  new THREE.ShaderMaterial({
    uniforms: U,
    side: THREE.BackSide,
    depthWrite: false,
    depthTest: false,
    fog: false,
    vertexShader: `
      varying vec3 vD;
      void main() {
        vD = position;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.);
      }
    `,
    fragmentShader: `
      uniform float uP;
      varying vec3 vD;
      void main() {
        float h = normalize(vD).y * 0.5 + 0.5;

        // Stage 1: 0.0 -> 0.5 (White -> Blue)
        float t1 = smoothstep(0.0, 0.5, uP);
        // Stage 2: 0.5 -> 1.0 (Blue -> Warm Rose)
        float t2 = smoothstep(0.5, 1.0, uP);

        vec3 whiteLo = vec3(0.99, 0.99, 1.00);
        vec3 whiteHi = vec3(0.93, 0.96, 1.00);

        vec3 blueLo  = vec3(0.76, 0.86, 0.98);
        vec3 blueHi  = vec3(0.45, 0.66, 0.95);

        vec3 roseLo  = vec3(0.99, 0.88, 0.90);
        vec3 roseHi  = vec3(0.86, 0.68, 0.88);

        vec3 lo = mix(mix(whiteLo, blueLo, t1), roseLo, t2);
        vec3 hi = mix(mix(whiteHi, blueHi, t1), roseHi, t2);

        gl_FragColor = vec4(mix(lo, hi, smoothstep(0.35, 0.85, h)), 1.0);
      }
    `,
  })
);
sky.renderOrder = -10;
sky.frustumCulled = false;
scene.add(sky);


scene.add(new THREE.HemisphereLight(0xe8f0ff, 0x8a95c0, 1.6));
const sun = new THREE.DirectionalLight(0xfff0e0, 2.4); sun.position.set(4, 8, 10); scene.add(sun);
const rim = new THREE.DirectionalLight(0xb8c8ff, 1.2); rim.position.set(-6, -2, -6); scene.add(rim);


// §3 SAKURA: individual GPU-animated falling petals ─────────

const PN = isMobile ? 600 : 1400;
const SZ = V(60, 36, 60);

const pp = new Float32Array(PN * 3);
const ps = new Float32Array(PN);
const ptype = new Float32Array(PN);

// The main particle initialization loop. Each particle is given a random position, a random seed for animation, 
// and now newly a type (individual petal, full blossom, or two blossoms together).
for (let i = 0; i < PN; i++) {
  pp.set([
    Math.random() * SZ.x,
    Math.random() * SZ.y,
    Math.random() * SZ.z
  ], i * 3);

  ps[i] = Math.random();

  const r = Math.random();

  // 0 = individual petal
  // 1 = full sakura blossom
  // 2 = two blossoms together
  ptype[i] = r < 0.68 ? 0 : r < 0.90 ? 1 : 2;
}
const pg = new THREE.BufferGeometry();

pg.setAttribute(
  'position',
  new THREE.BufferAttribute(pp, 3)
);

pg.setAttribute(
  'aSeed',
  new THREE.BufferAttribute(ps, 1)
);

pg.setAttribute(
  'aType',
  new THREE.BufferAttribute(ptype, 1)
);

const PU = {
  uTime: U.uTime,
  uCam: { value: camera.position },
  uSize: { value: SZ },
  uPx: { value: 1 }
};

const petals = new THREE.Points(
  pg,
  sm(
    // VERTEX SHADER: falling, drifting, rotating
    `uniform float uTime,uPx;
     uniform vec3 uCam,uSize;

     attribute float aSeed;
     attribute float aType;

     varying float vA,vR,vS,vType;

     void main() {
       vec3 p = position;

       p.y -= uTime * (.9 + aSeed * .8);

       p.x += uTime * .4
            + sin(uTime * .8 + aSeed * 40.) * 1.2;

       p.z += cos(uTime * .7 + aSeed * 30.) * 1.2;

       // Wrap particles around the camera.
       vec3 r = mod(p - uCam, uSize) - .5 * uSize;

       vec3 u = r / uSize + .5;

       vec3 w = uCam + r;


       vec4 mv = viewMatrix * vec4(w, 1.);

       gl_Position = projectionMatrix * mv;

       gl_PointSize = clamp(
         .3 * uPx / -mv.z,
         1.,
         60.
       );

       vA =
         smoothstep(0., .12, u.y)
         * (1. - smoothstep(.88, 1., u.y))
         * (1. - smoothstep(
             .38, .5,
             max(abs(r.x) / uSize.x, abs(r.z) / uSize.z)
           ))
         * smoothstep(1., 5., -mv.z);

       vR = aSeed * 6.283 + uTime * (.6 + aSeed);
       vS = aSeed;
       vType = aType;
     }`,

    // FRAGMENT SHADER: ONE individual petal per particle.
    `varying float vA,vR,vS,vType;
    // --------------------------------------------------
    // ELLIPTICAL PETAL
    // --------------------------------------------------
    float ellipsePetal(
        vec2 p,
        vec2 center,
        float angle,
        vec2 radii
    ) {
        vec2 d = p - center;

        float c = cos(angle);
        float s = sin(angle);

        vec2 r = vec2(
            c * d.x + s * d.y,
            -s * d.x + c * d.y
        );

        float dist = length(r / radii);

        return 1.0 - smoothstep(.82, 1.04, dist);
    }

    // --------------------------------------------------
    // FIVE-PETAL SAKURA BLOSSOM
    // --------------------------------------------------
    float blossom(
        vec2 p,
        vec2 origin,
        float rotation,
        float scale
    ) {
        float mask = 0.0;

        for (int i = 0; i < 5; i++) {

            float a = rotation + float(i) * 1.25663706;

            vec2 dir = vec2(cos(a), sin(a));

            float petal = ellipsePetal(
                p,
                origin + dir * (.135 * scale),
                a,
                vec2(.22, .105) * scale
            );

            mask = max(mask, petal);
        }

        return mask;
    }

    // --------------------------------------------------
    // MAIN
    // --------------------------------------------------
    void main() {

        vec2 c = gl_PointCoord - .5;

        // Rotate the whole falling object.
        float s = sin(vR);
        float k = cos(vR);

        vec2 q = vec2(
            k * c.x - s * c.y,
            s * c.x + k * c.y
        );

        float mask = 0.0;
        float stamen = 0.0;

        // TYPE 0: ONE INDIVIDUAL PETAL
        if (vType < .5) {

            mask = ellipsePetal(
                q,
                vec2(0.0),
                1.5707963,
                vec2(.42, .267)
            );
        }

        // TYPE 1: ONE COMPLETE SAKURA
        else if (vType < 1.5) {

            mask = blossom(
                q,
                vec2(0.0),
                0.0,
                1.0
            );

            stamen = 1.0 - smoothstep(
                .025,
                .05,
                length(q)
            );
        }

        // TYPE 2: TWO SMALL SAKURA BLOSSOMS
        else {

            float flowerA = blossom(
                q,
                vec2(-.17, -.015),
                -.25,
                .56
            );

            float flowerB = blossom(
                q,
                vec2(.17, .015),
                .25,
                .56
            );

            mask = max(flowerA, flowerB);

            float centreA = 1.0 - smoothstep(
                .014,
                .032,
                length(q - vec2(-.17, -.015))
            );

            float centreB = 1.0 - smoothstep(
                .014,
                .032,
                length(q - vec2(.17, .015))
            );

            stamen = max(centreA, centreB);
        }

        float a = mask * vA;

        if (a < .02) discard;

        // --------------------------------------------------
        // COLOUR VARIATION
        // --------------------------------------------------

        vec3 col = mix(
            vec3(1.0, .74, .84),
            vec3(.72, .84, 1.0),
            vS
        );

        col = mix(
            col,
            vec3(.92, .35, .42),
            smoothstep(.7, 1.0, vS)
        );

        col = mix(
            col,
            vec3(.96, .5, .7),
            (1.0 - smoothstep(0.0, .4, length(q))) * .4
        );

        // Golden centres only on complete blossoms.
        col = mix(
            col,
            vec3(1.0, .88, .45),
            stamen * .9
        );

            gl_FragColor = vec4(col, a);
}`,

    // Shader uniforms
    PU,

    // Material options
    {
      transparent: true,
      depthWrite: false
    }
  )
);

petals.frustumCulled = false;
petals.renderOrder = 2;

scene.add(petals);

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
// §8 LOOP + RESIZE ─────────────────────────────────────────

const clock = new THREE.Clock();

function animate() {
  requestAnimationFrame(animate);

  const dt = Math.min(clock.getDelta(), .1);

  // Advance GPU animation time.
  U.uTime.value += dt * (calm ? .2 : 1);

  // Smooth camera descent.
  camY = calm
    ? tY
    : lerp(camY, tY, 1 - Math.exp(-4 * dt));

  camera.position.set(
    mx * 1.6,
    camY - my * .8,
    12
  );

  camera.lookAt(
    mx * .6,
    camY - 1.2,
    0
  );

  // Keep the sky centred around the camera.
  sky.position.copy(camera.position);

  // GPU handles all petal movement.
  // No R.forEach(), L.forEach() or mesh updates.

  renderer.render(scene, camera);
}

function resize() {
  renderer.setSize(innerWidth, innerHeight, false);

  camera.aspect = innerWidth / innerHeight;
  camera.fov = innerWidth < 768 ? 62 : 50;
  camera.updateProjectionMatrix();

  PU.uPx.value =
    innerHeight * dpr /
    (2 * Math.tan(camera.fov * Math.PI / 360));

  onScroll();
}

addEventListener('resize', resize);

resize();
onScroll();

camY = tY;
animate();