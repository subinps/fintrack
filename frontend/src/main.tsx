import React from 'react';
import ReactDOM from 'react-dom/client';
import { QueryClientProvider } from '@tanstack/react-query';
import App from './App';
import { applyStoredAppearance } from './components/system/accent';
import { ErrorBoundary } from './components/system/ErrorBoundary';
import { queryClient } from './lib/queryClient';
import './index.css';

applyStoredAppearance();

ReactDOM.createRoot(document.getElementById('root')!).render(
    <React.StrictMode>
        <ErrorBoundary>
            <QueryClientProvider client={queryClient}>
                <App />
            </QueryClientProvider>
        </ErrorBoundary>
    </React.StrictMode>
);
