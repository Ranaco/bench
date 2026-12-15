import type { DockviewApi } from 'dockview-react';
import { useEffect, useState, useSyncExternalStore, type ReactNode } from 'react';
import { PALETTE } from '../builder/catalog';
import { ALL_BOARD_KINDS, type BoardKind } from '../layout/boards';
import { announce, withdraw } from '../builder/seat';
import { SessionContext, useSession, useSessionState, type SessionSource } from '../builder/session';
import type { Lesson } from '../lessons/lessons';
import { LessonContext, useLessonProgress } from '../lessons/progress';
import { Dock } from './Dock';
import { openWindow, type Mode, type WindowId } from './layout';
import { ShowWindowContext } from './show';
import { WindowsMenu } from './WindowsMenu';
import { useStickKeys } from '../builder/stickKeys';
import { useTimeKeys } from '../builder/timeKeys';
import { TimeBar } from '../components/TimeBar';

/** A lesson with no circuit boards of its own. */
const NO_BOARDS: readonly BoardKind[] = [];
import {
  BoardWindow,
  CodeWindow,
  GraphWindow,
  InspectorWindow,
  IronWindow,
  LessonWindow,
  MeterWindow,
  PartsWindow,
  ProjectWindow,
  SerialWindow,
  SpecWindow,
  View3dWindow,
  DriveWindow,
} from './windows';

/** Below this width the windows stack in one scrolling column instead of docking. */
const NARROW = '(max-width: 900px)';

function useMediaQuery(query: string): boolean {
  return useSyncExternalStore(
    (changed) => {
      const list = window.matchMedia(query);
      list.addEventListener('change', changed);
      return () => {
        list.removeEventListener('change', changed);
      };
    },
    () => window.matchMedia(query).matches,
  );
}

/**
 * A lesson's workspace, or Build's: a board session (and the lesson being
 * played) shared by every window, the header's board actions, and the dock.
 */
export function Workspace({
  lesson,
  project,
  source,
  nav,
  actions,
}: {
  readonly lesson: Lesson | undefined;
  /** The project open, by its folder name: in Build. */
  readonly project?: string;
  /** Where the board comes from and is saved, and how its parts and programs run. */
  readonly source: SessionSource;
  readonly nav: ReactNode;
  /** More header actions, before the board's own (a project's Share). Rendered inside the session, so they can read the board. */
  readonly actions?: ReactNode;
}) {
  const mode: Mode = lesson ? 'lessons' : 'build';
  // Circuit boards are Build's: a lesson keeps to its own parts, and its own boards if it has any (Lesson 11's chassis).
  // A board copied in Build isn't pasted where it isn't.
  const boards = lesson ? (lesson.boards ?? NO_BOARDS) : ALL_BOARD_KINDS;
  const session = useSessionState(source, lesson?.parts ?? PALETTE, boards);
  const progress = useLessonProgress(lesson, session.sim, session.board, session.meter);
  // The arrows push the board's thumbstick while nothing's picked (they nudge what is).
  useStickKeys(session.board, session.selection.parts.length === 0 && session.selection.boards.length === 0, session.stick);
  // K plays or pauses time, . moves it on a frame.
  useTimeKeys(session.sim);
  const narrow = useMediaQuery(NARROW);
  const [api, setApi] = useState<DockviewApi | undefined>(undefined);
  // The stacked layout closes the dock: forget its controls, so going wide again waits for the new dock's.
  if (narrow && api) setApi(undefined);
  // What's open, said after every change drawn (once the circuit has it): for Claude's control channel (builder/seat.ts).
  const [owner] = useState(() => ({}));
  useEffect(() => {
    announce(owner, { scope: lesson ? { kind: 'lesson', id: lesson.id, title: lesson.title } : { kind: 'project', slug: project ?? '' }, session, boards });
  });
  useEffect(
    () => () => {
      withdraw(owner);
    },
    [owner],
  );
  const showWindow = (id: WindowId) => {
    if (api) openWindow(api, id);
    else document.getElementById(`stack-${id}`)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  return (
    <SessionContext value={session}>
      <LessonContext value={progress}>
        <ShowWindowContext value={showWindow}>
          <div className="app">
            <header>
              {nav}
              <TimeBar sim={session.sim} />
              <div className="header-actions">
                {actions}
                <button type="button" className="ghost" disabled={!session.canUndo} onClick={session.undo} title="Undo (Ctrl+Z)">
                  Undo
                </button>
                <button
                  type="button"
                  className="ghost"
                  disabled={!session.canRedo}
                  onClick={session.redo}
                  title="Redo (Ctrl+Shift+Z)"
                >
                  Redo
                </button>
                <button
                  type="button"
                  className="ghost"
                  disabled={session.board.parts.length === 0}
                  onClick={session.clear}
                  title="Clear the board (undo brings it back)"
                >
                  Clear
                </button>
                {!narrow && api && <WindowsMenu api={api} mode={mode} />}
              </div>
            </header>
            {narrow ? <Stacked mode={mode} /> : <Dock mode={mode} onApi={setApi} />}
          </div>
        </ShowWindowContext>
      </LessonContext>
    </SessionContext>
  );
}

/**
 * The Part in 3D window on a phone: closed until you open it, so the page doesn't load three.js for nothing, and a swipe
 * down the page isn't caught by a second big area that turns every touch into a camera move.
 */
function Stacked3d() {
  const [open, setOpen] = useState(false);
  return (
    <section id="stack-view3d" className={`stack-card${open ? ' stack-3d' : ''}`} aria-label="Part in 3D">
      <div className="stack-3d-head">
        <h2>Part in 3D</h2>
        <button
          type="button"
          className="ghost"
          onClick={() => {
            setOpen(!open);
          }}
        >
          {open ? 'Close it' : 'Open it'}
        </button>
      </div>
      {open ? <View3dWindow /> : <p className="stack-3d-note">Parts as the real things: pick one, take it apart, look at every piece.</p>}
    </section>
  );
}

/** The Drive window on a phone: closed until you open it, as Part in 3D is; there only while there's a car on the board. */
function StackedDrive() {
  const [open, setOpen] = useState(false);
  return (
    <section id="stack-drive" className={`stack-card${open ? ' stack-3d' : ''}`} aria-label="Drive">
      <div className="stack-3d-head">
        <h2>Drive</h2>
        <button
          type="button"
          className="ghost"
          onClick={() => {
            setOpen(!open);
          }}
        >
          {open ? 'Close it' : 'Open it'}
        </button>
      </div>
      {open ? <DriveWindow /> : <p className="stack-3d-note">Your car on its floor, driving as you built it.</p>}
    </section>
  );
}

/**
 * Phones and narrow windows: every window in one column, the page scrolling as usual. The Serial Monitor joins them
 * while there's an ESP32 on the board (a program to print anything).
 */
function Stacked({ mode }: { readonly mode: Mode }) {
  const { sim } = useSession();
  // Just whether there's a program: this re-renders when one comes or goes, not every frame.
  const programmed = useSyncExternalStore(sim.subscribe, () => sim.getSnapshot().program !== undefined);
  const car = useSyncExternalStore(sim.subscribe, () => sim.getSnapshot().vehicle !== undefined);
  return (
    <main className="stacked">
      {mode === 'lessons' && (
        <section className="stack-card" aria-label="Lesson">
          <LessonWindow />
        </section>
      )}
      <section className="stack-board" aria-label="Board">
        <BoardWindow />
      </section>
      <Stacked3d />
      {car && <StackedDrive />}
      {(
        [
          ['parts', 'Parts', PartsWindow],
          ['project', 'Project', ProjectWindow],
          ['meter', 'Meter', MeterWindow],
          ...(mode === 'build' ? ([['iron', 'Soldering iron', IronWindow]] as const) : []),
          ['inspector', 'Inspector', InspectorWindow],
          ...(programmed ? ([['serial', 'Serial Monitor', SerialWindow]] as const) : []),
          ['spec', 'Spec sheet', SpecWindow],
          ['graph', 'Graph', GraphWindow],
          ['code', 'Code', CodeWindow],
        ] as const
      ).map(([id, title, Window]) => (
        <section key={id} id={`stack-${id}`} className="stack-card" aria-label={title}>
          <h2>{title}</h2>
          <Window />
        </section>
      ))}
    </main>
  );
}
