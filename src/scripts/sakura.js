import * as THREE from "three";

/**
 * JUN atmospheric scroll scene.
 * - Camera descends as the visitor scrolls.
 * - GPU point sprites are five-lobed ume (plum) blossoms.
 * - Ume petals are round — sakura's V-cleft has been removed.
 * - Light sky matching the JUN page palette (#e9effa paper, blue→rose on scroll).
 * - Particle layer wraps around the camera, so descent feels continuous.
 */
function initUmeScene() {
  const canvas = document.getElementById("Jun_bg");
  if (!(canvas instanceof HTMLCanvasElement)) {
    console.warn("JUN scene: canvas#Jun_bg was not found; continuing without the 3D background.");
    return;
  }

  const isMobile = window.matchMedia("(max-width: 760px)").matches;
  const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const dpr = Math.min(window.devicePixelRatio || 1, isMobile ? 1.2 : 1.65);

  let renderer;
  try {
    renderer = new THREE.WebGLRenderer({
      canvas,
      antialias: !isMobile,
      alpha: true,
      powerPreference: isMobile ? "low-power" : "high-performance",
    });
  } catch (error) {
    console.warn("JUN scene: WebGL could not be initialized; continuing without the 3D background.", error);
    return;
  }

  renderer.setPixelRatio(dpr);
  renderer.setClearColor(0x000000, 0);

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(52, 1, 0.1, 150);
  camera.position.set(0, 0, 14);

  const DEPTH = 54;
  const SIZE = new THREE.Vector3(58, 38, 42);
  const uniforms = {
    uTime: { value: 0 },
    uProgress: { value: 0 },
  };

  // Light sky matching the JUN page: cool blue → warm rose on scroll.
  const sky = new THREE.Mesh(
    new THREE.SphereGeometry(100, 28, 18),
    new THREE.ShaderMaterial({
      uniforms,
      side: THREE.BackSide,
      depthWrite: false,
      depthTest: false,
      vertexShader: `
        varying vec3 vDirection;
        void main() {
          vDirection = normalize(position);
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: `
        uniform float uProgress;
        varying vec3 vDirection;
        void main() {
          float h = smoothstep(-0.72, 0.78, vDirection.y);
          vec3 lowerA = vec3(0.91, 0.94, 1.00);
          vec3 upperA = vec3(0.55, 0.72, 0.96);
          vec3 lowerB = vec3(0.99, 0.90, 0.91);
          vec3 upperB = vec3(0.86, 0.72, 0.92);
          vec3 lower = mix(lowerA, lowerB, uProgress);
          vec3 upper = mix(upperA, upperB, uProgress);
          vec3 color = mix(lower, upper, h);
          gl_FragColor = vec4(color, 1.0);
        }
      `,
    })
  );
  sky.renderOrder = -100;
  sky.frustumCulled = false;
  scene.add(sky);

  const count = isMobile ? 520 : 1320;
  const positions = new Float32Array(count * 3);
  const seeds = new Float32Array(count);

  for (let i = 0; i < count; i += 1) {
    positions[i * 3] = Math.random() * SIZE.x;
    positions[i * 3 + 1] = Math.random() * SIZE.y;
    positions[i * 3 + 2] = Math.random() * SIZE.z;
    seeds[i] = Math.random();
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.BufferAttribute(positions, 3));
  geometry.setAttribute("aSeed", new THREE.BufferAttribute(seeds, 1));

  const particleUniforms = {
    uTime: uniforms.uTime,
    uCamera: { value: new THREE.Vector3() },
    uSize: { value: SIZE },
    uPixelRatio: { value: dpr },
  };

  const blossomMaterial = new THREE.ShaderMaterial({
    uniforms: particleUniforms,
    transparent: true,
    depthWrite: false,
    vertexShader: `
      uniform float uTime;
      uniform float uPixelRatio;
      uniform vec3 uCamera;
      uniform vec3 uSize;
      attribute float aSeed;
      varying float vAlpha;
      varying float vRotation;
      varying float vSeed;

      void main() {
        vec3 p = position;
        float fallSpeed = 0.38 + aSeed * 0.62;
        p.y -= uTime * fallSpeed;
        p.x += sin(uTime * 0.35 + aSeed * 39.0) * 1.05 + uTime * 0.08;
        p.z += cos(uTime * 0.28 + aSeed * 27.0) * 0.75;

        vec3 relative = mod(p - uCamera + 0.5 * uSize, uSize) - 0.5 * uSize;
        vec3 worldPosition = uCamera + relative;
        vec4 viewPosition = viewMatrix * vec4(worldPosition, 1.0);
        gl_Position = projectionMatrix * viewPosition;

        float depth = max(1.0, -viewPosition.z);
        gl_PointSize = clamp(mix(9.0, 15.0, aSeed) * uPixelRatio * 17.0 / depth, 2.0, 32.0);

        float depthFade = smoothstep(1.0, 5.0, depth) * (1.0 - smoothstep(48.0, 68.0, depth));
        float edgeFade = 1.0 - smoothstep(0.36, 0.50, max(abs(relative.x) / uSize.x, abs(relative.z) / uSize.z));
        vAlpha = depthFade * edgeFade * 0.85;
        vRotation = aSeed * 6.2831853 + uTime * (0.08 + aSeed * 0.16);
        vSeed = aSeed;
      }
    `,
    fragmentShader: `
      varying float vAlpha;
      varying float vRotation;
      varying float vSeed;

      void main() {
        vec2 point = (gl_PointCoord - 0.5) * 2.0;
        float sine = sin(vRotation);
        float cosine = cos(vRotation);
        vec2 p = vec2(cosine * point.x - sine * point.y, sine * point.x + cosine * point.y);

        float angle = atan(p.y, p.x);
        float radius = length(p);
        float fivePetals = cos(5.0 * angle);
        // Ume: rounded petal tips — no sakura notch.
        float outerEdge = 0.31 + 0.105 * fivePetals;
        float blossomShape = 1.0 - smoothstep(outerEdge - 0.035, outerEdge + 0.012, radius);
        if (blossomShape < 0.015) discard;

        vec3 white = vec3(1.00, 0.96, 0.97);
        vec3 pink  = vec3(1.00, 0.68, 0.80);
        vec3 red   = vec3(0.87, 0.20, 0.31);
        vec3 blue  = vec3(0.57, 0.76, 1.00);

        vec3 color = white;
        color = mix(color, pink, smoothstep(0.28, 0.40, vSeed));
        color = mix(color, red,  smoothstep(0.58, 0.70, vSeed) * 0.95);
        color = mix(color, blue, smoothstep(0.88, 0.96, vSeed) * 0.85);

        float centre = 1.0 - smoothstep(0.04, 0.14, radius);
        color = mix(color, vec3(1.00, 0.82, 0.42), centre * 0.88);

        float softLight = 0.92 + 0.08 * smoothstep(-0.5, 0.45, p.y);
        float alpha = blossomShape * vAlpha * softLight;
        if (alpha < 0.02) discard;
        gl_FragColor = vec4(color, alpha);
      }
    `,
  });

  const blossoms = new THREE.Points(geometry, blossomMaterial);
  blossoms.frustumCulled = false;
  blossoms.renderOrder = 2;
  scene.add(blossoms);

  let targetY = 0;
  let cameraY = 0;
  let pointerX = 0;
  let pointerY = 0;
  let frameId = 0;
  const clock = new THREE.Clock();

  function updateScrollTarget() {
    const scrollableHeight = document.documentElement.scrollHeight - window.innerHeight;
    const progress = scrollableHeight > 0
      ? THREE.MathUtils.clamp(window.scrollY / scrollableHeight, 0, 1)
      : 0;
    targetY = -progress * DEPTH;
    uniforms.uProgress.value = progress;
  }

  function onPointerMove(event) {
    if (isMobile) return;
    pointerX = (event.clientX / window.innerWidth - 0.5) * 2;
    pointerY = (event.clientY / window.innerHeight - 0.5) * 2;
  }

  function resize() {
    const width = window.innerWidth;
    const height = window.innerHeight;
    renderer.setSize(width, height, false);
    camera.aspect = width / Math.max(height, 1);
    camera.fov = width < 760 ? 61 : 52;
    camera.updateProjectionMatrix();
    updateScrollTarget();
  }

  function animate() {
    frameId = window.requestAnimationFrame(animate);
    if (document.visibilityState === "hidden") return;

    const delta = Math.min(clock.getDelta(), 0.08);
    if (!reduceMotion) uniforms.uTime.value += delta;

    if (reduceMotion) {
      cameraY = targetY;
    } else {
      cameraY += (targetY - cameraY) * (1.0 - Math.exp(-3.8 * delta));
    }

    camera.position.set(pointerX * 0.48, cameraY - pointerY * 0.22, 14);
    camera.lookAt(pointerX * 0.16, cameraY - 0.9, 0);
    sky.position.copy(camera.position);
    particleUniforms.uCamera.value.copy(camera.position);

    renderer.render(scene, camera);
  }

  window.addEventListener("scroll", updateScrollTarget, { passive: true });
  window.addEventListener("resize", resize, { passive: true });
  window.addEventListener("pointermove", onPointerMove, { passive: true });
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible") clock.getDelta();
  });

  resize();
  cameraY = targetY;
  animate();

  canvas.dataset.sceneReady = "true";

  window.addEventListener("pagehide", () => {
    window.cancelAnimationFrame(frameId);
    window.removeEventListener("scroll", updateScrollTarget);
    window.removeEventListener("resize", resize);
    window.removeEventListener("pointermove", onPointerMove);
    renderer.dispose();
    geometry.dispose();
    blossomMaterial.dispose();
    sky.geometry.dispose();
    sky.material.dispose();
  }, { once: true });
}

initUmeScene();