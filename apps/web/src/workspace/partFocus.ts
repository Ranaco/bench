import { lazy } from 'react';

/**
 * A part on its own in the Part in 3D window, for a kind with no view of its own there (three/focus/PartFocus.tsx).
 * It's three.js: it loads the first time it's shown, not with the rest of Bench.
 */
export const PartFocus = lazy(() => import('../three/focus/PartFocus'));
