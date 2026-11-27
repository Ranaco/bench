import { Segmented } from '../components/Segmented';
import { preload3d, type BoardView, type Space } from './boardView';

/** The Board window's 2D/3D switch, top left over the board, with the note when 3D can't be had. */
export function ViewControl({ view }: { readonly view: BoardView }) {
  if (!view.offered) return null;
  return (
    <div
      className="view-switch"
      onPointerEnter={() => {
        void preload3d();
      }}
    >
      <Segmented<Space>
        label="View"
        value={view.space}
        onChange={view.choose}
        options={[
          { value: '2d', label: '2D', shortcut: '2' },
          { value: '3d', label: '3D', shortcut: '3', disabled: view.blocked },
        ]}
      />
      {view.note && (
        <p className="view-note" role="status">
          {view.note}
        </p>
      )}
    </div>
  );
}
