/**
 * The editor in the Code window: Monaco, the editor inside VS Code, with TypeScript only. It loads when the Code window
 * first opens, never with the page. Bench's engine is given to it as source, so `import … from 'bench'` gets
 * autocomplete, hover docs and red squiggles, all from the same code the board runs.
 */
import * as monaco from 'monaco-editor/editor/editor.api';
// The whole editor: autocomplete, quick fixes, find, folding and the rest (the API alone leaves them out).
import 'monaco-editor/editor/editor.main';
import { ModuleKind, ModuleResolutionKind, ScriptTarget, typescriptDefaults } from 'monaco-editor/languages/features/typescript/register';
import EditorWorker from 'monaco-editor/editor/editor.worker?worker';
import { completions } from './completions';
import { reopen, type Reopened } from './unsaved';
// Monaco's TypeScript worker, asking for what it leaves out: names not imported yet, and their imports.
import TsWorker from './ts.worker?worker';

(self as unknown as { MonacoEnvironment: { getWorker(id: string, label: string): Worker } }).MonacoEnvironment = {
  getWorker: (_id, label) => (label === 'typescript' || label === 'javascript' ? new TsWorker() : new EditorWorker()),
};

/** The engine's source, every file, by its path under src/: what `bench` means to the editor. */
const ENGINE = import.meta.glob<string>('../../../../packages/engine/src/**/*.ts', { query: '?raw', import: 'default', eager: true });

const ROOT = 'file:///bench/';

typescriptDefaults.setCompilerOptions({
  target: ScriptTarget.ESNext,
  module: ModuleKind.ESNext,
  moduleResolution: ModuleResolutionKind.NodeJs, // with `paths` below, which is all 'bench' needs
  strict: true,
  noEmit: true,
  allowNonTsExtensions: true,
  baseUrl: ROOT,
  paths: {
    bench: ['engine/index.ts'],
    'bench/arduino': ['engine/program/arduino.ts'],
    'bench/battery': ['engine/parts/battery.ts'],
    'bench/resistor': ['engine/parts/resistor.ts'],
    'bench/slide-switch': ['engine/parts/slide-switch.ts'],
    'bench/electrolytic': ['engine/parts/electrolytic.ts'],
    'bench/esp32': ['engine/parts/esp32.ts'],
    'bench/servo': ['engine/parts/servo.ts'],
    'bench/axle': ['engine/parts/axle.ts'],
    'bench/*': ['engine/models/*/default.ts'],
  },
  lib: ['es2023'],
});
typescriptDefaults.setEagerModelSync(true);
// Bench's own completions instead of Monaco's: they offer names you haven't imported yet, and add the import.
typescriptDefaults.setModeConfiguration({ ...typescriptDefaults.modeConfiguration, completionItems: false });
monaco.languages.registerCompletionItemProvider('typescript', completions);

for (const [path, text] of Object.entries(ENGINE)) {
  const rel = path.slice(path.indexOf('/engine/src/') + '/engine/src/'.length);
  typescriptDefaults.addExtraLib(text, `${ROOT}engine/${rel}`);
}
// The lesson files' old relative imports, for a file in your home folder's lessons/.
typescriptDefaults.addExtraLib("export * from 'bench';\n", `${ROOT}home/types.ts`);
typescriptDefaults.addExtraLib("export * from 'bench';\n", `${ROOT}home/thermal.ts`);

monaco.editor.defineTheme('bench', {
  base: 'vs-dark',
  inherit: true,
  rules: [],
  colors: {
    'editor.background': '#0a0a0b',
    'editor.lineHighlightBackground': '#161618',
    'editorLineNumber.foreground': '#48484a',
    'editorLineNumber.activeForeground': '#8e8e93',
    'editorGutter.background': '#0a0a0b',
    'editorWidget.background': '#161618',
    'editorWidget.border': '#2c2c2e',
  },
});

/** Folders given the old relative imports already. */
const shimmed = new Set<string>();

/**
 * The old relative imports (`../types`, `../thermal`, `../program/arduino`) mean `bench` and `bench/arduino` from any
 * file, as the loader reads them: the editor is told so for the folder above each file it opens.
 */
function shimAround(path: string): void {
  const up = path.split('/').slice(0, -2).join('/');
  const base = `${ROOT}home/${up === '' ? '' : `${up}/`}`;
  if (shimmed.has(base)) return;
  shimmed.add(base);
  for (const name of ['types', 'thermal', 'circuit', 'materials']) typescriptDefaults.addExtraLib("export * from 'bench';\n", `${base}${name}.ts`);
  typescriptDefaults.addExtraLib("export * from 'bench/arduino';\n", `${base}program/arduino.ts`);
}

/** What each file is taken to hold, by its path: an editor's text that differs from it has changes not saved. */
const savedText = new Map<string, string>();

const uriOf = (path: string) => monaco.Uri.parse(`${ROOT}home/${path}`);

/** What the editor for `path` would open with, the file holding `text` now (unsaved.ts). Changes nothing. */
export function opening(path: string, text: string): Reopened {
  return reopen(monaco.editor.getModel(uriOf(path))?.getValue(), savedText.get(path), text);
}

/**
 * The model for a file: one per path, kept when its editor goes, so coming back to a file finds its undo history, its
 * cursor, and whatever you'd typed and not saved (`opening` says what it opens with).
 */
export function modelFor(path: string, text: string): monaco.editor.ITextModel {
  shimAround(path);
  const uri = uriOf(path);
  const opened = opening(path, text);
  savedText.set(path, opened.saved);
  const existing = monaco.editor.getModel(uri);
  if (!existing) return monaco.editor.createModel(opened.text, 'typescript', uri);
  if (existing.getValue() !== opened.text) existing.setValue(opened.text);
  return existing;
}

/** What the file at `path` is taken to hold: what its editor's text is compared with, to say "not saved". */
export const savedAt = (path: string): string | undefined => savedText.get(path);

/** The file at `path` holds `text` now: saved from here, or read in from disk. */
export function markSaved(path: string, text: string): void {
  savedText.set(path, text);
}

/**
 * The file at `path` is gone, on purpose (a project's copy of a part, deleted to go back to the base): what was typed
 * in it and not saved goes with it, so whatever opens at that path next opens as it's written.
 */
export function forget(path: string): void {
  savedText.delete(path);
}

/** Whether the file at `path` has changes typed here and not saved, whether or not its editor is showing. */
export function hasUnsaved(path: string): boolean {
  const saved = savedText.get(path);
  const kept = monaco.editor.getModel(uriOf(path))?.getValue();
  return saved !== undefined && kept !== undefined && kept !== saved;
}

export { monaco };
