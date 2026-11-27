import { useEffect, useState } from 'react';
import { openStore } from '../files/store';
import { decodeShared, describeShared, fetchShared, linkBase, openShared, type Shared } from '../projects/share';
import { HREF } from '../routes';

/**
 * A board someone shared: what the link holds, and a button to open a copy of it among your projects. Nothing is
 * written until that's pressed, and nothing runs: the board only runs once it's opened, as any of yours does.
 */
export function OpenShared({ packed, code }: { readonly packed?: string; readonly code?: string }) {
  const [shared, setShared] = useState<Shared | 'unreadable' | undefined>(undefined);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | undefined>(undefined);

  useEffect(() => {
    let live = true;
    // Packed into a long link, or kept on the site under a short link's code.
    const found = packed !== undefined ? decodeShared(packed) : fetchShared(code ?? '', linkBase(window.location));
    void found.then((board) => {
      if (live) setShared(board ?? 'unreadable');
    });
    return () => {
      live = false;
    };
  }, [packed, code]);

  const open = (board: Shared) => {
    setBusy(true);
    openStore()
      .then((store) => openShared(store, board))
      .then((slug) => {
        // Replaced, not added: Back from the copy goes to Build, not to this link again (which would make another).
        window.location.replace(HREF.board(slug));
      })
      .catch((error: unknown) => {
        setProblem(error instanceof Error ? error.message : String(error));
        setBusy(false);
      });
  };

  return (
    <main className="home">
      <div className="home-inner">
        <a className="back" href={HREF.boards}>
          <svg viewBox="0 0 16 16" aria-hidden="true">
            <path d="M10 3.5L5.5 8l4.5 4.5" />
          </svg>
          Build
        </a>
        <h1 className="screen-title">A board shared with you</h1>
        {shared === undefined && <p className="settings-note">Reading the link…</p>}
        {shared === 'unreadable' && (
          <p className="warning">
            {packed !== undefined
              ? 'This link doesn’t hold a board Bench can read. It may have been cut short when it was copied: ask for it again.'
              : 'There’s no board at this link, or Bench couldn’t reach it just now. Check the link, or try again in a moment.'}
          </p>
        )}
        {shared !== undefined && shared !== 'unreadable' && (
          <section className="settings-card" aria-labelledby="shared-title">
            <h2 id="shared-title">{shared.name || 'A board'}</h2>
            <p className="settings-note">{describeShared(shared)}</p>
            <p className="settings-note">
              Opening it makes a copy among your projects in Build. Change it as you like: whoever sent it keeps their
              own.
            </p>
            <div className="settings-row">
              <button
                type="button"
                className="ghost"
                disabled={busy}
                onClick={() => {
                  open(shared);
                }}
              >
                Open a copy
              </button>
            </div>
            {problem !== undefined && <p className="warning">{problem}</p>}
          </section>
        )}
      </div>
    </main>
  );
}
