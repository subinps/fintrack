import { Component, type ErrorInfo, type ReactNode } from 'react';
import { AlertTriangle, RefreshCw, RotateCcw } from 'lucide-react';
import { isChunkLoadError } from '@/lib/lazy-retry';

type Props = { children: ReactNode };
type State = { error: Error | null };

/**
 * Catches a render error in any window so one broken tab cannot blank the whole
 * shell. The user keeps their session and can retry the screen.
 */
export class ErrorBoundary extends Component<Props, State> {
    state: State = { error: null };

    static getDerivedStateFromError(error: Error): State {
        return { error };
    }

    componentDidCatch(error: Error, info: ErrorInfo) {
        console.error('Unhandled render error', error, info.componentStack);
    }

    render() {
        const { error } = this.state;
        if (!error) return this.props.children;

        const chunkError = isChunkLoadError(error);

        return (
            <div className="flex min-h-[60vh] items-center justify-center p-6">
                <div className="w-full max-w-md rounded-[var(--radius)] border border-border/60 bg-card p-6 text-center shadow-card">
                    <div className="mx-auto mb-4 flex h-12 w-12 items-center justify-center rounded-full bg-expense/15 text-expense">
                        {chunkError ? <RefreshCw className="h-6 w-6" /> : <AlertTriangle className="h-6 w-6" />}
                    </div>
                    <h2 className="text-lg font-semibold tracking-tight text-foreground">
                        {chunkError ? 'App update ready' : 'This screen hit an error'}
                    </h2>
                    <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
                        {chunkError
                            ? 'This screen could not load because fynd.money was updated while this tab was open. Reload to get the latest version — your data is safe.'
                            : 'Your data is safe. Reload to try this window again - if it keeps happening, tell us what you were doing.'}
                    </p>
                    <button
                        type="button"
                        onClick={() => {
                            if (chunkError) {
                                window.location.reload();
                            } else {
                                this.setState({ error: null });
                            }
                        }}
                        className="mt-5 inline-flex min-h-11 items-center gap-2 rounded-xl bg-primary-solid px-4 text-sm font-semibold text-primary-foreground transition hover:brightness-110 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background"
                    >
                        {chunkError ? <RefreshCw className="h-4 w-4" /> : <RotateCcw className="h-4 w-4" />}
                        {chunkError ? 'Reload page' : 'Try again'}
                    </button>
                </div>
            </div>
        );
    }
}
