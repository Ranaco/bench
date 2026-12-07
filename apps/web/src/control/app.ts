/**
 * Claude's commands about the app itself: the projects (list, open, make), the lessons, going home, and where Bench is.
 * Done the way you'd do them: through your projects (projects/projects.ts) and the app's own addresses (routes.ts),
 * then waiting for the board to be open and drawn (builder/seat.ts).
 */
import { CATALOG } from '../builder/catalog';
import { seated, seatWhen } from '../builder/seat';
import { openStore } from '../files/store';
import { LESSONS } from '../lessons/lessons';
import { createProject, listProjects, type ProjectSummary } from '../projects/projects';
import { HREF } from '../routes';
import { Refusal } from './address';
import { GRAMMAR, type AppCommand } from './commands';

/** How long a project or lesson may take to open before Claude's told it didn't. */
const OPENING_MS = 15000;

const when = (ms: number) => new Date(ms).toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short' });

/** How a circuit board's holes are named (layout/breadboard.ts, layout/boards.ts). */
const HOLES: readonly string[] = [
  'Holes:',
  '  breadboard: a12 is row a, column 12. Rows a to e are joined in each column, and so are rows f to j (the channel down the middle parts them). Rails: top+7, top-7, bottom+7, bottom-7 (the 7th hole of that rail, counted from the right), each joined its whole length.',
  '  perfboard and stripboard: 3:12 is row 3, column 12, 2.54 mm apart. A perfboard’s holes join nothing until soldered; a stripboard’s strips run along its long side, and a cut breaks one in two.',
  '  pcb: no holes to name; parts go at X,Y on it, and tracks join their pins.',
];

/** Every part that can be added, one a line: its kind, name, pins (as R1.a names them) and settings. */
function partsGuide(): string[] {
  return Object.values(CATALOG)
    .filter((kind) => kind.group !== undefined)
    .map((kind) => {
      const settings = Object.entries(kind.defaults).map(([key, value]) => `${key}=${String(value)}`);
      return `${kind.kind} (${kind.name}): pins ${kind.pins.map((pin) => pin.id).join(', ')}${settings.length > 0 ? `; settings ${settings.join(' ')}` : ''}`;
    });
}

/** A project by its name or folder name (case aside), or the only one whose name starts so. */
function projectNamed(projects: readonly ProjectSummary[], name: string): ProjectSummary {
  const wanted = name.trim().toLowerCase();
  const exact = projects.find((p) => p.name.toLowerCase() === wanted || p.slug.toLowerCase() === wanted);
  if (exact) return exact;
  const starting = projects.filter((p) => p.name.toLowerCase().startsWith(wanted));
  if (starting.length === 1) return starting[0];
  throw new Refusal(`There's no project called ${name}. Projects: ${projects.map((p) => p.name).join(', ') || 'none yet'}.`);
}

async function openProject(slug: string, name: string): Promise<string> {
  window.location.hash = HREF.board(slug);
  await seatWhen((seat) => seat.scope.kind === 'project' && seat.scope.slug === slug, OPENING_MS).catch(() => {
    throw new Refusal(`${name} didn't open in time.`);
  });
  return `Opened ${name}.`;
}

/** Does one command about the app; says what happened, or throws a Refusal saying why it couldn't. */
export async function runAppCommand(command: AppCommand): Promise<string> {
  switch (command.op) {
    case 'help':
      return [...GRAMMAR, '', 'Parts (add <kind>): pins, and the settings each takes with their defaults:', ...partsGuide(), '', ...HOLES].join('\n');
    case 'where': {
      const seat = seated();
      if (!seat) return `Not in a project or lesson (at ${window.location.hash || '#/'}).`;
      return seat.scope.kind === 'project' ? `In the project ${seat.scope.slug}.` : `In lesson “${seat.scope.title}”.`;
    }
    case 'home':
      window.location.hash = HREF.home;
      return 'Home.';
    case 'projects': {
      const projects = await listProjects(await openStore());
      if (projects.length === 0) return 'No projects yet.';
      return projects.map((p) => `${p.name} (${p.slug}): ${String(p.parts)} part${p.parts === 1 ? '' : 's'}, changed ${when(p.edited)}`).join('\n');
    }
    case 'open': {
      const project = projectNamed(await listProjects(await openStore()), command.name);
      return openProject(project.slug, project.name);
    }
    case 'new': {
      const store = await openStore();
      const slug = await createProject(store, { name: command.name });
      return `Made ${command.name}. ${await openProject(slug, command.name)}`;
    }
    case 'lessons':
      return LESSONS.map((lesson) => `${String(lesson.number)}. ${lesson.title}`).join('\n');
    case 'lesson': {
      const wanted = command.which.trim().toLowerCase();
      const lesson = LESSONS.find((one) => String(one.number) === wanted || one.id.toLowerCase() === wanted || one.title.toLowerCase() === wanted);
      if (!lesson) throw new Refusal(`There's no lesson ${command.which}. Lessons: ${LESSONS.map((one) => `${String(one.number)} ${one.title}`).join(', ')}.`);
      window.location.hash = HREF.lesson(lesson);
      await seatWhen((seat) => seat.scope.kind === 'lesson' && seat.scope.id === lesson.id, OPENING_MS).catch(() => {
        throw new Refusal(`Lesson ${String(lesson.number)} didn't open in time.`);
      });
      return `Opened lesson ${String(lesson.number)}, ${lesson.title}.`;
    }
  }
}
