import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App';
import { ErrorBoundary } from './components/ErrorBoundary';
import './index.css';
import './services/install';
import { reloadWhenOutdated } from './services/newVersion';
import { isDemo } from './demo/mode';

reloadWhenOutdated();

(isDemo ? import('./demo/store').then((m) => m.startDemo()) : Promise.resolve()).finally(() => {
  createRoot(document.getElementById('root')!).render(
    <StrictMode>
      <ErrorBoundary>
        <App />
      </ErrorBoundary>
    </StrictMode>,
  );
});

// Installable app + offline shell (production builds only, so local development isn't cached).
if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/sw.js').catch((e) => console.error('service worker', e));
  });
}
