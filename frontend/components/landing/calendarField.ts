import {
  Color,
  InstancedMesh,
  Object3D,
  PerspectiveCamera,
  PlaneGeometry,
  Scene,
  ShaderMaterial,
  Timer,
  WebGLRenderer
} from 'three';

const COLS = 44;
const ROWS = 30;
/** Where the reduced-motion still is taken: a moment with several slots lit. */
const STILL_TIME = 12;

// Everything moves on the GPU: one draw call, no per-cell work in JavaScript.
const vertexShader = /* glsl */ `
  uniform float uTime;
  varying vec2 vUv;
  varying float vLit;
  varying float vDepth;

  float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }

  void main() {
    vUv = uv;
    vec2 cell = instanceMatrix[3].xz;
    float seed = hash(floor(cell));

    // About one cell in six is a "scheduled slot" that fades in, holds, and fades out.
    float phase = fract(uTime / 14.0 + seed * 7.0);
    vLit = step(0.84, hash(floor(cell) + 9.0)) * smoothstep(0.0, 0.12, phase) * (1.0 - smoothstep(0.5, 0.68, phase));

    vec4 world = instanceMatrix * vec4(position, 1.0);
    world.y += sin(cell.x * 0.32 + uTime * 0.45) * 0.28 + sin(cell.y * 0.38 - uTime * 0.35) * 0.28 + vLit * 0.35;

    vec4 view = modelViewMatrix * world;
    vDepth = -view.z;
    gl_Position = projectionMatrix * view;
  }
`;

const fragmentShader = /* glsl */ `
  uniform vec3 uColor;
  varying vec2 vUv;
  varying float vLit;
  varying float vDepth;

  void main() {
    // Rounded square with a thin outline, like a day on the calendar.
    vec2 q = abs(vUv - 0.5) - 0.32;
    float d = length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - 0.14;
    float aa = fwidth(d);
    float fill = 1.0 - smoothstep(-aa, aa, d);
    float line = fill * smoothstep(-0.03 - aa, -0.03 + aa, d);

    float alpha = fill * mix(0.04, 0.5, vLit) + line * 0.22;
    gl_FragColor = vec4(uColor, alpha * (1.0 - smoothstep(14.0, 34.0, vDepth)));
    #include <colorspace_fragment>
  }
`;

/**
 * Draws a slowly rolling field of calendar cells into `canvas`; some light up
 * like scheduled slots. Returns a cleanup function. Throws if WebGL is missing.
 */
export function startCalendarField(canvas: HTMLCanvasElement, still: boolean): () => void {
  const renderer = new WebGLRenderer({canvas, alpha: true, antialias: true, powerPreference: 'low-power'});
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));

  const scene = new Scene();
  const camera = new PerspectiveCamera(42, 1, 0.1, 60);
  camera.position.set(0, 7, 12);
  camera.lookAt(0, 0, -3);

  const geometry = new PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
  const material = new ShaderMaterial({
    vertexShader,
    fragmentShader,
    uniforms: {uTime: {value: STILL_TIME}, uColor: {value: new Color()}},
    transparent: true,
    depthWrite: false
  });
  const cells = new InstancedMesh(geometry, material, COLS * ROWS);
  // The shader moves cells, so the bounds three.js would cull against are wrong.
  cells.frustumCulled = false;
  const cell = new Object3D();
  for (let i = 0; i < cells.count; i++) {
    cell.position.set(((i % COLS) - (COLS - 1) / 2) * 1.12, 0, 9 - Math.floor(i / COLS) * 1.12);
    cell.updateMatrix();
    cells.setMatrixAt(i, cell.matrix);
  }
  scene.add(cells);

  const draw = () => renderer.render(scene, camera);

  const readColor = () => {
    material.uniforms.uColor.value.set(getComputedStyle(canvas).getPropertyValue('--primary').trim());
    draw();
  };
  readColor();
  const themeObserver = new MutationObserver(readColor);
  themeObserver.observe(document.documentElement, {attributeFilter: ['class']});

  const resizeObserver = new ResizeObserver(() => {
    const {clientWidth, clientHeight} = canvas;
    if (!clientWidth || !clientHeight) return;
    renderer.setSize(clientWidth, clientHeight, false);
    camera.aspect = clientWidth / clientHeight;
    camera.updateProjectionMatrix();
    draw();
  });
  resizeObserver.observe(canvas);

  const timer = new Timer();
  timer.connect(document);
  let elapsed = STILL_TIME;
  // Only animate while the hero is on screen.
  const visibility = new IntersectionObserver(([entry]) => {
    timer.reset();
    renderer.setAnimationLoop(
      still || !entry.isIntersecting
        ? null
        : () => {
            timer.update();
            elapsed += timer.getDelta();
            material.uniforms.uTime.value = elapsed;
            draw();
          }
    );
  });
  visibility.observe(canvas);

  return () => {
    themeObserver.disconnect();
    resizeObserver.disconnect();
    visibility.disconnect();
    renderer.setAnimationLoop(null);
    timer.dispose();
    cells.dispose();
    geometry.dispose();
    material.dispose();
    renderer.dispose();
  };
}
