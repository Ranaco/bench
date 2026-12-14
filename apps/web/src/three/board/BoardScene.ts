import * as THREE from 'three';
import type { PinRef, PlacedPart, WireDoc } from '../../builder/board';
import { CATALOG, pinAt, rotate } from '../../builder/catalog';
import { cameraFrame, FOV, type Pose, type Size } from '../../builder/homography';
import type { Lens } from '../../builder/lens';
import { DEFAULT_LIGHT, towardsSun, type Light } from '../../builder/light';
import { pinFacing } from '../../builder/route';
import type { Drawn, ModelBox, Picked } from '../../builder/tilt';
import { flowSpeed } from '../../flow';
import { HEAT_COLD_LINE, heatStep } from '../../heat/palette';
import type { BoardSnapshot } from '../../sim';
import type { BoardHeat } from '../../sim/heat';
import { isInside, outsideBox, type Model3d } from '../core/model';
import { reducedMotion } from '../stage/tween';
import { studioEnvironment } from '../stage/studio';
import { HeatLook, wireColour, type Picking } from './heatLook';
import { XRAY_WIRE, XrayLook } from './xrayLook';
import { modelProps, type Kind3d } from './kind3d';
import { pieceSteps } from './pieceSteps';
import { insideUnder } from './through';
import { isLight, isOverlay, isTwoSided, KindBatch, piecesOf } from './kindBatch';
import { keepAboveTable, pinDirectionsInWorld, pinsInWorld, place, poseOf, setPose, stemSegments, stemsOf, turnTowards, type Pose3d, type Stem } from './place';
import { boardTop } from '../../layout/boards';
import { isOver, type CircuitBoardDoc } from '../../layout/doc';
import { footprintOf } from '../../layout/footprints';
import { disposeSlab, lyingFlat, metalOf, ownFinish, placeSlab, samePainting, slabFor } from './slabs';
import { KIND3D, NO_MODEL_NEEDED } from './registry';
import { MM_PER_UNIT, UNITS_PER_MM } from './scale';
import { putOn, takeOff, type Worn } from './wear';
import { tableRoute, type TableEnd } from '../../builder/tableRoute';
import type { Point } from '../../geometry';
import { cablesOf, PLUG } from '../../kinds/usb/cable';
import { isCable } from '../../kinds/usb/plug';
import { CORE_RADIUS, dotsAlong, HOLE, LYING, onFloor, roundedCurve, tubePoints, tubeThrough, WIRE_COLOURS, WIRE_RADIUS, wireColours, WireLayout, wirePoints, type Ground, type Tube } from './wires3d';

/** The arc-reactor blue every glow in the 3D view is drawn in. */
export const GLOW = '#64d2ff';
/** What glows while the board's looked at for heat: white. The blue is a colour of that scale. */
const HEAT_GLOW = '#ffffff';
/** A lead's colour, for the stems. */
const STEM = '#b8bcc2';
/** How long the parts take to rise out of the table when the board first tilts, ms. */
const RISE_MS = 900;
/** Above the tallest part, in drawing units: where the rising scan line stops. */
const RISE_TOP = 240;
/** How strongly a selected part's model glows: enough to pick it out, not so much that its detail goes. */
const SELECTED_GLOW = 0.14;
/** …and one under the pointer: a hint of what a press would take hold of. */
const HOVER_GLOW = 0.07;
/** Lights a circuit board's slab as a selected part's model is lit, or puts it out (its own finish: kept for after a lens). */
function glowSlab(mesh: THREE.Mesh, on: boolean): void {
  for (const material of ownFinish(mesh)) {
    if (!(material instanceof THREE.MeshStandardMaterial)) continue;
    material.emissive.set(GLOW);
    material.emissiveIntensity = on ? SELECTED_GLOW : 0;
  }
}
/**
 * How far a held part's model is lifted, drawing units: off the table, well up, its legs showing; over a circuit
 * board, just clear of its top, so it's seen right over the holes it goes into (held higher, seen from an angle, it
 * looks to be over holes a few along).
 */
const heldLift = (part: PlacedPart) => (part.onBoard === undefined ? LIFT : HELD_OVER_BOARD * UNITS_PER_MM);
/** How far a part held over a circuit board is lifted off its top, mm. */
const HELD_OVER_BOARD = 2;
/** How far above a circuit board's top a part over it, but not in its holes, stands, mm. */
const LOOSE_ABOVE = 4;
/** How far a held part's model lifts off the table, drawing units: pulled up out of the board, its legs showing. */
const LIFT = 18;
/** How quickly a model glides to where its part now is, ms: about two thirds of the way in this long. */
const GLIDE_MS = 45;
/** The smallest a working piece is to point at, in screen pixels from its middle: a motor's shaft is 1.5 mm across. */
const ACTUATOR_REACH = 10;
/**
 * Half the least a model is across to be pointed at easily, in pixels. One drawn narrower than twice this (a resistor
 * at any zoom, most parts from far off) counts from far enough round it to be that wide.
 */
const MODEL_REACH = 8;
/** The camera's distance at which the raise handle is drawn its own size: about 30 pixels tall at 100%. */
const HANDLE_AT = 1400;
/** The "no model yet" label's size on the table, drawing units. */
const LABEL = { width: 120, height: 15 };
/** Current's dots along a wire: as far apart as on the 2D board, drawing units, and how big. */
const DOT_SPACING = 18;
const DOT_RADIUS = WIRE_RADIUS * 1.25;
/** Where wires join at a tap: a blob of solder, drawn. */
const BLOB_RADIUS = WIRE_RADIUS * 1.6;
/** A pin's point, where wires join: how big it's drawn, drawing units, and how near the pointer must come, in pixels. */
const PAD_RADIUS = WIRE_RADIUS * 0.9;
const PAD_REACH = 9;
/** …and how near when it's over a model: right on the point, so the model round it can still be taken hold of. */
const PAD_ON_MODEL = 5;
/**
 * A pin's point never reaches further than this share of the way across its own part's pins (the box round them all,
 * corner to corner, as they're drawn). Zoomed far out, a small part's two pins are a few pixels apart: without it
 * their points would cover the whole part between them, and a press meant to pick the part up would start a wire. A
 * board with rows of pins is far wider than its pins are apart, so this never comes into it there. It's the same
 * for every pin of a part: the middle one of three in a row reaches as far as the two at the ends.
 */
const PAD_SHARE = 1 / 3;
/**
 * …but always at least this far, in pixels: two pins that are drawn on the same spot (a TT motor's terminals, one above
 * the other, seen from straight above) leave no way across to take a share of. The upper of two such is the one
 * pointed at: it's the one that can be seen.
 */
const PAD_LEAST = 2;
/**
 * How near the pointer must come to a wire to point at it, in pixels: on the wire as it's drawn, or within this of its
 * middle where it's drawn thinner than that (far off, a wire is under a pixel across). No wider: a drag that starts
 * beside a wire is meant for the table, and turns the view.
 */
const WIRE_REACH = 3;
/** How near a meter's lead has to be held to a pin's point or a wire to be on it, px: the 2D board's own reach for one. */
const LEAD_REACH = 24;
/** How strongly a selected wire glows. */
const WIRE_GLOW = 0.55;
/** How dark the shadows on the table are: enough to show where a part stands, not so dark they hide the board. */
const SHADOW_OPACITY = 0.32;

/** One part standing on the table: its model, or the marker saying it has none yet. */
interface Entry {
  part: PlacedPart;
  /** What it was built from: rebuilt when this changes (another size, another kind of motor). */
  readonly build: string;
  readonly group: THREE.Group;
  readonly kind: Kind3d | undefined;
  readonly model: Model3d | undefined;
  stems: readonly Stem[];
  readonly glow: readonly THREE.MeshStandardMaterial[];
  /** Every mesh of its model: what wears another finish under a lens. */
  readonly meshes: readonly THREE.Mesh[];
  /** Under a lens: what its model wears in place of its own finishes (wear.ts). */
  worn?: Worn;
  /** Where its model is drawn now, and where it's gliding to (the same object once it's there). */
  shown: Pose3d;
  target: Pose3d;
  /** The top of its model above its group's origin, drawing units: where the raise handle stands. Higher, taken apart. */
  top: number;
  /** Its top as it stands put together. */
  readonly closedTop: number;
  /** Its model's pins in the world, and which way each points, wherever it's drawn now; and the box round it. */
  pins: ReadonlyMap<string, THREE.Vector3>;
  dirs: ReadonlyMap<string, THREE.Vector3>;
  box: THREE.Box3;
  /**
   * Where it's drawn while it's just standing there: with every other resting part of its kind, in one go
   * (kindBatch.ts). Undefined for a marker, or a model that can't be drawn that way.
   */
  readonly batch?: { readonly of: KindBatch; readonly key: string; readonly place: number; readonly pieces: readonly THREE.Mesh[] };
  /** True while it's drawn there, and its own model isn't in the scene. */
  resting: boolean;
}

/**
 * One wire in 3D: the path it's drawn along, the tube round it, and what both were worked out from. A board's wires
 * are drawn as one mesh between them (thousands of separate ones are what slows a big board down), all but the few
 * that are changing from frame to frame.
 */
interface Wire3d {
  /**
   * What its ends and route were worked out from: each end's part as it stood, and its model's pins where they were
   * (a new list each time the model moves), and its bends. While none of those has changed, neither have they.
   */
  from: readonly unknown[];
  a: WireEndHere;
  b: WireEndHere;
  route: readonly Point[];
  /** Where it lies: its route, moved over wherever that would have it lying on a wire laid before it. */
  lying: readonly Point[];
  /** How far along each run of where it lies it hops over a wire laid before it. */
  hops: readonly (readonly number[])[];
  curve: THREE.Curve<THREE.Vector3>;
  length: number;
  /** The points its tube passes through: for pointing at it. */
  points: THREE.Vector3[];
  tube: Tube;
  box: THREE.Box3;
  /** True from when its path changes until it's been drawn again. */
  changed: boolean;
  /**
   * Where it is in the settled wires' mesh, while it's one of them: its triangles (from which corner, and how many)
   * and its points (the first, and how many), which hold its colour.
   */
  settled?: { readonly from: number; readonly corners: number; readonly first: number; readonly points: number };
  /**
   * Its own mesh, while it's changing (an end of it is on a part being moved): undefined once it's settled, and drawn
   * in the one mesh with every other settled wire.
   */
  own: THREE.Mesh<THREE.BufferGeometry, THREE.MeshStandardMaterial | THREE.MeshMatcapMaterial | THREE.MeshBasicMaterial> | undefined;
  /** Drawn once more, glowing, while it's selected. */
  glow: THREE.Mesh<THREE.BufferGeometry, THREE.MeshStandardMaterial> | undefined;
}

/** Where a wire meets one of its ends: along the table, and the lead up from the table to the pin (from the pin out). */
interface WireEndHere {
  readonly table: TableEnd;
  readonly lead: readonly THREE.Vector3[];
  /** A breadboard's contact between the pin and the hole the wire's in, when it's in one. */
  readonly contact?: readonly [THREE.Vector3, THREE.Vector3];
}

/** How far a wire comes straight off a pin it meets in the air (a motor's terminal) before it bends down, drawing units. */
const OFF_PIN = 6;

/** How the parts are being handled: picked out, pointed at, held up while dragged. */
export interface Handling {
  readonly selected: ReadonlySet<string>;
  readonly hovered: string | undefined;
  readonly held: ReadonlySet<string>;
  /** The part with the handle above it that raises and lowers it: the one selected. */
  readonly lifter: string | undefined;
  /** The wires selected: they glow. */
  readonly selectedWires: ReadonlySet<string>;
  /** With the 2D drawing traced under the models: stems from every model pin down to its pin on the table. */
  readonly stems: boolean;
  /** The parts whose pins show as points a wire can start from or end on: all of them, while a wire is being drawn. */
  readonly pads: ReadonlySet<string> | 'all';
  /** A wire being drawn: from this pin to that one, or to where the pointer is on the table. */
  readonly draft:
    | {
        /** Where it starts: a pin, or (a hole in a circuit board's top) a spot, drawing units, `up` above the table. */
        readonly from: PinRef | undefined;
        readonly fromSpot?: { readonly x: number; readonly y: number; readonly up: number };
        /** Where it would land: a pin, or a hole's spot; else the pointer, on the table. */
        readonly to: PinRef | undefined;
        readonly toSpot?: { readonly x: number; readonly y: number; readonly up: number };
        readonly at: Point;
      }
    | undefined;
}

/** A pin of a part's model, where a wire joins it. */
interface Pad {
  readonly part: string;
  readonly pin: string;
  readonly at: THREE.Vector3;
}

const buildOf = (part: PlacedPart, kind: Kind3d | undefined) => (kind ? kind.key(modelProps(part)) : 'none');
const samePlace = (a: PlacedPart, b: PlacedPart) => a.x === b.x && a.y === b.y && a.rotation === b.rotation && a.raised === b.raised;
const samePose = (a: Pose3d, b: Pose3d) => a.x === b.x && a.y === b.y && a.angle === b.angle && a.lift === b.lift;
/** An angle brought within half a turn of zero, so a model turns the short way. */
const wrap = (angle: number) => angle - 2 * Math.PI * Math.round(angle / (2 * Math.PI));

/**
 * The 3D parts over the tilted board (docs/3d.md): a see-through WebGL canvas the size of the board's, drawn only
 * when something changes. It holds no camera of its own: `setView` takes the pose the board is tilted by, so the two
 * always agree. No React here: the layer is told what changed and redraws.
 */
export class BoardScene {
  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene = new THREE.Scene();
  private readonly camera = new THREE.PerspectiveCamera(FOV, 1, 1, 10000);
  private readonly environment: THREE.WebGLRenderTarget;
  private readonly entries = new Map<string, Entry>();
  private readonly owner = new Map<THREE.Object3D, Entry>();
  private readonly stems: THREE.LineSegments;
  private readonly lit: THREE.LineSegments;
  private readonly markerLabel: THREE.CanvasTexture;
  /** The table: nothing below it is drawn (the ends of leads that go into it). */
  private readonly table = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
  /** The scan line the parts rise through as the board first tilts. */
  private readonly rise = new THREE.Plane(new THREE.Vector3(0, -1, 0), RISE_TOP);
  private size: Size = { width: 1, height: 1 };
  private selected: ReadonlySet<string> = new Set();
  private readings: BoardSnapshot | undefined;
  private rising = 0;
  private gliding = 0;
  private drawn = 0;
  private calls = 0;
  private triangles = 0;
  /**
   * Whether anything that casts a shadow has moved, come or gone since the shadows were last drawn. They're drawn
   * again only then: turning the view, current's dots and a glow change none of them, and drawing them is half
   * of every frame.
   */
  private shadowsStale = true;
  /** Drawn beside the parts: a car's wheels. */
  private extras: THREE.Object3D | undefined;
  /** The circuit boards on the table, and each one's slab: what parts on them stand on, and wires lie over. */
  private circuitBoards: readonly CircuitBoardDoc[] = [];
  private readonly slabs = new Map<string, { readonly doc: CircuitBoardDoc; readonly mesh: THREE.Mesh }>();
  /** Whether a wire's ends or route may have changed since the wires were last laid out (see `rewire`). */
  private wiresStale = true;
  private readonly handle = raiseHandle();
  private handleFor: string | undefined;
  private handleScale = 1;
  /**
   * The part in focus (docs/3d.md §12), if one is: it's drawn from its own model, without the glow of a picked part,
   * and it's the one part that comes apart, where it stands. `apart` is how far (0 together, 1 apart), and `marks`
   * which of its pieces are hidden, pointed at and picked.
   */
  private focus: string | undefined;
  private apart = 0;
  /**
   * The box round all of the focused part's model while it's bigger than its outside: taken apart (its pieces where
   * they've risen to), or with something of its own out beside it (`extended`: a capacitor's foil unrolled, a
   * transistor's chip sketched in layers).
   */
  private openBox: THREE.Box3 | undefined;
  private extended = false;
  private marks: { hidden: ReadonlySet<string>; hovered: string | undefined; selected: string | undefined } = { hidden: new Set(), hovered: undefined, selected: undefined };
  private handling: Handling = {
    selected: new Set(),
    hovered: undefined,
    held: new Set(),
    lifter: undefined,
    selectedWires: new Set(),
    stems: false,
    pads: new Set(),
    draft: undefined,
  };
  /** Every pin of every model, where a wire joins it: all can be pointed at, whether or not they're drawn. */
  private pads: Pad[] = [];
  private padDots: THREE.InstancedMesh;
  /** A wire being drawn: a straight glowing line until it's let go. */
  private readonly draftLine: THREE.Line;
  /** Every part on the board (ground symbols and taps too, which have no model), and its wires. */
  private partsById = new Map<string, PlacedPart>();
  private wires: readonly WireDoc[] = [];
  /** Every wire as given, a USB-C cable's three too (`wires` leaves those out: the cable is drawn instead). */
  private wiresIn: readonly WireDoc[] = [];
  /** Each USB-C cable and its plug (recable), in a plain dark finish: a stand-in. */
  private readonly cableLayer = new THREE.Group();
  private readonly cableFinish = materialOf('#2c2c30', 0, 0.6);
  /** Where each wire lies, kept from one layout to the next. */
  private readonly layout = new WireLayout();
  private colours = new Map<string, string>();
  private readonly wireLayer = new THREE.Group();
  /**
   * The wires' tubes, and the dots riding them: out of sight while the wires are stepped aside (setWiresAside). The
   * wire being drawn and the pins' points stay, in the wire layer beside them; so do the wires made since.
   */
  private readonly tubes = new THREE.Group();
  /** While the wires are stepped aside: the ones that are (those there when they were), each out of sight. */
  private aside: ReadonlySet<string> | undefined;
  private readonly wire3d = new Map<string, Wire3d>();
  /** Each wire's route along the table, end to end: for its bend handles. */
  private readonly routes = new Map<string, readonly Point[]>();
  /** Every settled wire, as one mesh, each in its own colour. */
  private readonly settled: THREE.Mesh<THREE.BufferGeometry, THREE.Material>;
  /** The settled wires' own finish, and the solder's: what they wear unless the board's looked at for heat. */
  private readonly settledFinish = new THREE.MeshStandardMaterial({ vertexColors: true, metalness: 0, roughness: 0.45 });
  private readonly solderFinish = materialOf('#c9cdd1', 1, 0.35);
  /** How the board is looked at (setLens). */
  private lens: Lens = 'normal';
  /** The heat lens's finishes, once it's first been looked through; and the x-ray lens's. */
  private heatLook: HeatLook | undefined;
  private xrayLook: XrayLook | undefined;
  /** The heat the models and wires were last coloured for. */
  private heatSeen: BoardHeat | undefined;
  /** Under the heat lens, the step of the scale each wire is drawn at (none: cold). */
  private readonly wireSteps = new Map<string, number>();
  /** Whether a wire has joined or left the settled ones, or changed colour, since their mesh was last made. */
  private settledStale = false;
  /** A breadboard's contact under each pin a wire meets beside its part: a faint line from the pin to the wire's end. */
  private readonly contacts: THREE.LineSegments;
  private readonly blobs: THREE.InstancedMesh;
  private dots: THREE.InstancedMesh;
  private readonly sun: THREE.DirectionalLight;
  /** Takes only shadows, so the board shows through it everywhere else. */
  private readonly catcher: THREE.Mesh<THREE.PlaneGeometry, THREE.ShadowMaterial>;
  private light: Light = DEFAULT_LIGHT;
  /** The resting parts of each kind, drawn together, by kind and settings. */
  private readonly batches = new Map<string, KindBatch>();
  private readonly batchLayer = new THREE.Group();
  /** Reused outsides being fetched, by kind and settings, or that couldn't be: those parts show a marker instead. */
  private readonly fetching = new Map<string, 'loading' | 'failed'>();
  private disposed = false;

  /** `redraw` asks for a frame: models gliding into place ask for one each step. */
  constructor(
    private readonly canvas: HTMLCanvasElement,
    private readonly redraw: () => void,
  ) {
    this.renderer = new THREE.WebGLRenderer({ canvas, alpha: true, antialias: true });
    this.renderer.setClearColor(0x000000, 0);
    this.renderer.toneMapping = THREE.NeutralToneMapping;
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.info.autoReset = false;
    this.renderer.clippingPlanes = [this.table];
    this.environment = studioEnvironment(this.renderer);
    this.scene.environment = this.environment.texture;
    // The sun, where the light dial puts it, casting shadows onto the table.
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.renderer.shadowMap.autoUpdate = false;
    this.sun = new THREE.DirectionalLight('#ffffff', DEFAULT_LIGHT.intensity);
    this.sun.castShadow = true;
    this.sun.shadow.mapSize.set(2048, 2048);
    this.sun.shadow.bias = -0.0004;
    this.sun.shadow.normalBias = 0.6;
    this.scene.add(this.sun, this.sun.target);
    this.catcher = new THREE.Mesh(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), new THREE.ShadowMaterial({ opacity: SHADOW_OPACITY }));
    this.catcher.receiveShadow = true;
    this.catcher.position.y = 0.02;
    this.scene.add(this.catcher);

    this.contacts = new THREE.LineSegments(new THREE.BufferGeometry(), new THREE.LineBasicMaterial({ color: GLOW, transparent: true, opacity: 0.5 }));
    this.blobs = new THREE.InstancedMesh(new THREE.SphereGeometry(BLOB_RADIUS, 16, 10), this.solderFinish, 64);
    this.blobs.count = 0;
    this.blobs.castShadow = true;
    this.dots = dotMesh(256);
    this.padDots = padMesh(256);
    this.draftLine = new THREE.Line(new THREE.BufferGeometry(), new THREE.LineBasicMaterial({ color: GLOW, depthTest: false }));
    this.draftLine.renderOrder = 9;
    this.draftLine.frustumCulled = false;
    this.settled = new THREE.Mesh(new THREE.BufferGeometry(), this.settledFinish);
    this.settled.castShadow = true;
    this.settled.receiveShadow = true;
    this.settled.visible = false;
    // Wires are all over the board: there's no one place to judge them out of sight from (and no need to work one out).
    this.settled.frustumCulled = false;
    this.tubes.add(this.settled, this.dots);
    this.wireLayer.add(this.tubes, this.contacts, this.blobs, this.padDots, this.draftLine);
    this.scene.add(this.wireLayer, this.batchLayer, this.cableLayer);

    this.stems = new THREE.LineSegments(new THREE.BufferGeometry(), new THREE.LineBasicMaterial({ color: STEM, transparent: true, opacity: 0.85 }));
    this.lit = new THREE.LineSegments(new THREE.BufferGeometry(), new THREE.LineBasicMaterial({ color: GLOW }));
    this.scene.add(this.stems, this.lit);
    this.markerLabel = labelTexture('No 3D model yet');
    this.scene.add(this.handle.group);
  }

  /** The pose the board is tilted by, and the canvas's size on the page. */
  setView(pose: Pose, size: Size): void {
    if (size.width !== this.size.width || size.height !== this.size.height) {
      this.size = size;
      this.renderer.setSize(Math.max(size.width, 1), Math.max(size.height, 1), false);
    }
    const { eye, up } = cameraFrame(pose);
    const camera = this.camera;
    camera.aspect = Math.max(size.width, 1) / Math.max(size.height, 1);
    camera.near = Math.max(1, pose.distance * 0.02);
    camera.far = pose.distance * 4 + 4000;
    camera.position.set(...eye);
    camera.up.set(...up);
    camera.lookAt(pose.cx, 0, pose.cy);
    camera.updateProjectionMatrix();
    // The handle keeps about the same size on screen however far away the camera is.
    this.handleScale = Math.min(3, Math.max(0.4, pose.distance / HANDLE_AT));
    this.placeHandle();
  }

  /**
   * The parts on the board, as it's drawn (with a dragged part where it would land): models are built for new parts,
   * rebuilt for ones whose shape changed and dropped for removed ones. One that moved or turned glides there.
   */
  setParts(parts: readonly PlacedPart[], wires: readonly WireDoc[], handling: Handling): void {
    const wiresChanged = wires !== this.wiresIn || parts.length !== this.partsById.size || parts.some((p) => this.partsById.get(p.id) !== p);
    this.partsById = new Map(parts.map((p) => [p.id, p]));
    if (wiresChanged) {
      this.colours = wireColours({ parts, wires });
      this.wiresStale = true;
      this.settledStale = true;
    }
    // A USB-C cable's three wires aren't laid as jumpers: the cable is drawn, its plug in the socket (recable).
    if (wiresChanged) this.wires = wires.filter((wire) => !isCable({ parts }, wire));
    this.wiresIn = wires;
    const seen = new Set<string>();
    for (const part of parts) {
      if (NO_MODEL_NEEDED.has(part.kind)) continue;
      seen.add(part.id);
      const kind = KIND3D[part.kind];
      const before = this.entries.get(part.id);
      // A model moves with its part; a marker, flat on the table, is simply drawn again.
      if (before?.build === buildOf(part, kind) && (before.model || samePlace(before.part, part))) {
        if (before.part !== part) this.follow(before, part);
        continue;
      }
      if (before) this.drop(before);
      this.entries.set(part.id, this.stand(part, kind));
      this.modelsMoved++;
    }
    for (const entry of [...this.entries.values()]) if (!seen.has(entry.part.id)) this.drop(entry);
    this.handling = handling;
    this.applyHandling();
    if (wiresChanged) this.fitShadow();
  }

  /** Drawn on the table beside the parts (a car's wheels, three/board/carWheels.ts): replaces whatever was before. */
  setExtras(extras: THREE.Object3D | undefined): void {
    if (this.extras === extras) return;
    if (this.extras) this.scene.remove(this.extras);
    this.extras = extras;
    if (extras) this.scene.add(extras);
    this.shadowsStale = true;
    this.redraw();
  }

  /** Something in `extras` moved (a wheel turned): draw again, its shadow with it. */
  extrasMoved(): void {
    this.shadowsStale = true;
    this.redraw();
  }

  /**
   * The circuit boards on the table: a slab each, as thick as the real board. A part on one stands on its top; a wire
   * across one lies over it.
   */
  setCircuitBoards(boards: readonly CircuitBoardDoc[], selected: ReadonlySet<string> = new Set()): void {
    // Selected, a board's slab glows as a selected part's model does.
    for (const [id, slab] of this.slabs) glowSlab(slab.mesh, selected.has(id));
    if (boards === this.circuitBoards) {
      this.redraw();
      return;
    }
    this.circuitBoards = boards;
    const seen = new Set<string>();
    for (const doc of boards) {
      seen.add(doc.id);
      const had = this.slabs.get(doc.id);
      if (had?.doc === doc) continue;
      // Only moved (or raised): the same slab, put where it now is. Painting its top again takes too long for a drag.
      if (had && samePainting(had.doc, doc)) {
        placeSlab(had.mesh, doc);
        this.slabs.set(doc.id, { doc, mesh: had.mesh });
        continue;
      }
      if (had) {
        this.scene.remove(had.mesh);
        disposeSlab(had.mesh);
      }
      const mesh = slabFor(doc);
      glowSlab(mesh, selected.has(doc.id));
      this.dressSlab(mesh);
      this.scene.add(mesh);
      this.slabs.set(doc.id, { doc, mesh });
    }
    for (const [id, slab] of [...this.slabs]) {
      if (seen.has(id)) continue;
      this.scene.remove(slab.mesh);
      disposeSlab(slab.mesh);
      this.slabs.delete(id);
    }
    // What stands on them, and the wires over them, go again.
    this.wiresStale = true;
    this.settledStale = true;
    this.shadowsStale = true;
    for (const entry of this.entries.values()) entry.target = { ...entry.target, lift: this.raisedBy(entry.part) + (this.handling.held.has(entry.part.id) ? heldLift(entry.part) : 0) };
    this.applyHandling();
    this.redraw();
  }

  /**
   * Has a circuit board's slab wear what the lens calls for: under heat, a cold wire's colour (a board gives off no
   * heat to speak of); through x-ray, the faint finish of plastic, as a part's body has, and the metal inside it that
   * joins its holes seen through it (boardMetal.ts): a breadboard's clips, standing up, as a part's metal is (their
   * walls, all lit alike, add up to white where they're seen one behind another); copper lying flat as plain light,
   * which a strip seen from above, all face, shows in.
   */
  private dressSlab(mesh: THREE.Mesh): void {
    const own = ownFinish(mesh);
    mesh.material = this.lens === 'heat' ? this.look().solder : this.lens === 'xray' ? this.xray().soft : own;
    mesh.castShadow = this.lens === 'normal';
    const metal = metalOf(mesh);
    if (metal) {
      metal.visible = this.lens === 'xray';
      if (metal.visible) metal.material = lyingFlat(metal) ? this.xray().plate : this.xray().dense;
    }
  }

  /**
   * How far above the table a part stands, drawing units: held up by hand, or on a circuit board's top. One over a
   * board but not in its holes (it didn't fit there) stands a little above its top: plainly not in it, and not sunk
   * into it either. One that never goes into holes (a battery, a motor) just sits on the board.
   */
  private raisedBy(part: PlacedPart): number {
    const board = part.onBoard === undefined ? undefined : this.circuitBoards.find((doc) => doc.id === part.onBoard);
    const under = board ? 0 : this.topAt(part.x, part.y);
    const loose = footprintOf(part.kind, part.props) ? LOOSE_ABOVE * UNITS_PER_MM : 0;
    return ((part.raised ?? 0) + (board ? boardTop(board) : 0)) * UNITS_PER_MM + (under > 0 ? under + loose : 0);
  }

  /**
   * How high what a wire's end stands on is, drawing units: the top of the circuit board its part (or the hole it's
   * in) is on or over; the table (0) for one beside the boards.
   */
  private floorUnder(ref: PinRef): number {
    const part = this.partsById.get(ref.part);
    return part ? this.topAt(part.x, part.y) : 0;
  }

  /** How high the top of what's under a board point is, drawing units: a circuit board's, or the table (0). */
  private topAt(x: number, z: number): number {
    const at = { x: x * MM_PER_UNIT, y: z * MM_PER_UNIT };
    let top = 0;
    for (const doc of this.circuitBoards) if (isOver(doc, at)) top = Math.max(top, boardTop(doc));
    return top * UNITS_PER_MM;
  }

  /** What wires lie on: the boards' tops, stepping up at their edges. */
  private readonly ground: Ground = {
    top: (x, z) => this.topAt(x, z),
    edges: (from, to) => {
      const crossings: number[] = [];
      for (const doc of this.circuitBoards) {
        const left = doc.x * UNITS_PER_MM;
        const right = (doc.x + doc.width) * UNITS_PER_MM;
        const top = doc.y * UNITS_PER_MM;
        const bottom = (doc.y + doc.height) * UNITS_PER_MM;
        const dx = to.x - from.x;
        const dy = to.y - from.y;
        for (const edge of [left, right]) {
          if (Math.abs(dx) < 1e-9) continue;
          const t = (edge - from.x) / dx;
          const y = from.y + dy * t;
          if (t > 0 && t < 1 && y >= top && y <= bottom) crossings.push(t);
        }
        for (const edge of [top, bottom]) {
          if (Math.abs(dy) < 1e-9) continue;
          const t = (edge - from.y) / dy;
          const x = from.x + dx * t;
          if (t > 0 && t < 1 && x >= left && x <= right) crossings.push(t);
        }
      }
      return crossings;
    },
  };

  /** Puts the sun where the light dial says, and fits its shadows to the board. */
  setLight(light: Light): void {
    this.light = light;
    this.sun.intensity = light.intensity;
    this.fitShadow();
  }

  /**
   * Steps these wires aside (W held over the board), so the holes under them can be seen and pressed: their tubes go
   * out of sight, and their shadows with them. A wire made while they're aside isn't one of them: it's drawn on its
   * own, in sight. Undefined: they're all back. True if that changed anything.
   */
  setWiresAside(aside: ReadonlySet<string> | undefined): boolean {
    if (aside === this.aside) return false;
    this.aside = aside;
    this.tubes.visible = aside === undefined;
    for (const [id, drawn] of this.wire3d) if (drawn.own) this.layerOf(id).add(drawn.own);
    this.shadowsStale = true;
    return true;
  }

  /** Whether a wire was made while the others are stepped aside: it stays in sight, drawn on its own. */
  private madeAside(id: string): boolean {
    return this.aside !== undefined && !this.aside.has(id);
  }

  /** Where a wire drawn on its own goes: in with the other tubes, unless it was made while they're stepped aside. */
  private layerOf(id: string): THREE.Group {
    return this.madeAside(id) ? this.wireLayer : this.tubes;
  }

  /**
   * Looks at the board another way. For heat: every model wears a plain finish in the scale's colour for the heat
   * its part is giving off (cold, if under a milliwatt), every wire likewise, and there's no sun in it, so no
   * shadows. Back to normal, every model and wire has its own finish again, the very same ones.
   */
  setLens(lens: Lens): void {
    if (lens === this.lens) return;
    const thick = this.wireRadius();
    this.lens = lens;
    const look = lens === 'heat' ? this.look() : undefined;
    const xray = lens === 'xray' ? this.xray() : undefined;
    for (const batch of this.batches.values()) batch.setLook(look?.copies ?? xray?.copies, xray !== undefined);
    this.heatSeen = this.readings?.heat;
    for (const entry of this.entries.values()) {
      this.showInsides(entry);
      this.dress(entry);
    }
    for (const slab of this.slabs.values()) this.dressSlab(slab.mesh);
    this.settled.material = look?.wires ?? xray?.wire ?? this.settledFinish;
    this.blobs.material = look?.solder ?? xray?.wire ?? this.solderFinish;
    // The stems under the models (with the 2D drawing traced) take a cold wire's colour, and everything that
    // glows (current's dots, pins' points, the raise handle, a wire being drawn) goes white: the glow's own blue
    // is a colour of the scale, and faint on the table's.
    (this.stems.material as THREE.LineBasicMaterial).color.set(look ? HEAT_COLD_LINE : STEM);
    this.paintGlows();
    // Shadows are for the board as it is: heat has no sun in it, and a see-through shell casts none.
    this.catcher.visible = lens === 'normal';
    this.shadowsStale = true;
    this.wireSteps.clear();
    if (look) for (const id of this.wire3d.keys()) this.wireSteps.set(id, this.heatStepOfWire(id));
    // Through x-ray a wire is only the copper in it, as thick as that and no thicker (an X-ray hardly shows a
    // plastic sleeve): every wire's tube is made again at that size, going in and coming out.
    const rethick = this.wireRadius() !== thick;
    for (const drawn of this.wire3d.values()) {
      if (rethick) drawn.tube = tubeThrough(drawn.points, this.wireRadius());
      for (const mesh of [drawn.own, drawn.glow]) {
        if (!mesh || !rethick) continue;
        mesh.geometry.dispose();
        mesh.geometry = tubeGeometry(drawn.tube);
      }
      if (!drawn.own) continue;
      drawn.own.material.dispose();
      drawn.own.material = this.wireFinish();
    }
    this.settle();
    this.glowWires();
    this.redraw();
  }

  /**
   * The colour of everything that glows: the glow's blue, or white while the board's looked at for heat (where that
   * blue is a colour of the scale) or through x-ray (which has no colour in it at all).
   */
  private glowColour(): string {
    return this.lens === 'normal' ? GLOW : HEAT_GLOW;
  }

  /** Puts everything that glows in the colour it glows in now. (Dots and points are made anew as they grow.) */
  private paintGlows(): void {
    const colour = this.glowColour();
    const glowing: THREE.Object3D[] = [this.dots, this.padDots, this.draftLine, this.contacts, this.lit];
    this.handle.group.traverse((object) => glowing.push(object));
    for (const object of glowing) {
      const material = (object as Partial<THREE.Mesh>).material;
      if (!material || Array.isArray(material) || !material.visible) continue;
      const ink: unknown = (material as { color?: unknown }).color;
      if (ink instanceof THREE.Color) ink.set(colour);
    }
  }

  /**
   * What's inside a part is drawn only when the board is looked through, or when the part is the one in focus and
   * is taken apart: otherwise its outside covers it.
   */
  private insidesShow(part: string): boolean {
    return this.lens === 'xray' || (part === this.focus && this.apart > 0);
  }

  private showInsides(entry: Entry): void {
    const show = this.insidesShow(entry.part.id);
    for (const mesh of entry.meshes) if (isInside(mesh)) mesh.visible = show;
  }

  /** Puts a part in focus, or (undefined) lets go of the one that is: that one goes back together, as it was. */
  setFocus(part: string | undefined): void {
    if (part === this.focus) return;
    const was = this.focus === undefined ? undefined : this.entries.get(this.focus);
    this.focus = part;
    this.apart = 0;
    this.extended = false;
    this.openBox = undefined;
    this.marks = { hidden: new Set(), hovered: undefined, selected: undefined };
    if (was) {
      this.refocus(was);
      this.ridePins(was);
    }
    this.applyHandling();
    this.redraw();
  }

  /** Takes the part in focus apart where it stands, `amount` of the way: 0 is together, 1 apart. */
  setApart(amount: number): void {
    const entry = this.focus === undefined ? undefined : this.entries.get(this.focus);
    if (this.apart === amount) return;
    this.apart = amount;
    if (!entry) return;
    this.refocus(entry);
    this.ridePins(entry);
    this.redraw();
  }

  /**
   * A pin on a piece that lifts away as its part is taken apart (a 9 V battery's snaps, a motor's terminals) goes
   * with its piece, and the wires on it follow: its pins are read again from where its pieces now are, and the wires
   * laid again, at once. (Laid again here, not left for the next time something on the board changes: the last step
   * of putting a part together changes nothing else, and its wires would be left where its terminals had been.)
   */
  private ridePins(entry: Entry): void {
    const model = entry.model;
    if (!model || !entry.kind || !model.pins.some((pin) => pin.piece !== undefined)) return;
    entry.pins = pinsInWorld(entry.part, entry.kind, model);
    entry.stems = stemsOf(entry.part, { pins: entry.pins });
    // On its way apart or back, only its own wires look for room, as when a part is dragged; once it's there, every
    // wire is laid properly, as when a dragged part is let go.
    this.riding = entry.part.id === this.focus && this.apart > 0 && this.apart < 1;
    this.restem();
    this.rewire();
    this.riding = false;
  }

  /** True while the wires are being laid for a part in focus that's half-way apart (ridePins). */
  private riding = false;

  /**
   * The focused part's model has changed shape by its kind's own doing (focusExtras.ts): `extended` says whether it
   * now reaches past its outside. Its box, and what's measured from it, follow.
   */
  reshape(extended: boolean): void {
    this.extended = extended;
    const entry = this.focus === undefined ? undefined : this.entries.get(this.focus);
    if (!entry) return;
    this.refocus(entry);
    this.modelsMoved++;
    this.redraw();
  }

  /** Which of the focused part's pieces are hidden, pointed at and picked. */
  markPieces(hidden: ReadonlySet<string>, hovered: string | undefined, selected: string | undefined): void {
    this.marks = { hidden, hovered, selected };
    const entry = this.focus === undefined ? undefined : this.entries.get(this.focus);
    if (!entry) return;
    this.refocus(entry);
    this.redraw();
  }

  /**
   * The box round a part's model as it stands: its outside, or, for the part in focus while it's taken apart, all of
   * it, wherever its pieces have risen to. From the table up: what's below the table isn't drawn.
   */
  readonly boxOf = (part: string): ModelBox | undefined => {
    const entry = this.entries.get(part);
    if (!entry?.model) return undefined;
    const box = part === this.focus && this.openBox ? this.openBox : entry.box;
    if (box.isEmpty()) return undefined;
    return { x: [box.min.x, box.max.x], y: [box.min.z, box.max.z], up: [Math.max(box.min.y, 0), Math.max(box.max.y, 0)] };
  };

  /** The model standing for a part, if one is: for whoever works on the part in focus (FocusPieces.tsx). */
  readonly modelOf = (part: string): Model3d | undefined => this.entries.get(part)?.model;

  private readonly anchored = new THREE.Vector3();
  /**
   * Where one of a model's label points is now: along the board, and how far up from it. It moves with its piece,
   * so it's read where the piece is drawn (lifted away, if the part is taken apart). Undefined if the model has no
   * such point, or isn't standing.
   */
  anchorAt(part: string, key: string): { readonly x: number; readonly y: number; readonly up: number } | undefined {
    const anchors: Readonly<Partial<Record<string, THREE.Object3D>>> | undefined = this.entries.get(part)?.model?.anchors;
    const anchor = anchors?.[key];
    if (!anchor) return undefined;
    anchor.updateWorldMatrix(true, false);
    const at = anchor.getWorldPosition(this.anchored);
    return { x: at.x, y: at.z, up: at.y };
  }

  /**
   * How far round its own upright a part's model has to turn something that points along its own x (a foil pulled
   * out of a roll, a sketch stood beside it) for it to point across the view instead, to the right as the board is
   * seen now: its front, then, is towards the camera. However the part is turned on the board, and from whichever
   * side it's looked at. Zero if the part has no model standing.
   */
  turnAcross(part: string): number {
    const model = this.entries.get(part)?.model;
    if (!model) return 0;
    this.camera.updateMatrixWorld();
    // The camera never rolls: its own x is level, along the table.
    return turnTowards(model.root, new THREE.Vector3().setFromMatrixColumn(this.camera.matrixWorld, 0));
  }

  /**
   * Brings a part's model in line with the focus: taken apart as far as it is if it's the one in focus, with its
   * pieces hidden and lit as they're marked; together, whole and unlit if it isn't.
   */
  private refocus(entry: Entry): void {
    const model = entry.model;
    if (!model) return;
    const focused = entry.part.id === this.focus;
    model.setExplode(focused ? this.apart : 0);
    // It stands on a table: a piece that would come off underneath comes off upwards.
    if (focused && this.apart > 0) {
      entry.group.updateMatrixWorld(true);
      keepAboveTable(model);
    }
    model.setHidden(focused ? this.marks.hidden : new Set());
    if (focused) model.setHighlight(this.marks.hovered, this.marks.selected);
    this.showInsides(entry);
    // Taken apart it stands taller: what's measured from its top (its callout, the place kept sharp round it) follows.
    entry.group.updateMatrixWorld(true);
    if (focused) this.openBox = this.apart > 0 || this.extended ? new THREE.Box3().setFromObject(entry.group, true) : undefined;
    const top = focused && this.openBox ? this.openBox.max.y - entry.group.position.y : entry.closedTop;
    if (Math.abs(top - entry.top) > 1e-6) {
      entry.top = Math.max(top, entry.closedTop);
      this.modelsMoved++;
    }
    this.shadowsStale = true;
  }

  /** The x-ray lens's finishes: made the first time they're wanted. */
  private xray(): XrayLook {
    this.xrayLook ??= new XrayLook();
    return this.xrayLook;
  }

  /** The heat lens's finishes: made the first time they're wanted. */
  private look(): HeatLook {
    this.heatLook ??= new HeatLook(HEAT_GLOW);
    return this.heatLook;
  }

  /**
   * Has a part's model wear what the lens calls for. Under heat: a plain finish in the scale's colour for the heat
   * the part is giving off, or, where its kind says which pieces its heat is made in, each of those in its own spot's
   * colour and the rest cold; with a rim of light if it's pointed at or picked. Otherwise its own finishes, put back
   * as they were. True if what it wears changed.
   */
  private dress(entry: Entry): boolean {
    const model = entry.model;
    if (!model) return false;
    if (this.lens === 'normal') {
      if (!entry.worn) return false;
      takeOff(entry.worn);
      entry.worn = undefined;
      this.redrawResting(entry);
      return true;
    }
    if (this.lens === 'xray') {
      // Every piece see-through white, metal brighter than the rest; its light and its prints not drawn.
      if (entry.worn?.wearing === 'xray') return false;
      const xray = this.xray();
      entry.worn = putOn(entry.meshes, entry.worn, 'xray', (_mesh, own) => xray.for(own, isOverlay(own)));
      this.redrawResting(entry);
      return true;
    }
    const id = entry.part.id;
    // Each hot spot's pieces at the spot's own step and every other piece cold, or all of it at one (pieceSteps.ts).
    const steps = pieceSteps(this.heatSeen && id in this.heatSeen.parts ? this.heatSeen.parts[id] : undefined, entry.kind?.spots);
    const picking: Picking = this.handling.selected.has(id) ? 'picked' : this.handling.hovered === id ? 'pointed' : 'none';
    const wearing = `${picking} ${steps.key}`;
    if (entry.worn?.wearing === wearing) return false;
    const look = this.look();
    entry.worn = putOn(entry.meshes, entry.worn, wearing, (mesh, own) => {
      if (isOverlay(own)) return look.nothing;
      return look.finish(steps.of(model.pieceOf(mesh)), isTwoSided(own), picking);
    });
    this.redrawResting(entry);
    return true;
  }

  /** Under the heat lens: every model and wire in the colour for the heat it's giving off now. True if any changed. */
  private reheat(): boolean {
    let changed = false;
    for (const entry of this.entries.values()) if (this.dress(entry)) changed = true;
    const colours = this.settled.geometry.getAttribute('color') as THREE.BufferAttribute | undefined;
    const colour = new THREE.Color();
    for (const [id, drawn] of this.wire3d) {
      const step = this.heatStepOfWire(id);
      if ((this.wireSteps.get(id) ?? 0) === step) continue;
      this.wireSteps.set(id, step);
      changed = true;
      colour.set(wireColour(step));
      drawn.own?.material.color.copy(colour);
      drawn.glow?.material.color.copy(colour);
      // Only its own points in the settled wires' mesh are coloured again: the mesh isn't made anew.
      const span = drawn.settled;
      if (!span || !colours) continue;
      for (let i = span.first; i < span.first + span.points; i++) colours.setXYZ(i, colour.r, colour.g, colour.b);
      colours.addUpdateRange(span.first * 3, span.points * 3);
      colours.needsUpdate = true;
    }
    return changed;
  }

  /** The step of the scale a wire's heat is at now: 0 if it's under a milliwatt, or not known. */
  private heatStepOfWire(id: string): number {
    const wires = this.heatSeen?.wires;
    return wires && id in wires ? heatStep(wires[id]) : 0;
  }

  /**
   * A wire's colour: its signal's; under the heat lens the scale's for the heat it's giving off; through x-ray,
   * a plain grey.
   */
  private wireColourOf(id: string): string {
    if (this.lens === 'heat') return wireColour(this.wireSteps.get(id) ?? 0);
    if (this.lens === 'xray') return XRAY_WIRE;
    return this.colours.get(id) ?? WIRE_COLOURS.signals[0];
  }

  /** A finish for a wire drawn on its own: plastic; under the heat lens the lens's plain one; through x-ray, grey. */
  private wireFinish(): THREE.MeshStandardMaterial | THREE.MeshMatcapMaterial | THREE.MeshBasicMaterial {
    if (this.lens === 'xray') return this.xray().wire.clone();
    return this.lens === 'heat' ? this.look().wire('#ffffff') : materialOf(WIRE_COLOURS.signals[0], 0, 0.45);
  }

  /** How thick a wire is drawn: its insulation, or through x-ray only the copper inside it. */
  private wireRadius(): number {
    return this.lens === 'xray' ? CORE_RADIUS : WIRE_RADIUS;
  }

  /** How many wires are drawn in 3D: for checks. */
  wireCount(): number {
    return this.wire3d.size;
  }

  /** Glows the selected and pointed-at models, lifts the held ones, and puts the raise handle on the selected one. */
  private applyHandling(): void {
    const handling = this.handling;
    this.selected = handling.selected;
    for (const entry of this.entries.values()) {
      const id = entry.part.id;
      // The part in focus doesn't glow as a picked part does: it's seen as it is, its pieces lit one at a time.
      const lit = id === this.focus ? 0 : handling.selected.has(id) ? SELECTED_GLOW : handling.hovered === id ? HOVER_GLOW : 0;
      for (const material of entry.glow) material.emissiveIntensity = lit;
      if (!entry.model) continue;
      if (id === this.focus) entry.model.setHighlight(this.marks.hovered, this.marks.selected);
      // Under the heat lens its own finishes aren't what's drawn: the rim round it says it's pointed at or picked.
      if (this.lens === 'heat') this.dress(entry);
      const target = { ...poseOf(entry.part), lift: this.raisedBy(entry.part) + (handling.held.has(id) ? heldLift(entry.part) : 0) };
      if (!samePose(target, entry.target)) entry.target = target;
    }
    this.handleFor = handling.lifter;
    this.glide();
    this.restem();
    // The wires are laid out again only if a part or a wire has changed: pointing at something, or picking it,
    // changes which wires glow and which pins show their points, and nothing else.
    if (this.wiresStale) this.rewire();
    else {
      this.glowWires();
      this.showPads();
    }
    this.restParts();
    this.placeHandle();
  }

  /**
   * Draws each part the cheaper way it can be: a model that's just standing there with the others of its kind, one
   * that's pointed at, picked, held or still gliding to its place from its own model (which can glow, and move).
   */
  private restParts(): void {
    const { selected, hovered, held } = this.handling;
    for (const entry of this.entries.values()) {
      const batch = entry.batch;
      if (!batch) continue;
      const id = entry.part.id;
      const rest = entry.shown === entry.target && !selected.has(id) && hovered !== id && !held.has(id) && id !== this.focus;
      if (rest === entry.resting) continue;
      if (rest) {
        // Unless a piece of it has a shape of its own just now: then it stays as it is, drawn from its own model.
        if (!batch.of.show(batch.place, batch.pieces)) continue;
        this.scene.remove(entry.group);
      } else {
        batch.of.hide(batch.place);
        this.scene.add(entry.group);
      }
      entry.resting = rest;
    }
  }

  /** Stands the raise handle just above its part's model, or hides it. */
  private placeHandle(): void {
    const entry = this.handleFor === undefined ? undefined : this.entries.get(this.handleFor);
    const group = this.handle.group;
    group.visible = entry !== undefined;
    if (!entry) return;
    const base = entry.top + (entry.model ? entry.shown.lift : entry.group.position.y);
    group.position.set(entry.model ? entry.shown.x : entry.part.x, base + 8 * this.handleScale, entry.model ? entry.shown.y : entry.part.y);
    group.scale.setScalar(this.handleScale);
    group.updateMatrixWorld(true);
  }

  /** The parts whose models stand on the table now (not those still loading, or with a marker instead). */
  standing(): string[] {
    return [...this.entries.values()].filter((entry) => entry.model).map((entry) => entry.part.id);
  }

  /** The live circuit moved on: models follow it (a motor's shaft turns). True if anything you can see changed. */
  live(snapshot: BoardSnapshot): boolean {
    this.readings = snapshot;
    let changed = false;
    let moved = false;
    for (const entry of this.entries.values()) {
      const change = entry.model ? entry.kind?.update?.(entry.model, entry.part, snapshot.parts[entry.part.id]) : false;
      if (!change) continue;
      changed = true;
      // A change of light alone moves no shadow.
      if (change !== 'look') moved = true;
      this.redrawResting(entry);
    }
    if (moved) this.shadowsStale = true;
    // New numbers for the heat: a model or wire is drawn again only if its colour's step of the scale moved.
    if (this.lens === 'heat' && snapshot.heat !== this.heatSeen) {
      this.heatSeen = snapshot.heat;
      if (this.reheat()) changed = true;
    }
    return this.flow() || changed;
  }

  /** Current's dots, moved along each wire it flows in, as the 2D board moves them. True if any were drawn, or went. */
  private flow(): boolean {
    const points: THREE.Vector3[] = [];
    for (const wire of this.wires) {
      const reading = this.readings?.wires[wire.id];
      const drawn = this.wire3d.get(wire.id);
      if (!reading || !drawn || flowSpeed(reading.amps) === 0) continue;
      points.push(...dotsAlong(drawn.curve, drawn.length, reading.flow, DOT_SPACING));
    }
    const before = this.dots.count;
    if (points.length > this.dots.instanceMatrix.count) {
      this.tubes.remove(this.dots);
      this.dots.geometry.dispose();
      (this.dots.material as THREE.Material).dispose();
      this.dots = dotMesh(points.length * 2);
      (this.dots.material as THREE.MeshBasicMaterial).color.set(this.glowColour());
      this.tubes.add(this.dots);
    }
    const matrix = new THREE.Matrix4();
    // A dot is a little wider than the wire it rides: through x-ray, than the copper (and nearly twice it, to be seen).
    const size = this.lens === 'xray' ? (CORE_RADIUS * 1.8) / DOT_RADIUS : 1;
    points.forEach((point, i) => {
      this.dots.setMatrixAt(i, matrix.makeScale(size, size, size).setPosition(point));
    });
    this.dots.count = points.length;
    this.dots.instanceMatrix.needsUpdate = true;
    return points.length > 0 || before > 0;
  }

  /**
   * Which part is under a point on the page, if a model is, and how high up the pointer meets it. A working piece too
   * small to point at easily (a motor's shaft) counts from a few pixels round it.
   */
  readonly pick = (clientX: number, clientY: number): Picked | undefined => {
    const rect = this.canvas.getBoundingClientRect();
    if (rect.width === 0 || rect.height === 0) return undefined;
    const pointer = new THREE.Vector2(((clientX - rect.left) / rect.width) * 2 - 1, -((clientY - rect.top) / rect.height) * 2 + 1);
    const ray = new THREE.Raycaster();
    ray.setFromCamera(pointer, this.camera);
    // The raise handle is drawn over everything, so it's found first.
    if (this.handle.group.visible && this.handleFor !== undefined) {
      const grip = ray.intersectObject(this.handle.grip, false).at(0);
      if (grip) return { part: this.handleFor, actuator: false, handle: 'lift', height: grip.point.y };
    }
    // Only the models whose box the pointer's ray goes through: on a big board, nearly all of them are elsewhere.
    // What's inside a part is pointed at only while the board is looked through: otherwise it isn't drawn.
    const through = this.lens === 'xray';
    const meshes: THREE.Mesh[] = [];
    for (const entry of this.entries.values()) {
      if (!entry.model) continue;
      // The part in focus, taken apart: its pieces are up out of its box, and what was inside is out in the open.
      const open = entry.part.id === this.focus && this.apart > 0;
      if (!open && !ray.ray.intersectsBox(entry.box)) continue;
      for (const mesh of entry.model.pickables) if (through || open || !isInside(mesh)) meshes.push(mesh);
    }
    // Below the table nothing is drawn (the ends of leads that go into it).
    const at = { x: clientX - rect.left, y: clientY - rect.top };
    const hits = ray.intersectObjects(meshes, false).filter((h) => h.point.y >= -1e-3);
    const hit = hits.find((h) => this.owner.get(h.object)?.model);
    const entry = hit && this.owner.get(hit.object);
    // Looked through: the piece inside that part the pointer is on, if it's on one (through.ts).
    const within = through && entry ? insideUnder(hits.filter((h) => isInside(h.object) && this.owner.get(h.object) === entry)) : undefined;
    const inside = within && entry?.model?.pieceOf(within);
    // In order: a working piece (a shaft), a pin's point, the model itself (or, a model too small to point at, the
    // few pixels round it), a wire. A press on a pin's point starts a wire and never moves the part; over a model the
    // pointer has to be right on the point, so a small part can still be taken hold of. A model wins over a wire
    // across it: a wire can be clicked anywhere else along it.
    const near = this.workingPieceNear(at);
    if (near && (!entry || entry === near.entry)) return { part: near.entry.part.id, actuator: true, piece: near.piece, inside, height: near.height };
    const pad = this.padNear(at, hit ? PAD_ON_MODEL : PAD_REACH);
    if (pad) return { part: pad.part, pin: pad.pin, actuator: false, height: Math.max(pad.at.y, 0) };
    if (hit && entry?.model) {
      const piece = entry.model.pieceOf(hit.object);
      return { part: entry.part.id, actuator: piece !== undefined && (entry.kind?.actuators?.has(piece) ?? false), piece, inside, height: Math.max(hit.point.y, 0) };
    }
    const small = this.smallModelNear(at);
    if (small) return { part: small.entry.part.id, actuator: false, height: small.height };
    const wire = this.wireNear(at);
    return wire ? { part: '', wire: wire.id, actuator: false, height: Math.max(wire.height, 0) } : undefined;
  };

  /**
   * The wire that passes nearest a point of the canvas, if one comes within reach of it there, and how high up it is
   * at that place. Worked out on the screen, from the points each wire's tube runs through: a wire is too thin to hit
   * with a ray, and there can be thousands of them.
   */
  private wireNear(at: { x: number; y: number }, reach = WIRE_REACH): { id: string; height: number; t: number } | undefined {
    const m = new THREE.Matrix4().multiplyMatrices(this.camera.projectionMatrix, this.camera.matrixWorldInverse).elements;
    const { width, height } = this.size;
    // How many pixels a drawing unit is at a point, times how far off it is: a wire's own width there, in pixels.
    const widthAt = 0.5 * height * this.camera.projectionMatrix.elements[5] * WIRE_RADIUS;
    // `along`: how far along the wire the place is, in drawing units, until the wire's whole length is known.
    let best: { id: string; height: number; distance: number; along: number; t: number } | undefined;
    for (const [id, wire] of this.wire3d) {
      // Each point where it's drawn (nowhere, behind the camera), then how far the pointer is from each run between two.
      let fromX = 0;
      let fromY = 0;
      let fromHeight = 0;
      let fromSeen = false;
      let before: THREE.Vector3 | undefined;
      let run = 0;
      for (const point of wire.points) {
        const w = m[3] * point.x + m[7] * point.y + m[11] * point.z + m[15];
        const seen = w > 1e-6;
        const x = seen ? ((m[0] * point.x + m[4] * point.y + m[8] * point.z + m[12]) / w + 1) * 0.5 * width : 0;
        const y = seen ? (1 - (m[1] * point.x + m[5] * point.y + m[9] * point.z + m[13]) / w) * 0.5 * height : 0;
        const stretch = before ? before.distanceTo(point) : 0;
        if (seen && fromSeen) {
          const [dx, dy] = [x - fromX, y - fromY];
          const span = dx * dx + dy * dy;
          const t = span > 1e-9 ? Math.min(1, Math.max(0, ((at.x - fromX) * dx + (at.y - fromY) * dy) / span)) : 0;
          const distance = Math.hypot(at.x - (fromX + t * dx), at.y - (fromY + t * dy));
          if (distance <= Math.max(reach, widthAt / w) && (!best || distance < best.distance)) {
            best = { id, height: fromHeight + t * (point.y - fromHeight), distance, along: run + t * stretch, t: 0 };
          }
        }
        run += stretch;
        before = point;
        fromX = x;
        fromY = y;
        fromHeight = point.y;
        fromSeen = seen;
      }
      if (best?.id === id) best.t = run > 0 ? best.along / run : 0;
    }
    return best;
  }

  /**
   * Where things are, for what's done over the board in flat screen space (builder/tilt.ts, `Drawn`). For the
   * meter's leads: which pin's point or which wire a lead's tip is on (a lead reaches further than the pointer does:
   * it's a thing held near, not pointed), and where what a lead is on is. For a selection box: the models and wires
   * drawn at least partly inside it.
   */
  readonly whereDrawn: Drawn = {
    pin: (at) => {
      const pad = this.padNear(at, LEAD_REACH);
      return pad && { part: pad.part, pin: pad.pin };
    },
    wire: (at) => {
      const near = this.wireNear(at, LEAD_REACH);
      return near && { wire: near.id, t: near.t };
    },
    spot: (touched) => {
      // As a place on the board and a height above it, not as where this camera would draw it: the board draws from
      // it before this layer has been given the view it's drawing for.
      const along = (at: THREE.Vector3) => ({ x: at.x, y: at.z, up: at.y });
      if ('pin' in touched) {
        const pad = this.pads.find((one) => one.part === touched.pin.part && one.pin === touched.pin.pin);
        return pad && along(pad.at);
      }
      const points = this.wire3d.get(touched.wire)?.points;
      if (!points || points.length === 0) return undefined;
      let whole = 0;
      for (let n = 1; n < points.length; n++) whole += points[n - 1].distanceTo(points[n]);
      // The place that share of the way along it, from its first end.
      let left = Math.min(1, Math.max(0, touched.t)) * whole;
      for (let n = 1; n < points.length; n++) {
        const stretch = points[n - 1].distanceTo(points[n]);
        if (left <= stretch || n === points.length - 1) return along(points[n - 1].clone().lerp(points[n], stretch > 0 ? Math.min(1, left / stretch) : 0));
        left -= stretch;
      }
      return along(points[0]);
    },
    within: (box) => {
      const touches = (left: number, top: number, right: number, bottom: number) => left <= box.x + box.width && box.x <= right && top <= box.y + box.height && box.y <= bottom;
      // Where a point is drawn, worked out here for every corner and every point of every wire as the box is dragged:
      // straight from the camera's own numbers, with nothing made on the way.
      const m = new THREE.Matrix4().multiplyMatrices(this.camera.projectionMatrix, this.camera.matrixWorldInverse).elements;
      const { width, height } = this.size;
      let [atX, atY] = [0, 0];
      const seen = (x: number, y: number, z: number): boolean => {
        const w = m[3] * x + m[7] * y + m[11] * z + m[15];
        if (w <= 1e-6) return false;
        atX = ((m[0] * x + m[4] * y + m[8] * z + m[12]) / w + 1) * 0.5 * width;
        atY = (1 - (m[1] * x + m[5] * y + m[9] * z + m[13]) / w) * 0.5 * height;
        return true;
      };
      // A model: by the box round it as it's drawn, its eight corners wherever each is in the view.
      const parts: string[] = [];
      for (const entry of this.entries.values()) {
        if (!entry.model || entry.box.isEmpty()) continue;
        const { min, max } = entry.box;
        let [left, top, right, bottom] = [Infinity, Infinity, -Infinity, -Infinity];
        for (let n = 0; n < 8; n++) {
          if (!seen(n & 1 ? max.x : min.x, n & 2 ? max.y : min.y, n & 4 ? max.z : min.z)) continue;
          left = Math.min(left, atX);
          right = Math.max(right, atX);
          top = Math.min(top, atY);
          bottom = Math.max(bottom, atY);
        }
        if (left <= right && touches(left, top, right, bottom)) parts.push(entry.part.id);
      }
      // A wire: by any stretch of it between two of the points its tube runs through.
      const wires: string[] = [];
      for (const [id, wire] of this.wire3d) {
        let [fromX, fromY, from] = [0, 0, false];
        for (const point of wire.points) {
          const here = seen(point.x, point.y, point.z);
          if (here && from && touches(Math.min(atX, fromX), Math.min(atY, fromY), Math.max(atX, fromX), Math.max(atY, fromY))) {
            wires.push(id);
            break;
          }
          [fromX, fromY, from] = [atX, atY, here];
        }
      }
      return { parts, wires };
    },
  };

  /** The pin's point nearest a point of the canvas, if one is within reach of it there. */
  private padNear(at: { x: number; y: number }, reach: number): Pad | undefined {
    let best: { pad: Pad; distance: number } | undefined;
    for (const pad of this.pads) {
      const on = this.onCanvas(pad.at);
      if (!on) continue;
      const distance = Math.hypot(at.x - on.x, at.y - on.y);
      if (distance > reach) continue;
      // The nearest; of two as near as each other (one drawn on top of the other), the higher.
      if (best && (distance > best.distance + 0.5 || (distance > best.distance - 0.5 && pad.at.y <= best.pad.at.y))) continue;
      if (distance > Math.max(this.roomRound(pad, on), PAD_LEAST)) continue;
      best = { pad, distance };
    }
    return best?.pad;
  }

  /** How far a pin's point may reach where it's drawn, in pixels: its share of the way across its part's pins. */
  private roomRound(pad: Pad, on: { x: number; y: number }): number {
    let [left, top, right, bottom] = [on.x, on.y, on.x, on.y];
    let others = 0;
    for (const other of this.pads) {
      if (other === pad || other.part !== pad.part) continue;
      const there = this.onCanvas(other.at);
      if (!there) continue;
      others += 1;
      left = Math.min(left, there.x);
      right = Math.max(right, there.x);
      top = Math.min(top, there.y);
      bottom = Math.max(bottom, there.y);
    }
    return others === 0 ? Infinity : Math.hypot(right - left, bottom - top) * PAD_SHARE;
  }

  /**
   * The model too small to point at easily that a point of the canvas is nearest, if it's within reach of it there. A
   * model's size is the box round what shows of it, as it's drawn: one that's narrower than twice the reach either
   * way (a resistor is long but thin) counts from far enough round it to make it that wide.
   */
  private smallModelNear(at: { x: number; y: number }): { entry: Entry; height: number } | undefined {
    let best: { entry: Entry; height: number; distance: number } | undefined;
    const sphere = new THREE.Sphere();
    const corner = new THREE.Vector3();
    for (const entry of this.entries.values()) {
      if (!entry.model || entry.box.isEmpty()) continue;
      // Nowhere near: most of the board, most of the time.
      entry.box.getBoundingSphere(sphere);
      const middle = this.onCanvas(sphere.center);
      const edge = middle && this.onCanvas(sphere.center.clone().addScaledVector(this.camera.up, sphere.radius));
      if (!middle || !edge) continue;
      if (Math.hypot(at.x - middle.x, at.y - middle.y) > Math.hypot(edge.x - middle.x, edge.y - middle.y) + MODEL_REACH) continue;
      // The box round what shows of it (nothing below the table is drawn), as it's drawn.
      let [left, top, right, bottom] = [Infinity, Infinity, -Infinity, -Infinity];
      const { min, max } = entry.box;
      const floor = Math.max(min.y, 0);
      for (let i = 0; i < 8; i++) {
        const on = this.onCanvas(corner.set(i & 1 ? max.x : min.x, i & 2 ? max.y : floor, i & 4 ? max.z : min.z));
        if (!on) continue;
        left = Math.min(left, on.x);
        right = Math.max(right, on.x);
        top = Math.min(top, on.y);
        bottom = Math.max(bottom, on.y);
      }
      const margin = MODEL_REACH - Math.min(right - left, bottom - top) / 2;
      if (!(margin > 0)) continue;
      if (at.x < left - margin || at.x > right + margin || at.y < top - margin || at.y > bottom + margin) continue;
      const distance = Math.hypot(at.x - (left + right) / 2, at.y - (top + bottom) / 2);
      if (!best || distance < best.distance) best = { entry, height: (floor + max.y) / 2, distance };
    }
    return best;
  }

  /** The small working piece whose middle is nearest a point of the canvas, if one is within reach of it there. */
  private workingPieceNear(at: { x: number; y: number }): { entry: Entry; piece: string; height: number } | undefined {
    let best: { entry: Entry; piece: string; height: number; distance: number } | undefined;
    const box = new THREE.Box3();
    const sphere = new THREE.Sphere();
    for (const entry of this.entries.values()) {
      const { model, kind } = entry;
      if (!model || !kind?.actuators) continue;
      for (const mesh of model.pickables) {
        const piece = model.pieceOf(mesh);
        // What's worked is on the outside: the part of a cap or a slider that's inside the body isn't what's reached for.
        if (piece === undefined || !kind.actuators.has(piece) || isInside(mesh)) continue;
        box.setFromObject(mesh).getBoundingSphere(sphere);
        const middle = this.onCanvas(sphere.center);
        if (!middle) continue;
        // Its size on screen: a piece already easy to point at is pointed at directly, not from round it.
        const edge = this.onCanvas(sphere.center.clone().addScaledVector(this.camera.up, sphere.radius));
        const radius = edge ? Math.hypot(edge.x - middle.x, edge.y - middle.y) : 0;
        if (radius >= ACTUATOR_REACH) continue;
        const distance = Math.hypot(at.x - middle.x, at.y - middle.y);
        if (distance <= ACTUATOR_REACH && (!best || distance < best.distance)) best = { entry, piece, height: Math.max(sphere.center.y, 0), distance };
      }
    }
    return best;
  }

  /** Where a world point is drawn, in pixels from the canvas's corner; undefined behind the camera. */
  private onCanvas(point: THREE.Vector3): { x: number; y: number } | undefined {
    const ndc = point.clone().project(this.camera);
    if (ndc.z > 1) return undefined;
    return { x: ((ndc.x + 1) / 2) * this.size.width, y: ((1 - ndc.y) / 2) * this.size.height };
  }

  /** Draws a frame. */
  render(): void {
    // Counted over the whole frame, the shadows' pass and the picture's together.
    this.renderer.info.reset();
    // Looked at for heat there's no sun, and through x-ray the shells are see-through: no shadows either way. They're
    // drawn again when the board's looked at as it is.
    const shadows = this.lens === 'normal';
    this.renderer.shadowMap.needsUpdate = shadows && this.shadowsStale;
    if (shadows) this.shadowsStale = false;
    this.renderer.render(this.scene, this.camera);
    this.calls = this.renderer.info.render.calls;
    this.triangles = this.renderer.info.render.triangles;
    this.drawn += 1;
  }

  /** How many frames it has drawn: for checks. */
  frames(): number {
    return this.drawn;
  }

  /** What the last frame cost the graphics card, shadows and all: draw calls, and triangles. For checks. */
  cost(): { readonly calls: number; readonly triangles: number } {
    return { calls: this.calls, triangles: this.triangles };
  }

  /** The parts rise out of the table through a scan line; `draw` is called each frame. A cut with "reduce motion". */
  materialise(draw: () => void): void {
    cancelAnimationFrame(this.rising);
    if (reducedMotion()) {
      draw();
      return;
    }
    this.renderer.clippingPlanes = [this.table, this.rise];
    const began = performance.now();
    const step = (now: number) => {
      const t = Math.min(1, (now - began) / RISE_MS);
      this.rise.constant = RISE_TOP * (1 - (1 - t) ** 2);
      if (t === 1) this.renderer.clippingPlanes = [this.table];
      this.shadowsStale = true;
      draw();
      if (t < 1) this.rising = requestAnimationFrame(step);
    };
    this.rise.constant = 0;
    draw();
    this.rising = requestAnimationFrame(step);
  }

  dispose(): void {
    this.disposed = true;
    cancelAnimationFrame(this.rising);
    cancelAnimationFrame(this.gliding);
    this.handle.dispose();
    for (const entry of [...this.entries.values()]) this.drop(entry);
    for (const slab of this.slabs.values()) disposeSlab(slab.mesh);
    for (const batch of this.batches.values()) batch.dispose();
    for (const wire of this.wire3d.values()) this.undraw(wire);
    for (const child of this.cableLayer.children) if (child instanceof THREE.Mesh) (child.geometry as THREE.BufferGeometry).dispose();
    this.cableFinish.dispose();
    this.settled.geometry.dispose();
    this.settledFinish.dispose();
    this.solderFinish.dispose();
    this.heatLook?.dispose();
    this.xrayLook?.dispose();
    this.blobs.geometry.dispose();
    this.dots.geometry.dispose();
    (this.dots.material as THREE.Material).dispose();
    this.contacts.geometry.dispose();
    (this.contacts.material as THREE.Material).dispose();
    this.padDots.geometry.dispose();
    (this.padDots.material as THREE.Material).dispose();
    this.draftLine.geometry.dispose();
    (this.draftLine.material as THREE.Material).dispose();
    this.catcher.geometry.dispose();
    this.catcher.material.dispose();
    this.sun.dispose();
    this.stems.geometry.dispose();
    (this.stems.material as THREE.Material).dispose();
    this.lit.geometry.dispose();
    (this.lit.material as THREE.Material).dispose();
    this.markerLabel.dispose();
    this.environment.dispose();
    this.renderer.dispose();
  }

  private stand(part: PlacedPart, kind: Kind3d | undefined): Entry {
    const model = kind?.build(modelProps(part));
    // Built from a reused outside not loaded yet: nothing until it has (then it's stood up), a marker if it can't be.
    if (kind?.preload && !model) {
      const key = `${part.kind}:${kind.key(modelProps(part))}`;
      const state = this.fetching.get(key);
      if (state !== 'failed') {
        if (state === undefined) this.fetch(key, part, kind);
        return this.waiting(part, kind);
      }
    }
    if (!kind || !model) return this.marker(part, kind);
    const placement = place(part, kind, model);
    kind.update?.(model, part, this.readings?.parts[part.id]);
    this.scene.add(placement.group);
    const glow = [...new Set(model.pickables.flatMap((mesh) => (Array.isArray(mesh.material) ? mesh.material : [mesh.material])))].filter(
      (material): material is THREE.MeshStandardMaterial => material instanceof THREE.MeshStandardMaterial,
    );
    for (const material of glow) {
      material.emissive.set(GLOW);
      material.emissiveIntensity = 0;
    }
    const top = outsideBox(placement.group).max.y;
    // Every mesh of the model: those in it now, and any piece that's out of it for the moment (a transistor's chip
    // in layers, sketched beside it only when asked for), so that one shown later is already in the lens's finish.
    const all = new Set<THREE.Mesh>(model.pickables);
    placement.group.traverse((object) => {
      if (object instanceof THREE.Mesh) all.add(object as THREE.Mesh);
    });
    const meshes = [...all];
    for (const mesh of meshes) {
      // What's inside is under what casts the part's shadow, and is drawn only when the board is looked through.
      const solid = !isLight(mesh.material) && !isInside(mesh);
      mesh.castShadow = solid;
      mesh.receiveShadow = solid;
      if (isInside(mesh)) mesh.visible = this.insidesShow(part.id);
    }
    const pose = { ...poseOf(part), lift: this.raisedBy(part) };
    const entry: Entry = {
      part,
      build: buildOf(part, kind),
      group: placement.group,
      kind,
      model,
      stems: [],
      glow,
      meshes,
      shown: pose,
      target: pose,
      top,
      closedTop: top,
      pins: new Map(),
      dirs: new Map(),
      box: new THREE.Box3(),
      batch: this.batchFor(part, kind, placement.group),
      resting: false,
    };
    this.setShown(entry, pose);
    for (const mesh of model.pickables) this.owner.set(mesh, entry);
    // Its batch has taken its own finishes by now: only then does it put on the lens's.
    this.dress(entry);
    // Built again while it's the one in focus (a setting changed its shape): as far apart as the one before it, its
    // pins where its pieces then are. (Its wires are laid again with everything else that's being stood up.)
    if (part.id === this.focus) {
      this.refocus(entry);
      if (model.pins.some((pin) => pin.piece !== undefined)) {
        entry.pins = pinsInWorld(part, kind, model);
        entry.stems = stemsOf(part, { pins: entry.pins });
        this.wiresStale = true;
      }
    }
    return entry;
  }

  /**
   * A place for a model among the resting parts of its kind, if it can be drawn that way: a model of plain meshes,
   * none of them mirrored (a copy can't be turned inside out), with as many pieces as the others of its kind.
   */
  private batchFor(part: PlacedPart, kind: Kind3d, group: THREE.Group): Entry['batch'] {
    const pieces = piecesOf(group);
    if (!pieces) return undefined;
    group.updateWorldMatrix(true, true);
    if (pieces.some((mesh) => mesh.matrixWorld.determinant() <= 0)) return undefined;
    const key = `${part.kind}:${kind.key(modelProps(part))}`;
    let of = this.batches.get(key);
    if (!of) {
      of = new KindBatch(this.batchLayer, pieces);
      if (this.lens === 'heat') of.setLook(this.look().copies);
      if (this.lens === 'xray') of.setLook(this.xray().copies, true);
      this.batches.set(key, of);
    }
    return of.pieces === pieces.length ? { of, key, place: of.take(), pieces } : undefined;
  }

  /** A resting part's pieces have moved (its shaft turned, it was put somewhere else): drawn again where they are now. */
  private redrawResting(entry: Entry): void {
    if (!entry.resting || !entry.batch) return;
    entry.group.updateMatrixWorld(true);
    if (entry.batch.of.show(entry.batch.place, entry.batch.pieces)) return;
    // One of its pieces has taken a shape of its own: from its own model, then.
    entry.resting = false;
    this.scene.add(entry.group);
  }

  /** Fetches what a kind's models are built from, then stands up every part of that kind still waiting for it. */
  private fetch(key: string, part: PlacedPart, kind: Kind3d): void {
    this.fetching.set(key, 'loading');
    const done = (state: 'failed' | undefined) => {
      if (this.disposed) return;
      if (state) this.fetching.set(key, state);
      else this.fetching.delete(key);
      for (const entry of [...this.entries.values()]) {
        if (entry.part.kind !== part.kind || entry.model) continue;
        this.drop(entry);
        this.entries.set(entry.part.id, this.stand(entry.part, entry.kind));
        this.modelsMoved++;
      }
      this.applyHandling();
      this.redraw();
    };
    kind.preload?.(part.props).then(
      () => {
        done(undefined);
      },
      () => {
        done('failed');
      },
    );
  }

  /** A part whose model is still loading: nothing on the table yet but its symbol. */
  private waiting(part: PlacedPart, kind: Kind3d): Entry {
    const group = new THREE.Group();
    group.name = part.id;
    this.scene.add(group);
    const pose = poseOf(part);
    return { part, build: buildOf(part, kind), group, kind, model: undefined, stems: [], glow: [], meshes: [], shown: pose, target: pose, top: 0, closedTop: 0, resting: false, ...NO_PINS() };
  }

  /** The same model, for a part that moved, turned, or changed in a way that doesn't change its shape (a knob turned). */
  private follow(entry: Entry, part: PlacedPart): void {
    entry.part = part;
    if (!entry.model) return;
    entry.kind?.update?.(entry.model, part, this.readings?.parts[part.id]);
    // Its pins' places on the board may have moved: the stems' ends go with them at once.
    this.setShown(entry, entry.shown);
  }

  /** Draws a model at a pose, its stems from where its pins now are. */
  private setShown(entry: Entry, pose: Pose3d): void {
    entry.shown = pose;
    if (!entry.model || !entry.kind) return;
    this.shadowsStale = true;
    this.wiresStale = true;
    setPose(entry.group, pose);
    entry.pins = pinsInWorld(entry.part, entry.kind, entry.model);
    entry.dirs = pinDirectionsInWorld(entry.part, entry.kind, entry.model);
    entry.box = outsideBox(entry.group);
    entry.stems = stemsOf(entry.part, { pins: entry.pins });
    this.redrawResting(entry);
  }

  /** Moves every model that isn't where it's going a step closer each frame, until all are there. A cut with "reduce motion". */
  private glide(): void {
    if (reducedMotion()) {
      for (const entry of this.entries.values()) if (entry.shown !== entry.target) this.setShown(entry, entry.target);
      return;
    }
    if (this.gliding) return;
    let last = performance.now();
    const step = (now: number) => {
      const k = 1 - Math.exp(-Math.min(now - last, 64) / GLIDE_MS);
      last = now;
      let moving = false;
      for (const entry of this.entries.values()) {
        const { shown, target } = entry;
        if (shown === target) continue;
        const next = {
          x: shown.x + (target.x - shown.x) * k,
          y: shown.y + (target.y - shown.y) * k,
          angle: shown.angle + wrap(target.angle - shown.angle) * k,
          lift: shown.lift + (target.lift - shown.lift) * k,
        };
        const there = Math.hypot(target.x - next.x, target.y - next.y, target.lift - next.lift) < 0.05 && Math.abs(wrap(target.angle - next.angle)) < 1e-3;
        this.setShown(entry, there ? target : next);
        if (!there) moving = true;
      }
      this.restem();
      this.rewire();
      this.restParts();
      this.placeHandle();
      this.redraw();
      this.gliding = moving ? requestAnimationFrame(step) : 0;
    };
    this.gliding = requestAnimationFrame(step);
  }

  /** A thin outline round the part's symbol, and a label under it: its symbol is on the table, but it has no model. */
  private marker(part: PlacedPart, kind: Kind3d | undefined): Entry {
    const { x, y, width, height } = CATALOG[part.kind].box;
    const corners = [
      { x, y },
      { x: x + width, y },
      { x: x + width, y: y + height },
      { x, y: y + height },
    ].map((corner) => rotate(corner, part.rotation));
    const group = new THREE.Group();
    group.name = part.id;
    group.position.set(part.x, this.raisedBy(part), part.y);
    const outline = new THREE.LineLoop(
      new THREE.BufferGeometry().setFromPoints(corners.map((c) => new THREE.Vector3(c.x, 0.5, c.y))),
      new THREE.LineDashedMaterial({ color: GLOW, dashSize: 6, gapSize: 4, transparent: true, opacity: 0.6 }),
    );
    outline.computeLineDistances();
    const below = Math.max(...corners.map((c) => c.y));
    const label = new THREE.Mesh(
      new THREE.PlaneGeometry(LABEL.width, LABEL.height).rotateX(-Math.PI / 2),
      new THREE.MeshBasicMaterial({ map: this.markerLabel, transparent: true, depthWrite: false, toneMapped: false }),
    );
    label.position.set(0, 0.5, below + LABEL.height);
    group.add(outline, label);
    this.scene.add(group);
    const pose = poseOf(part);
    return { part, build: buildOf(part, kind), group, kind, model: undefined, stems: [], glow: [], meshes: [], shown: pose, target: pose, top: 0, closedTop: 0, resting: false, ...NO_PINS() };
  }

  private drop(entry: Entry): void {
    this.scene.remove(entry.group);
    if (entry.batch) {
      entry.batch.of.give(entry.batch.place);
      // The last of its kind to go (the only 330 Ω resistor, set to another value): nothing's left to draw together.
      if (entry.batch.of.parts === 0) {
        entry.batch.of.dispose();
        this.batches.delete(entry.batch.key);
      }
    }
    this.shadowsStale = true;
    this.wiresStale = true;
    if (entry.model) {
      for (const mesh of entry.model.pickables) this.owner.delete(mesh);
      // Its own finishes back first: they're what it disposes of, and the lens's are everyone's.
      if (entry.worn) takeOff(entry.worn);
      entry.worn = undefined;
      entry.model.dispose();
    } else {
      entry.group.traverse((object) => {
        if (object instanceof THREE.Line || object instanceof THREE.Mesh) {
          (object.geometry as THREE.BufferGeometry).dispose();
          (object.material as THREE.Material).dispose();
        }
      });
    }
    this.entries.delete(entry.part.id);
    this.modelsMoved++;
  }

  /** The stems, with the 2D drawing traced: two sets of lines, a selected part's glowing. None without it. */
  private restem(): void {
    const plain: number[] = [];
    const lit: number[] = [];
    if (this.handling.stems) {
      for (const entry of this.entries.values()) {
        const into = this.selected.has(entry.part.id) ? lit : plain;
        for (const stem of entry.stems) into.push(...stemSegments(stem));
      }
    }
    this.stems.geometry.setAttribute('position', new THREE.Float32BufferAttribute(plain, 3));
    this.lit.geometry.setAttribute('position', new THREE.Float32BufferAttribute(lit, 3));
  }

  /** Where a wire runs along the table, end to end, as it's drawn now. */
  readonly routeOf = (wire: string): readonly Point[] | undefined => this.routes.get(wire);

  /** How high a part's model stands above the table at rest, drawing units: undefined while it has no model. */
  readonly topOf = (part: string): number | undefined => {
    const entry = this.entries.get(part);
    return entry?.model ? entry.top : undefined;
  };

  /** Goes up each time a model comes, goes or is built again: whoever draws from the models' heights drew from old ones. */
  private modelsMoved = 0;
  readonly modelsVersion = (): number => this.modelsMoved;

  /**
   * Goes up each time a wire comes to lie somewhere else, or goes: whoever draws from the routes (a selected wire's
   * bend handles, on the 2D board) drew from the old ones if this has changed since.
   */
  private routesMoved = 0;
  readonly routesVersion = (): number => this.routesMoved;
  /** A sum over where every pin's point is: different when any has moved. */
  private padsWhere = 0;

  /**
   * Where a wire meets a pin. A model's pin that goes down into the table can't be reached from above (its part is
   * over it), so the wire goes into the table beside the part instead, in line with the pin, as it would in the next
   * hole of a breadboard, a contact joining the two. Any other pin of a model (a motor's terminal, a battery's snap, a
   * pin of a part held up off the table) the wire meets itself, coming straight off it, then down to the table. A part
   * with no model, a ground or a tap: on the table, where its 2D pin is.
   */
  private endOf(ref: PinRef): WireEndHere | undefined {
    const part = this.partsById.get(ref.part);
    if (!part) return undefined;
    const entry = this.entries.get(ref.part);
    const pin = entry?.pins.get(ref.pin);
    const along = entry?.dirs.get(ref.pin);
    const facing = part.kind === 'junction' || part.kind === 'hole' ? undefined : pinFacing(part, ref.pin);
    if (entry?.model && pin && along) {
      if (pin.y > 0.5 || along.y > -0.5) {
        const off = pin.clone().addScaledVector(along, OFF_PIN);
        const flat = new THREE.Vector2(along.x, along.z);
        const out = flat.length() > 0.3 ? { x: flat.x / flat.length(), y: flat.y / flat.length() } : facing;
        return { table: { at: { x: off.x, y: off.z }, facing: out }, lead: [pin.clone(), off] };
      }
      const outward = new THREE.Vector3(facing?.x ?? 0, 0, facing?.y ?? 1).normalize();
      const hole = pin.clone().addScaledVector(outward, exitDistance(entry.box, pin, outward) + HOLE);
      // On a circuit board, the hole beside it is in the board's top.
      hole.y = this.topAt(hole.x, hole.z);
      return {
        table: { at: { x: hole.x, y: hole.z }, facing },
        lead: [hole],
        contact: [new THREE.Vector3(pin.x, hole.y + 0.15, pin.z), new THREE.Vector3(hole.x, hole.y + 0.15, hole.z)],
      };
    }
    // A part with no model (a ground, a tap, a wire's end in a board's hole): where its 2D pin is, on whatever's there.
    const pad = pinAt(part, ref.pin);
    return { table: { at: pad, facing }, lead: [new THREE.Vector3(pad.x, this.topAt(pad.x, pad.y), pad.y)] };
  }

  /**
   * Every wire as a jumper in 3D: lying on the table along its clean route (or its bends), hopping over the wires drawn
   * before it where it crosses them; rebuilt only where that changed. Taps get a blob of solder.
   */
  private rewire(): void {
    this.wiresStale = false;
    const seen = new Set<string>();
    const contacts: number[] = [];
    // While anything is on the move (a part held, or gliding to its place), the wires are laid again every frame, and
    // only the ones that move with it look for room (WireLayout).
    // The same while a part in focus is half-way apart, its terminals on the move with their pieces.
    let loose = this.handling.held.size > 0 || this.riding;
    for (const entry of this.entries.values()) if (entry.shown !== entry.target) loose = true;
    const pass = this.layout.begin(
      this.wires.map((wire) => wire.id),
      loose,
    );
    for (const wire of this.wires) {
      const drawn = this.wire3d.get(wire.id);
      // Its ends and its route along the table: as they were, unless a part it ends on has moved, or its bends have, or
      // the circuit boards have (an end in a hole is up on its board's top: laid before the boards were, it's not).
      const from = [this.partsById.get(wire.a.part), this.entries.get(wire.a.part)?.pins, this.partsById.get(wire.b.part), this.entries.get(wire.b.part)?.pins, wire.bends3d, this.circuitBoards];
      const same = drawn?.from.every((was, i) => was === from[i]) ?? false;
      const a = same && drawn ? drawn.a : this.endOf(wire.a);
      const b = same && drawn ? drawn.b : this.endOf(wire.b);
      if (!a || !b) {
        pass.skip(wire.id);
        continue;
      }
      seen.add(wire.id);
      for (const contact of [a.contact, b.contact]) if (contact) contacts.push(...contact[0].toArray(), ...contact[1].toArray());
      const route = same && drawn ? drawn.route : tableRoute(a.table, b.table, wire.bends3d);
      // Where it lies: beside the wires laid before it wherever its route would put it right on one (two wires out of
      // one pin would be drawn as one), and hopping over the ones it crosses. A wire bent by hand lies where it was put.
      const { lying, hops } = pass.lay(wire.id, route, wire.bends3d !== undefined);
      this.routes.set(wire.id, lying);
      if (same && drawn && samePoints(drawn.lying, lying) && sameHops(drawn.hops, hops)) continue;
      if (!drawn || !samePoints(drawn.lying, lying)) this.routesMoved++;
      // Both its ends up on a board (raised on standoffs, say): it's held up there, and doesn't hang down to the table.
      const floor = Math.min(this.floorUnder(wire.a), this.floorUnder(wire.b));
      const curve = roundedCurve(wirePoints(a.lead, lying, b.lead, hops, onFloor(this.ground, floor)));
      const points = tubePoints(curve);
      const box = new THREE.Box3().setFromPoints(points).expandByScalar(WIRE_RADIUS);
      const laidOut = { from, a, b, route, lying, hops, curve, length: curve.getLength(), points, tube: tubeThrough(points, this.wireRadius()), box, changed: true };
      if (drawn) Object.assign(drawn, laidOut);
      else this.wire3d.set(wire.id, { ...laidOut, own: undefined, glow: undefined });
    }
    for (const [id, drawn] of [...this.wire3d]) {
      if (seen.has(id)) continue;
      this.shadowsStale = true;
      this.routes.delete(id);
      this.routesMoved++;
      this.unsettle(drawn);
      this.undraw(drawn);
      this.wire3d.delete(id);
      this.wireSteps.delete(id);
    }
    // A wire that has changed is drawn on its own for as long as it may change again next frame: while anything is
    // still gliding to its place, or a part is being held (its own wires move with it, and the wires they sweep
    // across hop in new places). After that it joins the settled ones.
    for (const wire of this.wires) {
      const drawn = this.wire3d.get(wire.id);
      if (!drawn || (!drawn.changed && !drawn.own)) continue;
      if (drawn.changed) {
        // Its tube is a new one: the old one comes out of the settled mesh, if it was in it.
        this.shadowsStale = true;
        this.unsettle(drawn);
        this.undraw(drawn);
        drawn.changed = false;
      }
      // Made while the others are stepped aside, it's drawn on its own too: they're out of sight, it isn't.
      const alone = loose || this.madeAside(wire.id);
      if (alone && !drawn.own) {
        drawn.own = new THREE.Mesh(tubeGeometry(drawn.tube), this.wireFinish());
        drawn.own.castShadow = true;
        drawn.own.receiveShadow = true;
        drawn.own.frustumCulled = false;
        drawn.own.name = wire.id;
        this.layerOf(wire.id).add(drawn.own);
      } else if (!alone) {
        // Joining the settled ones (again, or for the first time): their mesh is made anew.
        this.undraw(drawn);
        this.settledStale = true;
      }
    }
    if (this.settledStale) this.settle();
    this.contacts.geometry.setAttribute('position', new THREE.Float32BufferAttribute(contacts, 3));
    // Solder where wires join at a tap.
    const taps = [...this.partsById.values()].filter((p) => p.kind === 'junction' && this.wires.some((w) => w.a.part === p.id || w.b.part === p.id));
    const matrix = new THREE.Matrix4();
    taps.slice(0, this.blobs.instanceMatrix.count).forEach((tap, i) => {
      const at = pinAt(tap, 'pin');
      this.blobs.setMatrixAt(i, matrix.makeTranslation(at.x, LYING, at.y));
    });
    this.blobs.count = Math.min(taps.length, this.blobs.instanceMatrix.count);
    this.blobs.instanceMatrix.needsUpdate = true;
    this.glowWires();
    this.flow();
    // Every model pin's point, where a wire joins it: in the hole beside its part, or on the pin itself.
    this.pads = [];
    let where = 0;
    for (const entry of this.entries.values()) {
      if (!entry.model || !entry.kind) continue;
      for (const pin of Object.keys(entry.kind.pins(modelProps(entry.part)))) {
        const end = this.endOf({ part: entry.part.id, pin });
        if (!end) continue;
        const at = end.lead[0].clone().setY(Math.max(end.lead[0].y, PAD_RADIUS * 0.6));
        this.pads.push({ part: entry.part.id, pin, at });
        where += at.x * 3 + at.y * 5 + at.z * 7;
      }
    }
    // A pin's point somewhere else than it was (its part moved, with no wire on it to say so): a meter's lead that's
    // on it is drawn from where it is, as a wire's bend handles are.
    if (where !== this.padsWhere) {
      this.padsWhere = where;
      this.routesMoved++;
    }
    this.showPads();
    this.recable();
  }

  /** Where a model's cable leaves it, or its socket's mouth is (`key`, and `${key}In` a little inside), in the world. */
  private portOf(part: string, key: string): { readonly at: THREE.Vector3; readonly out: THREE.Vector3 } | undefined {
    const anchors = this.entries.get(part)?.model?.anchors;
    const at = anchors?.[key];
    const inside = anchors?.[`${key}In`];
    if (!at || !inside) return undefined;
    at.updateWorldMatrix(true, false);
    inside.updateWorldMatrix(true, false);
    const where = at.getWorldPosition(new THREE.Vector3());
    return { at: where, out: where.clone().sub(inside.getWorldPosition(new THREE.Vector3())).normalize() };
  }

  /**
   * Each USB-C cable (kinds/usb/cable.ts): out of its owner (a power bank's port, a plug lead's sleeve), down onto
   * the table, along it and up into the back of its plug, the plug's nose in the socket's mouth. Out of any socket, a
   * plug lead's plug lies on the table a little way out from it. Laid again with the wires.
   */
  private recable(): void {
    for (const child of [...this.cableLayer.children]) {
      this.cableLayer.remove(child);
      if (child instanceof THREE.Mesh) (child.geometry as THREE.BufferGeometry).dispose();
    }
    const long = PLUG.long * UNITS_PER_MM;
    const thick = PLUG.thick * UNITS_PER_MM;
    const radius = (PLUG.cable / 2) * UNITS_PER_MM;
    const onTable = (p: THREE.Vector3, up: number) => p.clone().setY(this.topAt(p.x, p.z) + up);
    for (const cable of cablesOf({ parts: [...this.partsById.values()], wires: this.wiresIn })) {
      const from = this.portOf(cable.owner, 'cable');
      if (!from) continue;
      const to = cable.socket === undefined ? undefined : this.portOf(cable.socket, 'mouth');
      if (cable.socket !== undefined && !to) continue;
      const level = new THREE.Vector3(from.out.x, 0, from.out.z).normalize();
      const nose = to ? to.at : onTable(from.at.clone().addScaledVector(level, long + 20 * UNITS_PER_MM), thick / 2);
      const out = to ? to.out : level.clone().negate();
      const back = nose.clone().addScaledVector(out, long);
      const plug = new THREE.Mesh(new THREE.BoxGeometry(long, thick, PLUG.wide * UNITS_PER_MM), this.cableFinish);
      plug.quaternion.setFromUnitVectors(new THREE.Vector3(1, 0, 0), out);
      plug.position.copy(nose).addScaledVector(out, long / 2);
      const reach = Math.min(30 * UNITS_PER_MM, from.at.distanceTo(back) / 3);
      const leaving = from.at.clone().addScaledVector(from.out, reach);
      const arriving = back.clone().addScaledVector(out, reach);
      const points = [from.at, leaving, onTable(leaving.clone().lerp(arriving, 0.3), radius), onTable(leaving.clone().lerp(arriving, 0.7), radius), arriving, back];
      const tube = new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(points, false, 'centripetal'), 80, radius, 10, false), this.cableFinish);
      for (const mesh of [plug, tube]) {
        mesh.castShadow = true;
        mesh.receiveShadow = true;
        this.cableLayer.add(mesh);
      }
    }
    this.shadowsStale = true;
  }

  /**
   * The wires drawn on their own, each in its signal's colour, and the selected ones glowing: a selected wire is drawn
   * once more, lit up, a hair in front of itself.
   */
  private glowWires(): void {
    for (const [id, drawn] of this.wire3d) {
      const colour = this.wireColourOf(id);
      drawn.own?.material.color.set(colour);
      const selected = this.handling.selectedWires.has(id);
      if (selected && !drawn.glow) {
        const material = materialOf(colour, 0, 0.45);
        material.emissive.set(GLOW);
        material.emissiveIntensity = WIRE_GLOW;
        material.polygonOffset = true;
        material.polygonOffsetFactor = -2;
        material.polygonOffsetUnits = -2;
        drawn.glow = new THREE.Mesh(tubeGeometry(drawn.tube), material);
        drawn.glow.frustumCulled = false;
        drawn.glow.name = `${id} selected`;
        this.tubes.add(drawn.glow);
      } else if (!selected && drawn.glow) {
        this.tubes.remove(drawn.glow);
        drawn.glow.geometry.dispose();
        drawn.glow.material.dispose();
        drawn.glow = undefined;
      }
      drawn.glow?.material.color.set(colour);
    }
  }

  /** Takes a wire's own meshes away: the one it's drawn in while it's changing, and its glow. (It's still a wire.) */
  private undraw(drawn: Wire3d): void {
    for (const mesh of [drawn.own, drawn.glow]) {
      if (!mesh) continue;
      mesh.removeFromParent();
      mesh.geometry.dispose();
      mesh.material.dispose();
    }
    drawn.own = undefined;
    drawn.glow = undefined;
  }

  /**
   * Takes a wire out of the settled wires' mesh without making the mesh again: its triangles there are squashed to
   * nothing. (The mesh is made anew once the wires stop changing; making it for every wire a dragged part's wires
   * sweep across would be most of a frame, every frame.)
   */
  private unsettle(drawn: Wire3d): void {
    const span = drawn.settled;
    const index = this.settled.geometry.getIndex();
    drawn.settled = undefined;
    if (!span || !index) return;
    (index.array as Uint32Array).fill(0, span.from, span.from + span.corners);
    index.addUpdateRange(span.from, span.corners);
    index.needsUpdate = true;
    this.shadowsStale = true;
  }

  /** Makes the one mesh of every settled wire again: their tubes end to end, each corner in its wire's colour. */
  private settle(): void {
    this.settledStale = false;
    this.shadowsStale = true;
    let numbers = 0;
    let corners = 0;
    for (const drawn of this.wire3d.values()) {
      if (drawn.own) continue;
      numbers += drawn.tube.positions.length;
      corners += drawn.tube.indices.length;
    }
    const positions = new Float32Array(numbers);
    const normals = new Float32Array(numbers);
    const colours = new Float32Array(numbers);
    const indices = new Uint32Array(corners);
    const colour = new THREE.Color();
    let at = 0;
    let k = 0;
    for (const [id, drawn] of this.wire3d) {
      drawn.settled = undefined;
      if (drawn.own) continue;
      const tube = drawn.tube;
      drawn.settled = { from: k, corners: tube.indices.length, first: at / 3, points: tube.positions.length / 3 };
      positions.set(tube.positions, at);
      normals.set(tube.normals, at);
      colour.set(this.wireColourOf(id));
      for (let i = at; i < at + tube.positions.length; i += 3) {
        colours[i] = colour.r;
        colours[i + 1] = colour.g;
        colours[i + 2] = colour.b;
      }
      const first = at / 3;
      for (const corner of tube.indices) indices[k++] = corner + first;
      at += tube.positions.length;
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geometry.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
    geometry.setAttribute('color', new THREE.BufferAttribute(colours, 3));
    geometry.setIndex(new THREE.BufferAttribute(indices, 1));
    this.settled.geometry.dispose();
    this.settled.geometry = geometry;
    this.settled.visible = corners > 0;
  }

  /**
   * The pins' points to draw: those of the parts being pointed at or selected, or all of them while a wire is being
   * drawn. Then the wire being drawn, from its first pin to the pointer, or to the pin it would land on.
   */
  private showPads(): void {
    const { pads, draft } = this.handling;
    const shown = this.pads.filter((pad) => pads === 'all' || pads.has(pad.part));
    if (shown.length > this.padDots.instanceMatrix.count) {
      this.wireLayer.remove(this.padDots);
      this.padDots.geometry.dispose();
      (this.padDots.material as THREE.Material).dispose();
      this.padDots = padMesh(shown.length * 2);
      (this.padDots.material as THREE.MeshBasicMaterial).color.set(this.glowColour());
      this.wireLayer.add(this.padDots);
    }
    const matrix = new THREE.Matrix4();
    shown.forEach((pad, i) => {
      this.padDots.setMatrixAt(i, matrix.makeTranslation(pad.at));
    });
    this.padDots.count = shown.length;
    this.padDots.instanceMatrix.needsUpdate = true;

    const padOf = (ref: PinRef | undefined) => ref && this.pads.find((pad) => pad.part === ref.part && pad.pin === ref.pin)?.at;
    const tableOf = (ref: PinRef | undefined) => {
      const part = ref && this.partsById.get(ref.part);
      const on = part && pinAt(part, ref.pin);
      return on && new THREE.Vector3(on.x, 1, on.y);
    };
    const spot = (at: { readonly x: number; readonly y: number; readonly up: number } | undefined) => at && new THREE.Vector3(at.x, at.up + 1, at.y);
    const from = draft && (spot(draft.fromSpot) ?? padOf(draft.from) ?? tableOf(draft.from));
    const to = draft && (spot(draft.toSpot) ?? padOf(draft.to) ?? tableOf(draft.to) ?? new THREE.Vector3(draft.at.x, 1, draft.at.y));
    this.draftLine.visible = from !== undefined && to !== undefined;
    if (from && to) this.draftLine.geometry.setFromPoints([from, to]);
  }

  /** Points the sun's shadows at the board: its camera round everything standing on it, the catcher under all of it. */
  private fitShadow(): void {
    const box = new THREE.Box3();
    for (const entry of this.entries.values()) if (entry.model) box.union(entry.box);
    for (const wire of this.wire3d.values()) box.union(wire.box);
    for (const part of this.partsById.values()) box.expandByPoint(new THREE.Vector3(part.x, 0, part.y));
    if (box.isEmpty()) box.set(new THREE.Vector3(-200, 0, -200), new THREE.Vector3(200, 50, 200));
    const middle = box.getCenter(new THREE.Vector3());
    middle.y = 0;
    const size = box.getSize(new THREE.Vector3());
    // Wide enough for the shadows of the tallest things, cast long by a low sun.
    const reach = Math.max(size.x, size.z) / 2 + size.y / Math.tan(Math.max((this.light.elevation * Math.PI) / 180, 0.2)) + 40;
    const towards = new THREE.Vector3(...towardsSun(this.light));
    this.sun.target.position.copy(middle);
    this.sun.position.copy(middle).addScaledVector(towards, reach * 2);
    this.shadowsStale = true;
    const camera = this.sun.shadow.camera;
    camera.left = -reach;
    camera.right = reach;
    camera.top = reach;
    camera.bottom = -reach;
    camera.near = 1;
    camera.far = reach * 4;
    camera.updateProjectionMatrix();
    this.sun.target.updateMatrixWorld();
    this.catcher.position.set(middle.x, 0.02, middle.z);
    this.catcher.scale.set(reach * 2.5, 1, reach * 2.5);
  }
}

/**
 * The handle that raises and lowers a selected part: a glowing up-and-down arrow, about 30 drawing units tall, its
 * foot at its origin. Drawn over everything (it's small, and should never be lost behind a model), and found by a
 * fatter, unseen cylinder round it, so it's easy to take hold of.
 */
function raiseHandle() {
  const material = new THREE.MeshBasicMaterial({ color: GLOW, transparent: true, opacity: 0.95, depthTest: false, toneMapped: false });
  const down = new THREE.ConeGeometry(4.5, 7, 24).rotateX(Math.PI).translate(0, 3.5, 0);
  const stem = new THREE.CylinderGeometry(1, 1, 16, 12).translate(0, 15, 0);
  const up = new THREE.ConeGeometry(4.5, 7, 24).translate(0, 26.5, 0);
  const fat = new THREE.CylinderGeometry(10, 10, 36, 12).translate(0, 15, 0);
  const group = new THREE.Group();
  group.visible = false;
  for (const geometry of [down, stem, up]) {
    const mesh = new THREE.Mesh(geometry, material);
    mesh.renderOrder = 10;
    group.add(mesh);
  }
  const grip = new THREE.Mesh(fat, new THREE.MeshBasicMaterial({ visible: false }));
  group.add(grip);
  return {
    group,
    grip,
    dispose() {
      for (const geometry of [down, stem, up, fat]) geometry.dispose();
      material.dispose();
      (grip.material as THREE.Material).dispose();
    },
  };
}

/** A part with no model has no pins in 3D. */
const NO_PINS = () => ({ pins: new Map<string, THREE.Vector3>(), dirs: new Map<string, THREE.Vector3>(), box: new THREE.Box3() });

/** How far from a point inside a box, along a flat direction, to the box's edge. */
function exitDistance(box: THREE.Box3, from: THREE.Vector3, along: THREE.Vector3): number {
  const reach = (low: number, high: number, at: number, step: number) => (step > 1e-6 ? (high - at) / step : step < -1e-6 ? (low - at) / step : Infinity);
  const distance = Math.min(reach(box.min.x, box.max.x, from.x, along.x), reach(box.min.z, box.max.z, from.z, along.z));
  return Number.isFinite(distance) ? Math.max(distance, 0) : 0;
}

/** Whether two wires' hops are in the same places, to a hundredth of a run. */
function samePoints(a: readonly Point[], b: readonly Point[]): boolean {
  return a === b || (a.length === b.length && a.every((point, i) => point.x === b[i].x && point.y === b[i].y));
}

function sameHops(a: readonly (readonly number[])[], b: readonly (readonly number[])[]): boolean {
  return a.length === b.length && a.every((run, i) => run.length === b[i].length && run.every((t, k) => Math.abs(t - b[i][k]) < 0.005));
}

/** A tube as a mesh's geometry. */
function tubeGeometry(tube: Tube): THREE.BufferGeometry {
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(tube.positions, 3));
  geometry.setAttribute('normal', new THREE.BufferAttribute(tube.normals, 3));
  geometry.setIndex(new THREE.BufferAttribute(tube.indices, 1));
  return geometry;
}

/** A plain material: a wire's insulation (plastic), or solder (metal). */
function materialOf(colour: string, metalness: number, roughness: number): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({ color: colour, metalness, roughness });
}

/** Room for `count` of current's dots: glowing beads, drawn over the wires they ride on. */
function dotMesh(count: number): THREE.InstancedMesh {
  const dots = new THREE.InstancedMesh(new THREE.SphereGeometry(DOT_RADIUS, 12, 8), new THREE.MeshBasicMaterial({ color: GLOW, toneMapped: false }), count);
  dots.count = 0;
  dots.frustumCulled = false;
  return dots;
}

/** Room for `count` pins' points: small glowing dots, seen through whatever stands in front of them. */
function padMesh(count: number): THREE.InstancedMesh {
  const material = new THREE.MeshBasicMaterial({ color: GLOW, toneMapped: false, depthTest: false, transparent: true, opacity: 0.9 });
  const pads = new THREE.InstancedMesh(new THREE.SphereGeometry(PAD_RADIUS, 12, 8), material, count);
  pads.count = 0;
  pads.frustumCulled = false;
  pads.renderOrder = 8;
  return pads;
}

/** A line of text, drawn once into a texture: the "no model yet" label. */
function labelTexture(text: string): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 1024;
  canvas.height = 128;
  const g = canvas.getContext('2d');
  if (g) {
    g.font = '600 64px "Geist Variable", system-ui, sans-serif';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillStyle = GLOW;
    g.fillText(text.toUpperCase(), 512, 64);
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 4;
  return texture;
}
