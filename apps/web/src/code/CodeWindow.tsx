/**
 * The Code window: an ESP32's program, yours to write; or, from "Edit source", how a part behaves. A part's source
 * edited in a project is that project's own copy. The base, what every other project runs, is changed where it's
 * written: Bench's default in Bench's code, the part a lesson has you write in that lesson. Loaded only when the
 * window first opens: the editor is big.
 *
 * What it shows is what you asked for (builder/working.ts), not whatever is picked on the board: your program stays
 * up while you push a thumbstick, flip a switch or pick nothing. Picking a part only gets an offer to show its source.
 * And what you've typed and not saved is kept while the editor shows something else (unsaved.ts).
 */
import type { ModuleId } from '@bench/engine';
import { initVimMode } from 'monaco-vim';
import { useEffect, useReducer, useRef, useState } from 'react';
import { partTitle, type PlacedPart } from '../builder/board';
import { CATALOG } from '../builder/catalog';
import { useSession } from '../builder/session';
import { chipsOn, hasSource, offered, pickedAlone } from '../builder/working';
import { ChipTabs } from '../components/ChipTabs';
import { lessonById } from '../lessons/lessons';
import { defaultText, portable, removeSource } from './actions';
import { useAsked, type CodeView } from './asked';
import { useCode } from './context';
import { forget, hasUnsaved, markSaved, modelFor, monaco, opening, savedAt } from './monaco';
import { vimKeys } from './prefs';
import { projectCodeFile, type Chosen } from './resolve';
import { DEFAULT_FILES, isLessonModule, LESSON_MODULES } from './sources';
import type { BoardCode } from './useBoardCode';

/** What each module's tab is called. */
const TAB_NAMES: Readonly<Record<ModuleId, string>> = {
  battery: 'Battery',
  resistor: 'Resistor',
  led: 'LED',
  switch: 'Contact',
  'slide-switch': 'Slide switch',
  potentiometer: 'Knob',
  capacitor: 'Capacitor',
  electrolytic: 'Can',
  transistor: 'Transistor',
  gpio: 'Pin',
  esp32: 'Board',
  diode: 'Diode',
  motor: 'Motor',
  driver: 'Driver',
  regulator: 'Regulator',
  servo: 'Servo',
  axle: 'Axle',
  radio: 'Radio',
};

/** What's open in the editor: its text, its file, and whether it can be changed. */
interface Opened {
  readonly text: string;
  /** Where saving keeps it, in your home folder; undefined for Bench's default, which isn't a file of yours. */
  readonly file: string | undefined;
  readonly readOnly: boolean;
  /** What it is, in a few words. */
  readonly what: string;
}

export default function CodeWindow() {
  const { working, workOn } = useSession();
  const code = useCode();
  // Whatever opened the window ("Edit program", "Edit source") says what to show, over what was shown before.
  const asked = useAsked();
  const [view, setView] = useState<CodeView['view']>(asked?.view ?? 'program');
  const [picked, setPicked] = useState<ModuleId | undefined>(asked?.view === 'source' ? asked.module : undefined);
  const [seen, setSeen] = useState(asked?.n);
  if (asked && asked.n !== seen) {
    setSeen(asked.n);
    setView(asked.view);
    setPicked(asked.view === 'source' ? asked.module : undefined);
  }
  // The chip whose program is open, or the part whose source is: what was asked for, whatever's picked since.
  const part = view === 'program' ? working.chip : working.part;
  const modules = part ? CATALOG[part.kind].modules : [];
  const module = picked !== undefined && modules.includes(picked) ? picked : modules.at(0);
  /** Goes to a part's source: asked for from here, as Edit source asks from the Inspector. */
  const showSource = (id: string) => {
    workOn(id, 'source');
    setView('source');
  };

  if (!code) return <div className="pane pane-scroll"><p className="pane-note">Code isn’t available here.</p></div>;
  if (!part || module === undefined) return <PickPart view={view} onSource={showSource} />;
  if (view === 'program') return <ProgramView code={code} chip={part} onSource={showSource} />;
  return (
    <SourceView
      code={code}
      part={part}
      module={module}
      onPick={setPicked}
      onSource={showSource}
      onProgram={() => {
        workOn(part.id, 'program');
        setView('program');
      }}
    />
  );
}

/**
 * Nothing to show yet: no ESP32 on the board for the program view, no part's source asked for in the source view.
 * Says what would put something here, and for a part picked on the board, what there is of it to see.
 */
function PickPart({ view, onSource }: { readonly view: CodeView['view']; readonly onSource: (id: string) => void }) {
  const { board, selection, select } = useSession();
  const picked = board.parts.find((p) => p.id === pickedAlone(selection));
  const withSource = board.parts.filter(hasSource);
  return (
    <div className="pane pane-scroll">
      {picked && !hasSource(picked) && <p className="pane-note">{`${partTitle(picked)} is wiring: it has no code.`}</p>}
      {view === 'program' && picked && hasSource(picked) && (
        <>
          <p className="pane-note">{`${partTitle(picked)} has no program: only an ESP32 runs one. What it does is its source.`}</p>
          <div className="code-actions">
            <button
              type="button"
              className="ghost"
              onClick={() => {
                onSource(picked.id);
              }}
            >
              Edit source
            </button>
          </div>
        </>
      )}
      <p className="pane-note">{view === 'program' ? 'Put an ESP32 on the board: its program is yours to write.' : 'Pick a part to see its source:'}</p>
      {view === 'source' && withSource.length > 0 && (
        <ul className="code-parts">
          {withSource.map((p) => (
            <li key={p.id}>
              <button
                type="button"
                className="ghost"
                onClick={() => {
                  select({ parts: [p.id], wires: [], boards: [] });
                  onSource(p.id);
                }}
              >
                <strong>{partTitle(p)}</strong> {CATALOG[p.kind].name}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/**
 * The part picked on the board, offered: the window stays on what you asked for, so going to what you've just picked
 * is a button here, beside the title (on its line: picking and unpicking mustn't move the editor up and down).
 * Nothing when the picked part's source is the one open, or it's wiring.
 */
function ShowPicked({ open, onSource }: { readonly open: PlacedPart | undefined; readonly onSource: (id: string) => void }) {
  const { board, selection } = useSession();
  const part = offered(board, selection, open);
  if (!part) return null;
  return (
    <button
      type="button"
      className="ghost code-switch"
      onClick={() => {
        onSource(part.id);
      }}
    >
      {`Show ${partTitle(part)}’s source`}
    </button>
  );
}

/** An ESP32's program: each chip has its own, and a tab when the board has more than one. */
function ProgramView({ code, chip, onSource }: { readonly code: BoardCode; readonly chip: PlacedPart; readonly onSource: (id: string) => void }) {
  const { board, workOn } = useSession();
  // Drawn again when the editor's text becomes saved or not, so the tabs' marks keep up.
  const [, redraw] = useReducer((n: number) => n + 1, 0);
  const program = code.programFor(chip.id);
  const opened: Opened = { text: program.text, file: program.file, readOnly: false, what: `${partTitle(chip)}’s program` };
  return (
    <div className="pane code-pane">
      <div className="code-head">
        <ChipTabs
          chips={chipsOn(board)}
          shown={chip.id}
          label="Programs"
          onPick={(id) => {
            workOn(id, 'program');
          }}
          unsaved={(one) => hasUnsaved(code.programFor(one.id).file)}
        />
        <div className="code-title">
          <p className="code-what">
            <strong>{partTitle(chip)}</strong>’s program
            <span className="code-file">{program.file}</span>
          </p>
          {/* In the program view nothing's source is open: whatever is picked is offered. */}
          <ShowPicked open={undefined} onSource={onSource} />
        </div>
      </div>
      <Editor key={program.file} opened={opened} onSaved={code.reload} onUnsaved={redraw} />
    </div>
  );
}

/** What a module's base is, in a few words, and where it's written. */
function describeBase(module: ModuleId, chosen: Chosen): { readonly what: string; readonly file: string } {
  if (chosen.origin === 'lesson' && chosen.source && isLessonModule(module)) {
    const lesson = lessonById(LESSON_MODULES[module]);
    return { what: lesson ? `your code from Lesson ${String(lesson.number)}` : 'your code', file: chosen.source.file };
  }
  return { what: 'Bench’s default', file: DEFAULT_FILES[module] };
}

interface SourceViewProps {
  readonly code: BoardCode;
  readonly part: PlacedPart;
  readonly module: ModuleId;
  readonly onPick: (module: ModuleId) => void;
  /** Goes to this part's program (an ESP32's). */
  readonly onProgram: () => void;
  /** Goes to another part's source. */
  readonly onSource: (id: string) => void;
}

/**
 * A part's source, one module at a time (an ESP32 has two: the board, and one pin). In a project, saving keeps the
 * project's own copy; in a lesson, the part it has you write is your lesson file, and the rest are read-only.
 */
function SourceView({ code, part, module, onPick, onProgram, onSource }: SourceViewProps) {
  const modules = CATALOG[part.kind].modules;
  const chosen = code.chosen(module);
  const base = describeBase(module, code.base(module));
  const project = code.scope.project;
  const own = chosen.origin === 'project' ? chosen.source : undefined;
  const run = (work: Promise<unknown>) => {
    void work.then(code.reload);
  };

  let opened: Opened;
  let note: string | undefined;
  if (project) {
    // Edited here, it's this project's: saving the first time makes its copy.
    opened = {
      text: own?.text ?? portable(chosen.source?.text ?? defaultText(module)),
      file: projectCodeFile(project.slug, module),
      readOnly: false,
      what: own ? 'this project’s own source' : base.what,
    };
    note = own
      ? `Only this project runs it. Every other project runs ${base.what}: ${base.file}`
      : 'What you save here is this project’s only. To change it in every project, change the file above.';
  } else if (chosen.source) {
    opened = { text: chosen.source.text, file: chosen.source.file, readOnly: false, what: base.what };
  } else {
    opened = { text: defaultText(module), file: undefined, readOnly: true, what: base.what };
    note = 'Read-only here. In a project, Edit source changes it for that project.';
  }
  const problem = code.problem(module);

  return (
    <div className="pane code-pane">
      <div className="code-head">
        {(modules.length > 1 || part.kind === 'esp32') && (
          <div className="code-tabs" role="tablist" aria-label={`${partTitle(part)}’s source`}>
            {modules.length > 1 &&
              modules.map((m) => (
                <button
                  key={m}
                  type="button"
                  role="tab"
                  aria-selected={m === module}
                  className="code-tab"
                  onClick={() => {
                    onPick(m);
                  }}
                >
                  {TAB_NAMES[m]}
                </button>
              ))}
            {part.kind === 'esp32' && (
              <button type="button" className="ghost code-switch" onClick={onProgram}>
                Edit program
              </button>
            )}
          </div>
        )}
        <div className="code-title">
          <p className="code-what">
            <strong>{partTitle(part)}</strong>
            {` runs ${opened.what}`}
            <span className="code-file">{own ? own.file : base.file}</span>
          </p>
          <ShowPicked open={part} onSource={onSource} />
        </div>
        {note !== undefined && <p className="code-note">{note}</p>}
        {own && (
          <div className="code-actions">
            <RemoveButton
              label="Go back to the base"
              onRemove={() => {
                // The copy goes, and with it whatever was typed in it and not saved: the base opens as it's written.
                run(
                  removeSource(code.store, own.file).then(() => {
                    forget(own.file);
                  }),
                );
              }}
            />
          </div>
        )}
      </div>
      <Editor key={`${opened.file ?? `default/${module}`}:${own ? 'own' : 'base'}`} opened={opened} onSaved={code.reload} />
      {problem !== undefined && <p className="warning code-problem">{problem}</p>}
    </div>
  );
}

/** A remove button that asks first: going back to the base deletes the project's copy. */
function RemoveButton({ label, onRemove }: { readonly label: string; readonly onRemove: () => void }) {
  const [asking, setAsking] = useState(false);
  if (!asking) {
    return (
      <button type="button" className="ghost" onClick={() => { setAsking(true); }}>
        {label}
      </button>
    );
  }
  return (
    <span className="code-confirm">
      Delete this project’s copy?
      <button type="button" className="ghost danger" onClick={() => { setAsking(false); onRemove(); }}>
        Delete
      </button>
      <button type="button" className="ghost" autoFocus onClick={() => { setAsking(false); }}>
        Keep it
      </button>
    </span>
  );
}

/**
 * The editor itself, for one file: Ctrl+S saves. A change on disk loads in, unless you have unsaved changes. Its text
 * outlives it: taken away (another chip's program shown instead) and brought back, it has what you'd typed, saved or
 * not (unsaved.ts). `onUnsaved` is told whenever its text becomes saved or not.
 */
function Editor({ opened, onSaved, onUnsaved }: { readonly opened: Opened; readonly onSaved: () => void; readonly onUnsaved?: () => void }) {
  const code = useCode();
  const host = useRef<HTMLDivElement>(null);
  const status = useRef<HTMLDivElement>(null);
  const editor = useRef<monaco.editor.IStandaloneCodeEditor | undefined>(undefined);
  // Made once for this file (a different file is a different Editor, by its key), from the text it opened with: what
  // comes after (a save, a reload of the board's code) mustn't pull it out from under your cursor.
  const [start] = useState(opened);
  const path = start.file ?? `defaults/${start.what}.ts`;
  // What it opens with: the file, or what was typed here before and never saved.
  const [dirty, setDirty] = useState(() => {
    const found = opening(path, start.text);
    return found.text !== found.saved;
  });
  const [changedOnDisk, setChangedOnDisk] = useState(() => opening(path, start.text).changedOnDisk);
  const [saving, setSaving] = useState(false);

  // Said to the window when it changes: its tabs mark a chip whose program has changes not saved.
  useEffect(() => {
    onUnsaved?.();
  }, [dirty, onUnsaved]);

  const save = () => {
    const file = opened.file;
    const text = editor.current?.getValue();
    if (file === undefined || text === undefined || !code) return;
    setSaving(true);
    void code.store
      .write(file, text)
      .then(() => {
        markSaved(path, text);
        // Typed on while it was being written: that's not saved yet.
        setDirty(editor.current !== undefined && editor.current.getValue() !== text);
        setChangedOnDisk(false);
        onSaved();
      })
      .finally(() => {
        setSaving(false);
      });
  };
  const saveRef = useRef(save);
  useEffect(() => {
    saveRef.current = save;
  });

  const { readOnly } = opened;
  useEffect(() => {
    editor.current?.updateOptions({ readOnly });
  }, [readOnly]);
  useEffect(() => {
    const node = host.current;
    if (!node) return;
    const model = modelFor(path, start.text);
    const made = monaco.editor.create(node, {
      model,
      theme: 'bench',
      readOnly: start.readOnly,
      automaticLayout: true,
      minimap: { enabled: false },
      fontFamily: getComputedStyle(document.documentElement).getPropertyValue('--mono') || 'monospace',
      fontSize: 13,
      tabSize: 2,
      scrollBeyondLastLine: false,
      renderLineHighlight: 'line',
    });
    editor.current = made;
    made.addCommand(monaco.KeyMod.CtrlCmd | monaco.KeyCode.KeyS, () => {
      saveRef.current();
    });
    const changed = made.onDidChangeModelContent(() => {
      setDirty(made.getValue() !== savedAt(path));
    });
    const vim = vimKeys() && status.current ? initVimMode(made, status.current) : undefined;
    return () => {
      vim?.dispose();
      changed.dispose();
      made.dispose();
      editor.current = undefined;
    };
  }, [path, start]);

  // Saved somewhere else (your editor): load it in, or say so if you've changes of your own here.
  useEffect(() => {
    const file = opened.file;
    if (!code || file === undefined) return;
    return code.store.onChange((changed) => {
      if (changed !== file) return;
      void code.store.read(file).then((text) => {
        const shown = editor.current?.getValue();
        if (text === undefined || shown === undefined) return;
        if (text === shown) {
          // The file now holds just what's here: nothing left to save, nothing to choose between.
          markSaved(path, text);
          setDirty(false);
          setChangedOnDisk(false);
        } else if (shown === savedAt(path)) {
          markSaved(path, text);
          editor.current?.setValue(text);
          setDirty(false);
        } else {
          setChangedOnDisk(true);
        }
      });
    });
  }, [code, opened.file, path]);

  return (
    <>
      <div className="code-editor" ref={host} />
      <div className="code-foot">
        <div className="code-vim" ref={status} />
        {changedOnDisk && (
          <span className="code-confirm">
            Changed on disk.
            <button
              type="button"
              className="ghost"
              onClick={() => {
                const file = opened.file;
                if (!code || file === undefined) return;
                void code.store.read(file).then((found) => {
                  // A file that's gone since: what runs in its place (the window's own text for it).
                  const text = found ?? opened.text;
                  markSaved(path, text);
                  editor.current?.setValue(text);
                  setDirty(false);
                  setChangedOnDisk(false);
                });
              }}
            >
              Load it
            </button>
            <button
              type="button"
              className="ghost"
              onClick={() => {
                setChangedOnDisk(false);
                // Yours is the one kept: the file as it is now is what it's unsaved against, so it isn't asked again.
                const file = opened.file;
                if (!code || file === undefined) return;
                void code.store.read(file).then((text) => {
                  if (text !== undefined) markSaved(path, text);
                });
              }}
            >
              Keep mine
            </button>
          </span>
        )}
        {!opened.readOnly && (
          <button type="button" className="ghost" disabled={!dirty || saving} onClick={save} aria-keyshortcuts="Control+S">
            {saving ? 'Saving…' : dirty ? 'Save' : 'Saved'} <kbd>Ctrl S</kbd>
          </button>
        )}
      </div>
    </>
  );
}
