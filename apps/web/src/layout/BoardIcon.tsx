import type { BoardKind } from './boards';

/** A circuit board, small: for a tile in the parts box, the picker, or the Layout's own row. */
export function BoardIcon({ kind }: { readonly kind: BoardKind }) {
  return (
    <svg className={`palette-icon board-icon ${kind}`} viewBox="0 0 40 40" aria-hidden="true">
      <rect x="5" y="9" width="30" height="22" rx={kind === 'pcb' ? 2.5 : kind === 'chassis' ? 4 : 1.5} className="bi-body" />
      {kind === 'chassis' && (
        <>
          <rect x="1.5" y="10" width="4" height="7" rx="1" className="bi-wheel" />
          <rect x="34.5" y="10" width="4" height="7" rx="1" className="bi-wheel" />
          <rect x="1.5" y="23" width="4" height="7" rx="1" className="bi-wheel" />
          <rect x="34.5" y="23" width="4" height="7" rx="1" className="bi-wheel" />
        </>
      )}
      {kind === 'breadboard' && (
        <>
          <line x1="5" x2="35" y1="20" y2="20" className="bi-channel" />
          <line x1="8" x2="32" y1="11.5" y2="11.5" className="bi-plus" />
          <line x1="8" x2="32" y1="28.5" y2="28.5" className="bi-minus" />
        </>
      )}
      {kind === 'stripboard' && [13, 17.5, 22, 26.5].map((y) => <rect key={y} x="6.5" y={y - 1.4} width="27" height="2.8" className="bi-strip" />)}
      {kind === 'pcb' && <path d="M10 15h8l4 4h9M10 25h12" className="bi-trace" />}
      {kind !== 'pcb' &&
        kind !== 'chassis' &&
        [13, 17.5, 22, 26.5].flatMap((y) =>
          kind === 'breadboard' && (y === 13 || y === 26.5)
            ? []
            : [9, 13.5, 18, 22.5, 27, 31.5].map((x) => <circle key={`${String(x)}-${String(y)}`} cx={x} cy={kind === 'breadboard' ? (y < 20 ? 16 : 24) : y} r="0.9" className="bi-hole" />),
        )}
    </svg>
  );
}
