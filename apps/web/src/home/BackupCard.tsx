import { useRef, useState } from 'react';
import {
  backupName,
  localDay,
  makeBackup,
  readBackup,
  restoreBackup,
  summarize,
  type Backup,
  type BackupLesson,
  type BackupSummary,
} from '../files/backup';
import { openStore, type FileStore } from '../files/store';
import { lessonById } from '../lessons/lessons';

const plural = (n: number, word: string) => `${String(n)} ${word}${n === 1 ? '' : 's'}`;

/** A backup's contents, in words: "9 lessons, your code for 10 of their parts, and 2 projects". */
function describe(summary: BackupSummary): string {
  const bits = [
    summary.lessons.length > 0 && plural(summary.lessons.length, 'lesson'),
    summary.lessonCode.length > 0 && `your code for ${plural(summary.lessonCode.length, 'lesson part')}`,
    summary.projects.length > 0 && plural(summary.projects.length, 'project'),
  ].filter((bit): bit is string => typeof bit === 'string');
  if (bits.length === 0) return 'nothing Bench keeps';
  return bits.length === 1 ? (bits[0] ?? '') : `${bits.slice(0, -1).join(', ')} and ${bits.at(-1) ?? ''}`;
}

/** A lesson in a backup, in words: "6 · A microcontroller: done", or "9 · Power: 3 of 5 steps, and its board". */
function lessonLine(lesson: BackupLesson): { readonly order: number; readonly text: string } {
  const found = lessonById(lesson.id);
  if (!found) return { order: Infinity, text: lesson.id };
  const steps = found.steps.length;
  const progress = lesson.done >= steps ? 'done' : lesson.done > 0 ? `${String(lesson.done)} of ${String(steps)} steps` : 'not started';
  return { order: found.number, text: `${String(found.number)} · ${found.title}: ${progress}${lesson.board ? ', and its board' : ''}` };
}

/** When a backup was made, as " from 2026-11-27", or nothing if it doesn't say. */
function madeOn(backup: Backup): string {
  const made = new Date(backup.made);
  return Number.isNaN(made.getTime()) ? '' : ` from ${localDay(made)}`;
}

/** Hands the browser a file to save. */
function download(name: string, text: string) {
  const url = URL.createObjectURL(new Blob([text], { type: 'application/json' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  link.click();
  window.setTimeout(() => {
    URL.revokeObjectURL(url);
  }, 0);
}

type Step =
  | { readonly kind: 'idle' }
  | { readonly kind: 'busy' }
  | { readonly kind: 'confirm'; readonly backup: Backup; readonly summary: BackupSummary; readonly store: FileStore }
  | { readonly kind: 'done' }
  | { readonly kind: 'problem'; readonly text: string };

/**
 * Settings' "Your work": everything Bench keeps for you in one file, and that file brought back, here or in another
 * Bench (from your computer's to the one on the web). Restoring says what it brings in, and what it replaces, first.
 */
export function BackupCard() {
  const [step, setStep] = useState<Step>({ kind: 'idle' });
  const picker = useRef<HTMLInputElement>(null);

  const save = () => {
    setStep({ kind: 'busy' });
    openStore()
      .then((store) => makeBackup(store, window.localStorage))
      .then((backup) => {
        download(backupName(), `${JSON.stringify(backup, null, 2)}\n`);
        setStep({ kind: 'idle' });
      })
      .catch((error: unknown) => {
        setStep({ kind: 'problem', text: error instanceof Error ? error.message : String(error) });
      });
  };

  const chosen = (file: File | undefined) => {
    if (!file) return;
    setStep({ kind: 'busy' });
    void file
      .text()
      .then(async (text) => {
        const backup = readBackup(text);
        if (!backup) {
          setStep({ kind: 'problem', text: `${file.name} isn’t a Bench backup.` });
          return;
        }
        const store = await openStore();
        setStep({ kind: 'confirm', backup, store, summary: await summarize(backup, store) });
      })
      .catch((error: unknown) => {
        setStep({ kind: 'problem', text: error instanceof Error ? error.message : String(error) });
      });
  };

  const restore = (backup: Backup, store: FileStore) => {
    setStep({ kind: 'busy' });
    restoreBackup(store, window.localStorage, backup)
      .then(() => {
        setStep({ kind: 'done' });
        // Everything reads its work again, from the start.
        window.setTimeout(() => {
          window.location.reload();
        }, 1200);
      })
      .catch((error: unknown) => {
        setStep({ kind: 'problem', text: error instanceof Error ? error.message : String(error) });
      });
  };

  return (
    <section className="settings-card" aria-labelledby="backup-title">
      <h2 id="backup-title">Your work</h2>
      <p className="settings-note">
        Everything Bench keeps for you, in one file: the part code you’ve written in lessons, each lesson’s board and
        progress, and your projects. Keep it, or restore it in another Bench: from your computer’s to the one on the
        web, or in another browser.
      </p>
      <div className="settings-row">
        <button type="button" className="ghost" disabled={step.kind === 'busy'} onClick={save}>
          Save a backup
        </button>
        <button
          type="button"
          className="ghost"
          disabled={step.kind === 'busy'}
          onClick={() => {
            picker.current?.click();
          }}
        >
          Restore a backup…
        </button>
        <input
          ref={picker}
          type="file"
          accept=".json,application/json"
          hidden
          onChange={(event) => {
            chosen(event.currentTarget.files?.[0]);
            event.currentTarget.value = '';
          }}
        />
      </div>
      {step.kind === 'confirm' && (
        <div className="backup-confirm">
          <p>{`This backup${madeOn(step.backup)} holds ${describe(step.summary)}.`}</p>
          {step.summary.lessons.length > 0 && (
            <>
              <p className="backup-group">Lessons</p>
              <ul>
                {step.summary.lessons
                  .map(lessonLine)
                  .sort((a, b) => a.order - b.order)
                  .map((line) => (
                    <li key={line.text}>{line.text}</li>
                  ))}
              </ul>
            </>
          )}
          {step.summary.lessonCode.length > 0 && (
            <>
              <p className="backup-group">Your code for lesson parts</p>
              <p className="settings-note">{step.summary.lessonCode.join(', ')}</p>
            </>
          )}
          {step.summary.projects.length > 0 && (
            <>
              <p className="backup-group">Projects</p>
              <ul>
                {step.summary.projects.map((project) => (
                  <li key={project.slug}>
                    {project.name}
                    {project.replaces && <span className="settings-note"> · replaces the one here of the same folder</span>}
                  </li>
                ))}
              </ul>
            </>
          )}
          <p className="settings-note">
            {step.store.kind === 'disk'
              ? `Restoring writes it into your home folder (${step.store.home ?? ''}), replacing the files there it has copies of. Everything else stays.`
              : 'Restoring replaces this browser’s copies of what it holds. Everything else here stays.'}
          </p>
          <div className="settings-row">
            <button
              type="button"
              className="ghost"
              onClick={() => {
                restore(step.backup, step.store);
              }}
            >
              Restore
            </button>
            <button
              type="button"
              className="ghost"
              onClick={() => {
                setStep({ kind: 'idle' });
              }}
            >
              Cancel
            </button>
          </div>
        </div>
      )}
      {step.kind === 'busy' && <p className="settings-note">Working…</p>}
      {step.kind === 'done' && <p className="settings-note">Restored. Opening it all again…</p>}
      {step.kind === 'problem' && <p className="warning">{step.text}</p>}
    </section>
  );
}
