import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App.tsx';
import './index.css';
import { captureInstallPrompt } from './pwa/install.ts';
import { registerServiceWorker } from './pwa/service-worker.ts';

const rootElement = document.getElementById('root');
if (!rootElement) throw new Error('Missing #root element');

captureInstallPrompt();
registerServiceWorker();

createRoot(rootElement).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
