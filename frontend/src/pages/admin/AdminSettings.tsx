import { useEffect, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { adminApi, errorMessage } from '@/lib/adminApi';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import { useStepUp } from './StepUp';
import { ErrorState, PageHeader, formatNumber } from './ui';
import { cn } from '@/lib/utils';

const SIGNUP_COPY: Record<'open' | 'first-user' | 'closed', string> = {
    open: 'Anyone can create an account.',
    'first-user': 'Only the first account can register; later sign-ups are refused.',
    closed: 'No new accounts. Existing users keep access.',
};

export function AdminSettings() {
    const queryClient = useQueryClient();
    const { runWithStepUp } = useStepUp();
    const settings = useQuery({ queryKey: ['admin', 'settings'], queryFn: adminApi.settings });
    const [saving, setSaving] = useState<string | null>(null);
    const [versions, setVersions] = useState<Record<'web' | 'android' | 'ios', { min: string; latest: string; notes: string }> | null>(null);
    const [retentionDraft, setRetentionDraft] = useState<{ metricsDays?: string; auditDays?: string }>({});

    useEffect(() => {
        if (settings.data && !versions) setVersions(settings.data.appVersions);
    }, [settings.data, versions]);

    if (settings.isError) return <ErrorState message="Could not load settings." onRetry={() => settings.refetch()} />;
    if (!settings.data || !versions) {
        return (
            <div className="space-y-5">
                <PageHeader eyebrow="Controls" title="Settings" description="Loading runtime settings…" />
                <div className="panel h-40 animate-pulse bg-muted/30" />
            </div>
        );
    }

    const data = settings.data;
    const effectiveMetricsDraft = retentionDraft.metricsDays ?? String(data.retention.metricsDays);
    const effectiveAuditDraft = retentionDraft.auditDays ?? String(data.retention.auditDays);

    const save = async (label: string, body: unknown, sensitive: boolean, stepUpAction = 'settings.update') => {
        setSaving(label);
        try {
            if (sensitive) await runWithStepUp({ action: stepUpAction }, (token) => adminApi.updateSettings(body, token));
            else await adminApi.updateSettings(body);
            await settings.refetch();
            void queryClient.invalidateQueries({ queryKey: ['admin', 'dashboard'] });
            toast.success(`${label} saved`);
        } catch (error) {
            toast.error(errorMessage(error, `${label} could not be saved`));
        } finally {
            setSaving(null);
        }
    };

    const saveRetention = async () => {
        const patch: { metricsDays?: number; auditDays?: number } = {};
        let isDecrease = false;
        if (retentionDraft.metricsDays !== undefined) {
            const metricsDays = Number(retentionDraft.metricsDays);
            if (!Number.isFinite(metricsDays)) {
                toast.error('Enter valid day counts for retention.');
                return;
            }
            if (metricsDays !== data.retention.metricsDays) {
                patch.metricsDays = metricsDays;
                if (metricsDays < data.retention.metricsDays) isDecrease = true;
            }
        }
        if (retentionDraft.auditDays !== undefined) {
            const auditDays = Number(retentionDraft.auditDays);
            if (!Number.isFinite(auditDays)) {
                toast.error('Enter valid day counts for retention.');
                return;
            }
            if (auditDays !== data.retention.auditDays) {
                patch.auditDays = auditDays;
                if (auditDays < data.retention.auditDays) isDecrease = true;
            }
        }
        if (Object.keys(patch).length === 0) {
            toast.message('No retention changes to save.');
            return;
        }
        await save(
            'Retention',
            { retention: patch },
            isDecrease,
            isDecrease ? 'settings.retention_decrease' : 'settings.update',
        );
        setRetentionDraft({});
    };

    const runRetention = async () => {
        setSaving('Retention');
        try {
            const result = (await runWithStepUp({ action: 'retention.run' }, (token) => adminApi.runRetention(token))) as { metricsRemoved: number };
            toast.success(`Pruned ${formatNumber(result.metricsRemoved)} metric rollups`);
            await settings.refetch();
        } catch (error) {
            toast.error(errorMessage(error, 'Retention run failed'));
        } finally {
            setSaving(null);
        }
    };

    return (
        <div className="space-y-5">
            <PageHeader
                eyebrow="Controls"
                title="Settings"
                description="Runtime switches stored in the database. Changes apply immediately and are attributed to you in the audit log."
            />

            <section className="panel p-5" aria-labelledby="signup-heading">
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                    <h2 id="signup-heading" className="text-sm font-medium text-foreground">Sign-ups</h2>
                    <p className="text-xs text-muted-foreground">
                        Source: {data.signupModeSource === 'panel' ? 'this panel' : `environment (ALLOW_SIGNUP=${data.envSignupMode})`}
                    </p>
                </div>
                <div className="mt-3 grid gap-2 sm:grid-cols-3" role="radiogroup" aria-label="Signup mode">
                    {data.allowedSignupModes.map((mode) => (
                        <button
                            key={mode}
                            type="button"
                            role="radio"
                            aria-checked={data.signupMode === mode}
                            disabled={saving !== null}
                            onClick={() => save('Signup mode', { signupMode: mode }, true)}
                            className={cn(
                                'min-h-11 rounded-md border p-3 text-left text-sm transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40',
                                data.signupMode === mode ? 'border-primary/60 bg-primary/10 text-foreground' : 'border-border text-muted-foreground hover:border-primary/30 hover:text-foreground'
                            )}
                        >
                            <span className="mono block text-[11px] uppercase tracking-wider">{mode}</span>
                            <span className="mt-1 block text-xs leading-relaxed">{SIGNUP_COPY[mode]}</span>
                        </button>
                    ))}
                </div>
                <p className="mt-2 text-xs text-muted-foreground">Changing this needs your password (step-up).</p>
            </section>

            <section className="panel p-5" aria-labelledby="maintenance-heading">
                <div className="flex items-start justify-between gap-4">
                    <div>
                        <h2 id="maintenance-heading" className="text-sm font-medium text-foreground">Maintenance mode</h2>
                        <p className="mt-1 max-w-xl text-xs leading-relaxed text-muted-foreground">
                            API calls answer 503 with a friendly message. Sign-in, health probes and this panel stay available so you can switch it back off.
                        </p>
                    </div>
                    <Switch
                        checked={data.maintenanceMode}
                        disabled={saving !== null}
                        aria-label="Maintenance mode"
                        onCheckedChange={(checked) => save('Maintenance mode', { maintenanceMode: checked }, true)}
                    />
                </div>
            </section>

            <section className="panel p-5" aria-labelledby="versions-heading">
                <h2 id="versions-heading" className="text-sm font-medium text-foreground">App versions</h2>
                <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
                    Served publicly at <span className="mono">/api/app/versions</span> so the web and mobile clients can prompt for an update.
                </p>
                <div className="mt-4 space-y-4">
                    {(['web', 'android', 'ios'] as const).map((platform) => (
                        <div key={platform} className="grid gap-2 sm:grid-cols-[80px_1fr_1fr_2fr] sm:items-end">
                            <p className="mono pt-2 text-xs uppercase tracking-wider text-muted-foreground">{platform}</p>
                            <div className="space-y-1">
                                <Label htmlFor={`${platform}-min`} className="text-[11px] text-muted-foreground">Minimum</Label>
                                <Input
                                    id={`${platform}-min`}
                                    value={versions[platform].min}
                                    onChange={(event) => setVersions({ ...versions, [platform]: { ...versions[platform], min: event.target.value } })}
                                    className="h-11 font-mono"
                                    inputMode="numeric"
                                />
                            </div>
                            <div className="space-y-1">
                                <Label htmlFor={`${platform}-latest`} className="text-[11px] text-muted-foreground">Latest</Label>
                                <Input
                                    id={`${platform}-latest`}
                                    value={versions[platform].latest}
                                    onChange={(event) => setVersions({ ...versions, [platform]: { ...versions[platform], latest: event.target.value } })}
                                    className="h-11 font-mono"
                                    inputMode="numeric"
                                />
                            </div>
                            <div className="space-y-1">
                                <Label htmlFor={`${platform}-notes`} className="text-[11px] text-muted-foreground">What&apos;s new</Label>
                                <Input
                                    id={`${platform}-notes`}
                                    value={versions[platform].notes}
                                    onChange={(event) => setVersions({ ...versions, [platform]: { ...versions[platform], notes: event.target.value } })}
                                    className="h-11"
                                    maxLength={500}
                                />
                            </div>
                        </div>
                    ))}
                </div>
                <Button variant="outline" className="mt-4 h-11" disabled={saving !== null} onClick={() => save('App versions', { appVersions: versions }, false)}>
                    {saving === 'App versions' ? 'Saving…' : 'Save versions'}
                </Button>
            </section>

            <section className="panel p-5" aria-labelledby="retention-heading">
                <h2 id="retention-heading" className="text-sm font-medium text-foreground">Data retention</h2>
                <div className="mt-3 grid gap-3 sm:grid-cols-2">
                    <div className="space-y-1">
                        <Label htmlFor="metrics-days" className="text-xs text-muted-foreground">Traffic rollups kept (days)</Label>
                        <Input
                            id="metrics-days"
                            type="number"
                            min={data.retentionLimits.metricsDays.min}
                            max={data.retentionLimits.metricsDays.max}
                            value={effectiveMetricsDraft}
                            onChange={(event) => setRetentionDraft((prev) => ({ ...prev, metricsDays: event.target.value }))}
                            className="h-11 font-mono"
                        />
                    </div>
                    <div className="space-y-1">
                        <Label htmlFor="audit-days" className="text-xs text-muted-foreground">Audit entries kept (days)</Label>
                        <Input
                            id="audit-days"
                            type="number"
                            min={data.retentionLimits.auditDays.min}
                            max={data.retentionLimits.auditDays.max}
                            value={effectiveAuditDraft}
                            onChange={(event) => setRetentionDraft((prev) => ({ ...prev, auditDays: event.target.value }))}
                            className="h-11 font-mono"
                        />
                    </div>
                </div>
                <div className="mt-3 flex flex-wrap gap-2">
                    <Button variant="outline" className="h-11" disabled={saving !== null} onClick={saveRetention}>
                        {saving === 'Retention' ? 'Saving…' : 'Save retention'}
                    </Button>
                    <Button variant="outline" className="h-11" disabled={saving !== null} onClick={runRetention}>
                        {saving === 'Retention' ? 'Running…' : 'Run retention now'}
                    </Button>
                </div>
            </section>

            <section className="panel p-5" aria-labelledby="network-heading">
                <h2 id="network-heading" className="text-sm font-medium text-foreground">Network access</h2>
                <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
                    The panel is restricted by <span className="mono">ADMIN_ALLOWED_IPS</span> in the environment. Loopback is always allowed; changes take
                    effect on restart. Edit it there rather than in the browser so a mistake cannot lock everyone out.
                </p>
                <ul className="mt-3 flex flex-wrap gap-2">
                    {data.adminAllowedIps.length === 0 ? (
                        <li className="text-xs text-muted-foreground">No IP restriction: any network can reach the panel (still requires an ADMIN account).</li>
                    ) : (
                        data.adminAllowedIps.map((ip) => (
                            <li key={ip} className="mono rounded-full border border-border/60 px-2.5 py-1 text-[11px] text-foreground">
                                {ip}
                            </li>
                        ))
                    )}
                </ul>
            </section>
        </div>
    );
}
