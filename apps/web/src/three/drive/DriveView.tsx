/**
 * The Drive window: the car on its floor, in 3D, as the simulation moves it (sim/car.ts). The car is the chassis and
 * what rides on it (car/make.ts), each part its own model at its true size (three/board/registry.ts), the whole
 * posed where the engine's Vehicle says it is. Its floor is the arena: a wooden room with a cone in it.
 *
 * Millimetres throughout, y up. The floor's own x and y (the Vehicle's, metres) are the world's x and −z, so a car
 * turning left, seen from above, turns anticlockwise here too.
 */
import { CameraControls } from '@react-three/drei';
import { Canvas, useFrame, useThree } from '@react-three/fiber';
import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import * as THREE from 'three';
import type { WheelReading } from '@bench/engine';
import type { Board, PlacedPart } from '../../builder/board';
import { carOf, type CarPlan } from '../../car/make';
import { boardThickness, boardTop, stackOnChassis } from '../../layout/boards';
import { isOver, layoutOf, type CircuitBoardDoc } from '../../layout/doc';
import type { BoardSim } from '../../sim';
import { ARENA } from '../../sim/car';
import { modelProps, type Kind3d } from '../board/kind3d';
import { place } from '../board/place';
import { KIND3D } from '../board/registry';
import { MM_PER_UNIT, UNITS_PER_MM } from '../board/scale';
import { slabFor } from '../board/slabs';
import type { Model3d } from '../core/model';
import { wheelMesh, WHEEL_RADIUS, WHEEL_WIDTH } from '../car/wheel';
import { YouPanel } from './YouPanel';

type Camera = 'chase' | 'top' | 'orbit';

const WHEEL_R = WHEEL_RADIUS;
const WHEEL_W = WHEEL_WIDTH;
/** The room's walls, drawn: 100 mm high, 20 mm thick. A cone: 90 mm high (drawn: no maker's). */
const WALL = { high: 100, thick: 20 } as const;
const CONE_HIGH = 90;

/** A model on the car, and what it needs to follow the circuit. */
interface Rider {
  readonly part: PlacedPart;
  readonly kind: Kind3d;
  readonly model: Model3d;
}

interface BuiltCar {
  readonly root: THREE.Group;
  readonly riders: readonly Rider[];
  /** Each wheel's two pivots: turned to steer about the upright, spun about its axle. */
  readonly wheels: readonly { readonly name: string; readonly steer: THREE.Group; readonly spin: THREE.Group }[];
}

/** Where a part stands, drawing units above the table under the car: on the board it's in, or on whatever's under it. */
function liftOf(part: PlacedPart, boards: readonly CircuitBoardDoc[]): number {
  if (part.onBoard !== undefined) {
    const doc = boards.find((one) => one.id === part.onBoard);
    return ((part.raised ?? 0) + (doc ? boardTop(doc) : 0)) * UNITS_PER_MM;
  }
  const at = { x: part.x * MM_PER_UNIT, y: part.y * MM_PER_UNIT };
  let top = 0;
  for (const doc of boards) if (isOver(doc, at)) top = Math.max(top, boardTop(doc));
  return ((part.raised ?? 0) + top) * UNITS_PER_MM;
}

/** The car's model: the chassis, the boards and parts on it, its wheels. Undefined parts wait for their models to load. */
function buildCar(board: Board, plan: CarPlan, onLoaded: () => void): BuiltCar {
  const root = new THREE.Group();
  const deck = new THREE.Group();
  deck.position.y = plan.deck - boardThickness(plan.chassis);
  const turn = new THREE.Group();
  turn.rotation.y = Math.atan2(plan.frame.forward.y, plan.frame.forward.x);
  const shift = new THREE.Group();
  shift.position.set(-plan.frame.origin.x, 0, -plan.frame.origin.y);
  const units = new THREE.Group();
  units.scale.setScalar(MM_PER_UNIT);
  root.add(deck);
  deck.add(turn);
  turn.add(shift);
  shift.add(units);

  const onCar = new Set([plan.chassis.id, ...plan.boards]);
  const boards = stackOnChassis(layoutOf(board).boards).filter((doc) => onCar.has(doc.id));
  for (const doc of boards) units.add(slabFor(doc));

  const riders: Rider[] = [];
  const ids = new Set(plan.riders);
  for (const part of board.parts) {
    // The axle's wheels are drawn below, with the motors': all four turning as the car rolls.
    if (!ids.has(part.id) || part.kind === 'axle') continue;
    const kind = KIND3D[part.kind];
    if (!kind) continue;
    const props = modelProps(part);
    const model = kind.build(props);
    if (!model) {
      void kind.preload?.(props).then(onLoaded);
      continue;
    }
    const { group } = place(part, kind, model);
    group.position.y = liftOf(part, boards);
    group.traverse((object) => {
      object.castShadow = true;
    });
    units.add(group);
    riders.push({ part, kind, model });
  }

  // The wheels, in the car's own frame: x forwards, its left along −z.
  const wheels = plan.wheels.map((wheel) => {
    const steer = new THREE.Group();
    steer.position.set(wheel.at.x * 1000, WHEEL_R, -wheel.at.y * 1000);
    const spin = new THREE.Group();
    spin.add(wheelMesh());
    steer.add(spin);
    root.add(steer);
    return { name: wheel.name, steer, spin };
  });
  // The steering axle's beam, between its two wheels.
  const steered = plan.wheels.filter((wheel) => wheel.role === 'steered');
  if (steered.length === 2) {
    const [a, b] = steered;
    const beam = new THREE.Mesh(new THREE.BoxGeometry(8, 6, Math.abs(a.at.y - b.at.y) * 1000 - WHEEL_W), new THREE.MeshStandardMaterial({ color: '#3a3f47', roughness: 0.5 }));
    beam.position.set(a.at.x * 1000, WHEEL_R, -((a.at.y + b.at.y) / 2) * 1000);
    beam.castShadow = true;
    root.add(beam);
  }
  return { root, riders, wheels };
}

/** How wide a floorboard is, mm (drawn). */
const PLANK = 120;

/** A wooden floor's boards, as a picture: each a slightly different brown, running along the room. */
function planksFor(width: number, depth: number): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  const k = 0.25;
  canvas.width = Math.round(width * k);
  canvas.height = Math.round(depth * k);
  const ctx = canvas.getContext('2d');
  if (ctx) {
    const tones = ['#b08a5c', '#a98457', '#b5905f', '#a7825a', '#b28c5e'];
    for (let y = 0, i = 0; y < depth; y += PLANK, i++) {
      ctx.fillStyle = tones[i % tones.length];
      ctx.fillRect(0, y * k, canvas.width, PLANK * k);
      ctx.fillStyle = '#8d6c45';
      ctx.fillRect(0, y * k, canvas.width, 1);
      // Where one board ends and the next begins along it.
      for (let x = ((i * 733) % 900) + 300; x < width; x += 1200) ctx.fillRect(x * k, y * k, 1, PLANK * k);
    }
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 4;
  return texture;
}

/** The room: its floor, walls and cones. */
function Room() {
  const { floor, walls } = useMemo(() => {
    const xs = ARENA.walls.flatMap((wall) => [wall.from.x, wall.to.x]);
    const ys = ARENA.walls.flatMap((wall) => [wall.from.y, wall.to.y]);
    const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
    return {
      floor: { x: ((x0 + x1) / 2) * 1000, z: -((y0 + y1) / 2) * 1000, width: (x1 - x0) * 1000, depth: (y1 - y0) * 1000 },
      walls: ARENA.walls.map((wall) => {
        const dx = wall.to.x - wall.from.x;
        const dy = wall.to.y - wall.from.y;
        return {
          x: ((wall.from.x + wall.to.x) / 2) * 1000,
          z: -((wall.from.y + wall.to.y) / 2) * 1000,
          long: Math.hypot(dx, dy) * 1000 + WALL.thick,
          angle: Math.atan2(dy, dx),
        };
      }),
    };
  }, []);
  const planks = useMemo(() => planksFor(floor.width, floor.depth), [floor.width, floor.depth]);
  return (
    <>
      <mesh rotation-x={-Math.PI / 2} position={[floor.x, 0, floor.z]} receiveShadow>
        <planeGeometry args={[floor.width, floor.depth]} />
        <meshStandardMaterial map={planks} roughness={0.85} />
      </mesh>
      {walls.map((wall, i) => (
        <mesh key={i} position={[wall.x, WALL.high / 2, wall.z]} rotation-y={wall.angle} castShadow receiveShadow>
          <boxGeometry args={[wall.long, WALL.high, WALL.thick]} />
          <meshStandardMaterial color="#e9e6df" roughness={0.9} />
        </mesh>
      ))}
      {ARENA.cones.map((cone, i) => (
        <mesh key={i} position={[cone.at.x * 1000, CONE_HIGH / 2, -cone.at.y * 1000]} castShadow>
          <coneGeometry args={[cone.radius * 1000, CONE_HIGH, 32]} />
          <meshStandardMaterial color="#f26b1d" roughness={0.6} />
        </mesh>
      ))}
    </>
  );
}

/** The car, posed where the simulation has it each frame; its wheels and parts following the circuit. */
function Car({ board, plan, sim }: { readonly board: Board; readonly plan: CarPlan; readonly sim: BoardSim }) {
  const [loaded, setLoaded] = useState(0);
  const built = useMemo(
    () =>
      buildCar(board, plan, () => {
        setLoaded((n) => n + 1);
      }),
    // A model that's loaded since means building it again.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [board, plan, loaded],
  );
  // The car as built, for the frame loop to pose: three.js objects, moved every frame, not React state.
  const live = useRef(built);
  useEffect(() => {
    live.current = built;
  }, [built]);
  useFrame(() => {
    poseCar(live.current, sim);
  });
  return <primitive object={built.root} />;
}

/** Puts the car where the simulation has it, its wheels turned and spun, and its parts following the circuit. */
function poseCar(built: BuiltCar, sim: BoardSim): void {
  const snapshot = sim.getSnapshot();
  const vehicle = snapshot.vehicle;
  if (vehicle) {
    built.root.position.set(vehicle.pose.x * 1000, 0, -vehicle.pose.y * 1000);
    built.root.rotation.y = vehicle.pose.heading;
    const byName = new Map<string, WheelReading>(vehicle.wheels.map((wheel) => [wheel.name, wheel]));
    for (const wheel of built.wheels) {
      const reading = byName.get(wheel.name);
      if (!reading) continue;
      wheel.steer.rotation.y = reading.steer;
      wheel.spin.rotation.z = -reading.turned;
    }
  }
  for (const rider of built.riders) rider.kind.update?.(rider.model, rider.part, snapshot.parts[rider.part.id]);
}

/**
 * How low Look around goes, from straight down: about 14° above level at the lowest, so the camera stays above the
 * floor and mostly sees over the room's walls (100 mm) to the car.
 */
const LOWEST_LOOK = Math.PI * 0.42;

/**
 * Where the camera is: behind and above the car, following it; straight down on the room; or wherever you turn it.
 * Looking around, it's aimed at the car once, from where it was; after that it's carried along as far as the car
 * moves, so how you've turned, zoomed and panned it stays yours while the car drives off.
 */
function CameraRig({ mode, sim }: { readonly mode: Camera; readonly sim: BoardSim }) {
  const { camera, invalidate } = useThree();
  const controls = useRef<CameraControls>(null);
  const smooth = useRef<THREE.Vector3 | undefined>(undefined);
  // Where the car was when the view last moved with it; undefined until Look around has aimed at it.
  const followed = useRef<THREE.Vector3 | undefined>(undefined);
  useEffect(() => {
    followed.current = undefined;
  }, [mode]);
  useFrame((_, delta) => {
    const pose = sim.getSnapshot().vehicle?.pose;
    const car = new THREE.Vector3((pose?.x ?? 1.5) * 1000, 40, -(pose?.y ?? 1) * 1000);
    if (mode === 'orbit') {
      const look = controls.current;
      if (!look) return;
      if (followed.current === undefined) {
        void look.setLookAt(camera.position.x, camera.position.y, camera.position.z, car.x, car.y, car.z, false);
        followed.current = car;
        invalidate();
        return;
      }
      if (car.equals(followed.current)) return;
      const target = look.getTarget(new THREE.Vector3(), true).add(car).sub(followed.current);
      void look.moveTo(target.x, target.y, target.z, false);
      followed.current = car;
      invalidate();
      return;
    }
    if (mode === 'top') {
      camera.position.set(1500, 3200, -1000);
      camera.lookAt(1500, 0, -1000);
      return;
    }
    const heading = pose?.heading ?? 0;
    const want = new THREE.Vector3(car.x - Math.cos(heading) * 480, 260, car.z + Math.sin(heading) * 480);
    smooth.current ??= want.clone();
    smooth.current.lerp(want, Math.min(1, delta * 4));
    camera.position.copy(smooth.current);
    camera.lookAt(car);
  });
  return mode === 'orbit' ? <CameraControls ref={controls} makeDefault minDistance={150} maxDistance={4000} maxPolarAngle={LOWEST_LOOK} /> : null;
}

/** Keeps drawing while the simulation moves on: a frame each time it says something changed. */
function Follow({ sim }: { readonly sim: BoardSim }) {
  const invalidate = useThree((state) => state.invalidate);
  useEffect(() => sim.subscribe(invalidate), [sim, invalidate]);
  return null;
}

const speedText = (metres: number) => `${metres.toFixed(2)} m/s`;

export default function DriveView({ board, sim }: { readonly board: Board; readonly sim: BoardSim }) {
  const plan = useMemo(() => carOf(board), [board]);
  const [camera, setCamera] = useState<Camera>('chase');
  const snapshot = useSyncExternalStore(sim.subscribe, sim.getSnapshot);
  const vehicle = snapshot.vehicle;
  const motors = plan?.wheels.filter((wheel) => wheel.role === 'driven') ?? [];
  // Any ESP32 not riding the car is in your hand: a remote.
  const remotes = plan ? Object.values(snapshot.programs).filter((program) => !plan.riders.includes(program.chip)) : [];

  return (
    <div className="drive">
      <Canvas shadows frameloop="demand" camera={{ fov: 45, near: 5, far: 20000, position: [0, 900, 900] }} dpr={[1, 2]}>
        <color attach="background" args={['#15171b']} />
        <hemisphereLight args={['#ffffff', '#5b4a35', 0.9]} />
        <directionalLight position={[2200, 2600, 600]} intensity={1.6} castShadow shadow-mapSize={[2048, 2048]} shadow-camera-left={-2200} shadow-camera-right={2200} shadow-camera-top={2200} shadow-camera-bottom={-2200} shadow-camera-far={8000} />
        <Room />
        {plan && <Car board={board} plan={plan} sim={sim} />}
        <CameraRig mode={camera} sim={sim} />
        <Follow sim={sim} />
      </Canvas>
      <div className="drive-hud">
        {!plan && <p className="drive-note">No car yet: draw a Car chassis (Parts → Circuit boards), then put a steering axle at its front and two TT motors with wheels at its back.</p>}
        {plan && (
          <>
            <dl className="drive-readings">
              <dt>Speed</dt>
              <dd>{speedText(vehicle?.speed ?? 0)}</dd>
              <dt>Driven</dt>
              <dd>{(vehicle?.distance ?? 0).toFixed(2)} m</dd>
              <dt>Weighs</dt>
              <dd>{((vehicle?.mass ?? plan.mass) * 1000).toFixed(0)} g</dd>
              {motors.map((wheel) => (
                <FragmentRow key={wheel.part} label={wheel.name} amps={snapshot.parts[wheel.part]?.amps} slipping={vehicle?.wheels.find((one) => one.name === wheel.name)?.slipping === true} />
              ))}
              {(vehicle?.hits ?? 0) > 0 && (
                <>
                  <dt>Bumps</dt>
                  <dd>{String(vehicle?.hits ?? 0)}</dd>
                </>
              )}
            </dl>
            {plan.problems.length > 0 && (
              <ul className="drive-problems">
                {plan.problems.map((problem) => (
                  <li key={problem}>{problem}</li>
                ))}
              </ul>
            )}
          </>
        )}
        <div className="drive-buttons">
          {(['chase', 'top', 'orbit'] as const).map((mode) => (
            <button
              key={mode}
              type="button"
              className="ghost"
              aria-pressed={camera === mode}
              onClick={() => {
                setCamera(mode);
              }}
            >
              {mode === 'chase' ? 'Follow' : mode === 'top' ? 'From above' : 'Look around'}
            </button>
          ))}
          <button
            type="button"
            className="ghost"
            onClick={() => {
              sim.resetCar();
            }}
          >
            Put it back
          </button>
        </div>
      </div>
      {plan && remotes.length > 0 && <YouPanel sim={sim} snapshot={snapshot} remotes={remotes} />}
    </div>
  );
}

/** A motor's current, and whether its wheel is spinning on the floor. */
function FragmentRow({ label, amps, slipping }: { readonly label: string; readonly amps: number | undefined; readonly slipping: boolean }) {
  return (
    <>
      <dt>{label}</dt>
      <dd>
        {amps === undefined ? '—' : `${(Math.abs(amps) * 1000).toFixed(0)} mA`}
        {slipping ? ' · wheel spinning' : ''}
      </dd>
    </>
  );
}
