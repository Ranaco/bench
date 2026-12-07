import '@fontsource-variable/geist';
import '@fontsource-variable/geist-mono';
import 'dockview-react/dist/styles/dockview.css';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import { ErrorBoundary } from './components/ErrorBoundary';
import { shortLinkToHash } from './routes';
import './styles.css';

shortLinkToHash(window.location, (url) => {
  window.history.replaceState(null, '', url);
});

// Claude's control channel: only in the dev server, where Claude drives Bench from this machine (control/host.ts).
if (import.meta.env.DEV) void import('./control/host');

const root = document.getElementById('root');
if (!root) throw new Error('Missing #root element');

createRoot(root).render(
  <StrictMode>
    <ErrorBoundary>
      <App />
    </ErrorBoundary>
  </StrictMode>,
);
