import { useQuery } from '@tanstack/react-query';
import { Link, Navigate, Route, Routes } from 'react-router-dom';
import { ShieldAlert } from 'lucide-react';
import { adminApi } from '@/lib/adminApi';
import { AdminShell } from './AdminShell';
import { StepUpProvider } from './StepUp';
import { AdminDashboard } from './AdminDashboard';
import { AdminUsers } from './AdminUsers';
import { AdminAuditLog } from './AdminAuditLog';
import { AdminTraffic } from './AdminTraffic';
import { AdminServer } from './AdminServer';
import { AdminSettings } from './AdminSettings';
import { AdminStorageAndDb } from './AdminStorageAndDb';

/**
 * The whole panel lives in this lazily-loaded chunk: a normal user never
 * downloads the admin bundle, and the server refuses every call without an
 * ADMIN row in the database regardless of what this code does.
 */
export default function AdminApp() {
    const identity = useQuery({
        queryKey: ['admin', 'me'],
        queryFn: adminApi.me,
        // A session that lands just after this page opens (a sign-in that is still
        // finishing, or a rotated refresh token) would otherwise bounce the admin
        // straight to the sign-in page: a few quick retries ride that out.
        retry: (failureCount, error) =>
            (error as { response?: { status?: number } })?.response?.status === 401 && failureCount < 3,
        retryDelay: 400,
        staleTime: 60_000,
    });

    if (identity.isLoading) {
        return (
            <div className="flex min-h-screen items-center justify-center bg-background" aria-busy="true">
                <div className="h-8 w-8 animate-spin rounded-full border-2 border-muted border-t-primary" />
                <span className="sr-only">Checking admin access…</span>
            </div>
        );
    }

    if (identity.isError || !identity.data) {
        const status = (identity.error as { response?: { status?: number } })?.response?.status;
        if (status === 401) return <Navigate to="/login" replace />;
        return (
            <div className="flex min-h-screen items-center justify-center bg-background px-4">
                <div className="panel max-w-md p-6 text-center">
                    <ShieldAlert className="mx-auto h-6 w-6 text-muted-foreground" aria-hidden />
                    <h1 className="mt-3 text-lg font-semibold text-foreground">Admin access required</h1>
                    <p className="mt-1.5 text-sm leading-relaxed text-muted-foreground">
                        This area is limited to ADMIN accounts. Ask the deployment owner to promote your account.
                    </p>
                    <Link
                        to="/"
                        className="mt-4 inline-flex min-h-11 items-center rounded-md border border-border px-4 text-sm text-foreground transition-colors hover:border-primary/50 hover:text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40"
                    >
                        Back to the app
                    </Link>
                </div>
            </div>
        );
    }

    return (
        <StepUpProvider canUsePassword={identity.data.stepUp.password}>
            <Routes>
                <Route element={<AdminShell identity={identity.data} />}>
                    <Route index element={<AdminDashboard />} />
                    <Route path="users" element={<AdminUsers />} />
                    <Route path="users/:userId" element={<AdminUsers />} />
                    <Route path="audit-log" element={<AdminAuditLog />} />
                    <Route path="traffic" element={<AdminTraffic />} />
                    <Route path="storage" element={<AdminStorageAndDb />} />
                    <Route path="server" element={<AdminServer />} />
                    <Route path="settings" element={<AdminSettings />} />
                    <Route path="*" element={<Navigate to="/admin" replace />} />
                </Route>
            </Routes>
        </StepUpProvider>
    );
}
