import { useEffect, useRef, useState } from 'react';
import { useSession } from '../builder/session';
import type { FileStore } from '../files/store';
import { linkBase, shareLink, type Link } from '../projects/share';

/**
 * A project's Share: makes a link to a copy of the board as it is now, with its programs, copies it, and shows it.
 * Whoever opens the link gets a copy of their own. The board is kept on the site for a short link, or carried whole in
 * a long one if the site can't be reached (see projects/share.ts).
 */
export function ShareButton({ store, slug }: { readonly store: FileStore; readonly slug: string }) {
  const { board } = useSession();
  const [link, setLink] = useState<(Link & { readonly copied: boolean }) | 'making' | undefined>(undefined);
  const anchor = useRef<HTMLDivElement>(null);
  const open = link !== undefined;

  // Click anywhere else, or press Esc, and it closes.
  useEffect(() => {
    if (!open) return;
    const away = (event: PointerEvent) => {
      if (event.target instanceof Node && !anchor.current?.contains(event.target)) setLink(undefined);
    };
    const escape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setLink(undefined);
    };
    window.addEventListener('pointerdown', away);
    window.addEventListener('keydown', escape);
    return () => {
      window.removeEventListener('pointerdown', away);
      window.removeEventListener('keydown', escape);
    };
  }, [open]);

  const share = async () => {
    setLink('making');
    const made = await shareLink(store, slug, board, linkBase(window.location));
    let copied = false;
    try {
      await navigator.clipboard.writeText(made.url);
      copied = true;
    } catch {
      // No clipboard here (or it was refused): the link is shown to copy by hand.
    }
    setLink({ ...made, copied });
  };

  return (
    <div className="menu-anchor" ref={anchor}>
      <button
        type="button"
        className="ghost"
        aria-haspopup="dialog"
        aria-expanded={open}
        disabled={board.parts.length === 0}
        title="A link to a copy of this board, for anyone"
        onClick={() => {
          if (open) setLink(undefined);
          else void share();
        }}
      >
        Share
      </button>
      {open && (
        <div className="menu share-panel" role="dialog" aria-label="Share this board">
          {link === 'making' ? (
            <p className="settings-note">Making the link…</p>
          ) : (
            <>
              <p>{link.copied ? 'Link copied.' : 'Copy this link:'}</p>
              <input
                className="share-link"
                aria-label="Link to this board"
                readOnly
                value={link.url}
                onFocus={(event) => {
                  event.currentTarget.select();
                }}
              />
              <p className="settings-note">
                {link.short
                  ? 'Whoever opens it gets their own copy of this board and its programs, as they are now. The board is kept on bench.ranax.co so the link can be short: anyone with the link can open it.'
                  : 'Bench couldn’t reach bench.ranax.co to keep the board, so this link holds all of it instead. Whoever opens it gets their own copy, as it is now.'}
              </p>
              {link.leftOut > 0 && (
                <p className="settings-note">
                  {`This project’s own source for ${String(link.leftOut)} part${link.leftOut === 1 ? '' : 's'} isn’t in the link: a copy runs Bench’s own parts, since part code runs on the page itself.`}
                </p>
              )}
            </>
          )}
        </div>
      )}
    </div>
  );
}
