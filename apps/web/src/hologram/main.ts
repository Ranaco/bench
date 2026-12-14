/**
 * Bench Hologram's page: drawn in the phone app's web view, where the app sends it where your eye is. Bench's own
 * part models stand in a room that's drawn from your eye, so it stays put as your head moves.
 *
 * Two ways it's laid out:
 *   - a window (window.ts): the whole page is one screen, with a room behind the glass;
 *   - a fold (fold.ts): the phone half-folded on a desk, the page over both halves. The lower half is the desk, which
 *     parts stand on, and the upper half looks into a room beyond the fold. Each half is drawn as a screen of its own.
 *
 * What the app sends, over the message port it hands the page (a message 'bench-hologram' with the port):
 *   { t: 'glass', width, height }                      one window, mm;
 *   { t: 'fold', width, top, bottom, angle, topEnd, bottomStart }
 *                                                      the fold: the halves' sizes (mm), the angle between them
 *                                                      (degrees), and where on the page (a share of its height) the
 *                                                      upper half ends and the lower one starts;
 *   { t: 'eye', x, y, z, vx, vy }                      your eye, mm, from the middle of the window (or of the upper
 *                                                      half), x right, y up it, z out of it, and how fast it's
 *                                                      moving across and up (mm/s);
 *   { t: 'lost' }                                      no face in view: the eye stays where it was.
 *
 * Opened in a desktop browser (no app), the pointer stands in for the eye, `?eye=x,y,z` fixes it, `?glass=w,h` says
 * how big the page is (mm), and `?fold=width,top,bottom,angle` lays it out as a fold.
 */
import * as THREE from 'three';
import { CATALOG } from '../builder/catalog';
import type { PartKind, PlacedPart } from '../builder/board';
import { modelProps } from '../three/board/kind3d';
import { place } from '../three/board/place';
import { KIND3D } from '../three/board/registry';
import { MM_PER_UNIT, UNITS_PER_MM } from '../three/board/scale';
import { studioEnvironment } from '../three/stage/studio';
import { EyeFollow } from './follow';
import { eyeOnDesk, foldScreens, type Fold } from './fold';
import { DeskRoom, Room } from './room';
import { NEAREST_EYE, throughGlass, throughScreen, type Eye, type Glass, type Screen, type Vec } from './window';

/** How far an eye is taken to be until one's seen: about arm's length from a phone on a desk (an estimate). */
const RESTING_EYE: Eye = { x: 0, y: 0, z: 350 };
/** A window's room: its depth behind the glass, as a share of the glass's larger side. */
const DEPTH_PER_SIDE = 1.4;
/** A fold's desk: how far it reaches round the fold, mm (it fades into the dark well before its edge). */
const DESK_SIZE = 800;
/**
 * Beyond the fold, the desk fades into the dark over this far, mm. The further back something is, the more any
 * wobble in the eye moves it: kept short so the far floor, which shows it most, is dim.
 */
const DESK_FADE = 110;
/** A CSS pixel, mm: the CSS reference pixel is 1/96 inch. Only for a desktop browser, which can't know its screen. */
const CSS_PX_MM = 25.4 / 96;
const NEAR = 10;
/** Within this of the eye last drawn from, mm, a frame looks the same: it isn't drawn again. */
const SAME_EYE = 0.05;

/**
 * A few of Bench's parts, to stand on the desk until the app is paired with a board: where they are, mm, as on a
 * board (y towards you). Half-folded they're at their true size, laid across the fold.
 */
const SAMPLE: readonly { readonly kind: PartKind; readonly x: number; readonly y: number; readonly rotation?: 0 | 90 | 180 | 270; readonly props?: PlacedPart['props'] }[] = [
  { kind: 'esp32', x: -10, y: 4 },
  { kind: 'servo', x: 20, y: 16 },
  { kind: 'led', x: 20, y: -8 },
  { kind: 'motor', x: 6, y: -52, rotation: 90, props: { model: 'tt', wheel: 'none' } },
];

type Layout = { readonly kind: 'window'; readonly glass: Glass } | { readonly kind: 'fold'; readonly fold: Fold; readonly topEnd: number; readonly bottomStart: number };

const canvas = document.querySelector<HTMLCanvasElement>('#glass');
if (!canvas) throw new Error('The page has no canvas.');

// Low-latency ("desynchronized") where the browser offers it: drawn to the screen without waiting a frame in its
// compositor. Every frame counts when the picture has to keep up with a head.
const context = canvas.getContext('webgl2', { antialias: true, alpha: false, desynchronized: true, powerPreference: 'high-performance' });
if (!context) throw new Error('This browser has no WebGL 2.');
const renderer = new THREE.WebGLRenderer({ canvas, context });
renderer.setClearColor(0x000000, 1);
renderer.toneMapping = THREE.NeutralToneMapping;
// At most 2 screen pixels to a CSS pixel, as Bench's own 3D: the phone's graphics chip also runs the face tracker.
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFShadowMap;
// Nothing in the room moves, so its shadows are drawn once (again when it changes), not every frame.
renderer.shadowMap.autoUpdate = false;

/** Whether the next frame has to be drawn whatever the eye does. */
let stale = true;

const scene = new THREE.Scene();
scene.environment = studioEnvironment(renderer).texture;

const sun = new THREE.DirectionalLight('#ffffff', 1.6);
sun.castShadow = true;
sun.shadow.mapSize.set(2048, 2048);
sun.shadow.bias = -0.0004;
sun.shadow.normalBias = 0.4;
scene.add(sun, sun.target);

/** Half-folded, the desk beyond the fold fades into the dark: set each frame by how far the fold is from the eye. */
const fog = new THREE.Fog(0x000000, 1000, 2000);
const windowRoom = new Room({ width: 60, height: 80 }, 100);
const deskRoom = new DeskRoom();
scene.add(windowRoom.group, deskRoom.group);

/** The parts, in drawing units (as the board has them), scaled onto the floor. */
const parts = new THREE.Group();
const table = new THREE.Group();
table.add(parts);
scene.add(table);

/** A camera for each screen drawn: at the eye, square to its screen, its projection set each frame. */
const cameras = [new THREE.Camera(), new THREE.Camera()];

const params = new URLSearchParams(location.search);
const numbers = (name: string) => params.get(name)?.split(',').map(Number);
const eyeAsked = numbers('eye');
const fixed: Eye | undefined = eyeAsked?.length === 3 && eyeAsked.every(Number.isFinite) ? { x: eyeAsked[0], y: eyeAsked[1], z: eyeAsked[2] } : undefined;
const glassAsked = numbers('glass');
const foldAsked = numbers('fold');

let layout: Layout = { kind: 'window', glass: { width: 60, height: 80 } };
let fromApp = false;

/**
 * Stands the parts on the floor: as big as fits in `width` × `depth` × `height` (never bigger than `most` times
 * their true size), their middle at z = `middleZ`.
 */
function fitTable(width: number, depth: number, height: number, floor: number, middleZ: number, most = Infinity): void {
  table.scale.setScalar(1);
  table.position.set(0, 0, 0);
  table.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(parts);
  if (box.isEmpty()) return;
  const size = box.getSize(new THREE.Vector3());
  const middle = box.getCenter(new THREE.Vector3());
  const scale = Math.min(width / size.x, depth / size.z, height / size.y, most);
  table.scale.setScalar(scale);
  table.position.set(-middle.x * scale, floor - box.min.y * scale, middleZ - middle.z * scale);
}

/** The sun from above and in front of `middle`, its shadow box round a room `size` across. */
function aimSun(middle: Vec, size: number): void {
  sun.position.set(middle[0] + size * 0.3, middle[1] + size * 1.5, middle[2] + size * 0.6);
  sun.target.position.set(...middle);
  const reach = size * 1.5;
  Object.assign(sun.shadow.camera, { left: -reach, right: reach, top: reach, bottom: -reach, near: 1, far: reach * 5 });
  sun.shadow.camera.updateProjectionMatrix();
}

/** Lays the room and the parts out for the layout, and lights them. */
function arrange(): void {
  if (layout.kind === 'window') {
    const { glass } = layout;
    const depth = Math.max(glass.width, glass.height) * DEPTH_PER_SIDE;
    windowRoom.fit(glass, depth);
    fitTable(glass.width * 0.8, depth * 0.8, glass.height * 0.8, -glass.height / 2, -depth / 2);
    aimSun([0, -glass.height / 2, -depth / 2], Math.max(glass.width, depth, glass.height));
  } else {
    const { fold } = layout;
    deskRoom.fit(DESK_SIZE);
    // At their true size (smaller only if they don't fit), across the fold: the near half on the lower screen, the
    // far half and everything tall reaching into the upper one.
    // (Kept off the sides: a part that crosses the screen's edge as you move gives the trick away.)
    fitTable(fold.width * 0.75, fold.bottom * 2, fold.top, 0, 0, 1);
    aimSun([0, 0, 0], Math.max(fold.width, fold.bottom, fold.top) * 1.5);
  }
  windowRoom.group.visible = layout.kind === 'window';
  deskRoom.group.visible = layout.kind === 'fold';
  scene.fog = layout.kind === 'fold' ? fog : null;
  renderer.shadowMap.needsUpdate = true;
  stale = true;
}

async function standSample(): Promise<void> {
  const placed = SAMPLE.map(({ kind, x, y, rotation, props }, n): PlacedPart => {
    const label = `${kind}${String(n + 1)}`;
    return { id: label, kind, label, x: x * UNITS_PER_MM, y: y * UNITS_PER_MM, rotation: rotation ?? 0, props: { ...CATALOG[kind].defaults, ...props } };
  });
  await Promise.all(placed.map((part) => KIND3D[part.kind]?.preload?.(modelProps(part)) ?? Promise.resolve()));
  for (const part of placed) {
    const kind = KIND3D[part.kind];
    const model = kind?.build(modelProps(part));
    if (!kind || !model) continue;
    const { group } = place(part, kind, model);
    group.traverse((object) => {
      if (object instanceof THREE.Mesh) object.castShadow = true;
    });
    parts.add(group);
  }
  // Drawing units in, millimetres out.
  parts.scale.setScalar(MM_PER_UNIT);
  arrange();
}

/** The layout without the fold's angle: what the room is laid out by. */
const shapeOf = (of: Layout) => JSON.stringify(of.kind === 'fold' ? { ...of, fold: { ...of.fold, angle: 0 } } : of);

function setLayout(next: Layout): void {
  const reshaped = shapeOf(next) !== shapeOf(layout);
  layout = next;
  // A fold opening or closing moves only the upper screen: the room on the desk stays as it is.
  if (reshaped) arrange();
  stale = true;
}

function resize(): void {
  renderer.setSize(innerWidth, innerHeight, false);
  stale = true;
  if (fromApp) return;
  if (foldAsked?.length === 4 && foldAsked.every((n) => n > 0)) {
    const [width, top, bottom, angle] = foldAsked;
    setLayout({ kind: 'fold', fold: { width, top, bottom, angle }, topEnd: top / (top + bottom), bottomStart: top / (top + bottom) });
  } else {
    const glass = glassAsked?.length === 2 && glassAsked.every((n) => n > 0) ? { width: glassAsked[0], height: glassAsked[1] } : { width: innerWidth * CSS_PX_MM, height: innerHeight * CSS_PX_MM };
    setLayout({ kind: 'window', glass });
  }
}
window.addEventListener('resize', resize);
resize();

// Where the eye is: from the app when it's there; else the pointer, or the address.
const follow = new EyeFollow();
window.addEventListener('pointermove', (event) => {
  if (fromApp || fixed) return;
  // Across the page is a head moved 30 cm side to side, and 20 cm up and down.
  const x = (event.clientX / innerWidth - 0.5) * 300;
  const y = (0.5 - event.clientY / innerHeight) * 200;
  follow.push({ x, y, z: RESTING_EYE.z }, performance.now());
});

type FromApp =
  | { t: 'glass'; width: number; height: number }
  | { t: 'fold'; width: number; top: number; bottom: number; angle: number; topEnd: number; bottomStart: number }
  | { t: 'eye'; x: number; y: number; z: number; vx?: number; vy?: number }
  | { t: 'lost' };

window.addEventListener('message', (event: MessageEvent) => {
  if (event.data !== 'bench-hologram' || event.ports.length === 0) return;
  const port = event.ports[0];
  fromApp = true;
  port.onmessage = (message: MessageEvent<string>) => {
    const said = JSON.parse(message.data) as FromApp;
    if (said.t === 'glass') setLayout({ kind: 'window', glass: { width: said.width, height: said.height } });
    else if (said.t === 'fold') setLayout({ kind: 'fold', fold: { width: said.width, top: said.top, bottom: said.bottom, angle: said.angle }, topEnd: said.topEnd, bottomStart: said.bottomStart });
    else if (said.t === 'eye') follow.push({ x: said.x, y: said.y, z: said.z }, performance.now(), { x: said.vx ?? 0, y: said.vy ?? 0 });
    else follow.reset();
  };
  port.postMessage(JSON.stringify({ t: 'ready' }));
});

const axes = new THREE.Matrix4();
const [right, up, back] = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];

/** Points a camera at a screen from the eye. False if the eye's behind the screen. */
function aim(camera: THREE.Camera, screen: Screen, eye: Vec, far: number): boolean {
  const view = throughScreen(screen, eye, NEAR, far);
  if (!view) return false;
  camera.position.set(...eye);
  camera.quaternion.setFromRotationMatrix(axes.makeBasis(right.set(...view.right), up.set(...view.up), back.set(...view.back)));
  camera.updateMatrixWorld();
  const f = view.frustum;
  camera.projectionMatrix.makePerspective(f.left, f.right, f.top, f.bottom, f.near, f.far);
  camera.projectionMatrixInverse.copy(camera.projectionMatrix).invert();
  return true;
}

/** Draws `camera`'s view into a band of the page, CSS pixels down from its top. */
function drawBand(camera: THREE.Camera, from: number, to: number): void {
  const bottom = innerHeight - to;
  renderer.setViewport(0, bottom, innerWidth, to - from);
  renderer.setScissor(0, bottom, innerWidth, to - from);
  renderer.render(scene, camera);
}

let lastEye: Eye = RESTING_EYE;
function frame(): void {
  requestAnimationFrame(frame);
  const eye = fixed ?? follow.at(performance.now()) ?? lastEye;
  const moved = Math.abs(eye.x - lastEye.x) > SAME_EYE || Math.abs(eye.y - lastEye.y) > SAME_EYE || Math.abs(eye.z - lastEye.z) > SAME_EYE;
  if (!moved && !stale) return;
  stale = false;
  lastEye = eye;
  const z = Math.max(eye.z, NEAREST_EYE);
  if (layout.kind === 'window') {
    const { glass } = layout;
    const f = throughGlass(glass, eye, NEAR, z + Math.max(glass.width, glass.height) * DEPTH_PER_SIDE * 3);
    const camera = cameras[0];
    camera.position.set(eye.x, eye.y, z);
    camera.quaternion.identity();
    camera.updateMatrixWorld();
    camera.projectionMatrix.makePerspective(f.left, f.right, f.top, f.bottom, f.near, f.far);
    camera.projectionMatrixInverse.copy(camera.projectionMatrix).invert();
    renderer.setScissorTest(false);
    renderer.setViewport(0, 0, innerWidth, innerHeight);
    renderer.render(scene, camera);
    return;
  }
  const { fold, topEnd, bottomStart } = layout;
  const screens = foldScreens(fold);
  const onDesk = eyeOnDesk(fold, { ...eye, z });
  const far = z + DESK_SIZE * 2;
  // The desk fades from the fold back.
  fog.near = Math.hypot(...onDesk);
  fog.far = fog.near + DESK_FADE;
  renderer.setScissorTest(false);
  renderer.clear();
  renderer.setScissorTest(true);
  if (aim(cameras[0], screens.top, onDesk, far)) drawBand(cameras[0], 0, topEnd * innerHeight);
  if (aim(cameras[1], screens.bottom, onDesk, far)) drawBand(cameras[1], bottomStart * innerHeight, innerHeight);
}

void standSample().then(() => {
  document.body.dataset.ready = 'true';
});
requestAnimationFrame(frame);
