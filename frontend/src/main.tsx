import React from 'react';
import ReactDOM from 'react-dom/client';
import { QueryClientProvider } from '@tanstack/react-query';
import App from './App';
import { applyStoredAppearance } from './components/system/accent';
import { applyAllUiPreferences } from './lib/ui-prefs';
import { ErrorBoundary } from './components/system/ErrorBoundary';
import { installChunkErrorRecovery } from './lib/lazy-retry';
import { queryClient } from './lib/queryClient';
import './index.css';

applyStoredAppearance();
applyAllUiPreferences();
installChunkErrorRecovery();

if (import.meta.env.PROD && 'serviceWorker' in navigator) {
    window.addEventListener('load', () => {
        navigator.serviceWorker.register('/sw.js').catch(() => undefined);
    });
}

ReactDOM.createRoot(document.getElementById('root')!).render(
    <React.StrictMode>
        <ErrorBoundary>
            <QueryClientProvider client={queryClient}>
                <App />
            </QueryClientProvider>
        </ErrorBoundary>
    </React.StrictMode>
);
