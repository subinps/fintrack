import { Link } from 'react-router-dom';
import { ArrowLeft, Mail, Shield, Trash2 } from 'lucide-react';
import { EditorialShell } from '@/components/editorial/EditorialShell';
import { DocSection, DocShell } from '@/components/editorial/DocShell';

const SECTIONS = [
  { id: 'in-app', label: 'Delete in the app', group: 'How to delete' },
  { id: 'email', label: 'Request by email', group: 'How to delete' },
  { id: 'local-mode', label: 'Local-only mobile data', group: 'How to delete' },
  { id: 'what-is-deleted', label: 'What gets deleted', group: 'Data impact' },
  { id: 'retention', label: 'Timing & retained records', group: 'Data impact' },
];

export function DeleteAccountPage() {
  return (
    <EditorialShell>
      <DocShell
        eyebrow="Account · Data Deletion"
        title={
          <>
            Delete your <em>account.</em>
          </>
        }
        lede="How to permanently delete your fynd.money hosted account and associated personal data on web, Android, or by email - plus how to erase offline local-only mobile data."
        meta={
          <>
            <span className="ed-chip">Updated December 19, 2026</span>
            <span className="ed-chip">Self-service deletion</span>
          </>
        }
        sections={SECTIONS}
      >
        <DocSection id="in-app" title="1. Delete directly inside fynd.money" kicker="How to delete">
          <p className="ed-prose">
            You can permanently delete your hosted account without contacting support:
          </p>
          <ul className="ed-prose list-disc space-y-2 pl-5">
            <li>
              <strong>Web app:</strong> Sign in at{' '}
              <a href="https://fynd.money" className="ed-link">
                fynd.money
              </a>
              , open <strong>Profile → Account Settings → Delete Account</strong>, request the 6-digit verification code
              sent to your email, enter it, and confirm permanent deletion.
            </li>
            <li>
              <strong>Mobile app (Server Mode):</strong> Open <strong>More → Account → Delete account</strong> (or open{' '}
              <a href="https://fynd.money" className="ed-link">
                fynd.money
              </a>{' '}
              in your browser), complete the email verification code check, and confirm deletion.
            </li>
          </ul>
          <p className="ed-prose mt-3">
            If you want to keep a copy first, use <strong>Export data (JSON)</strong> before confirming deletion.
          </p>
        </DocSection>

        <DocSection id="email" title="2. Request deletion by email" kicker="How to delete">
          <p className="ed-prose">
            If you cannot access your account or app, send a deletion request from the email address registered with
            your account to{' '}
            <a href="mailto:admin@fynd.money?subject=Account%20Deletion%20Request" className="ed-link">
              admin@fynd.money
            </a>{' '}
            with the subject <strong>Account Deletion Request</strong>.
          </p>
          <p className="ed-prose mt-3">
            After verifying ownership of the registered email address, we permanently delete the hosted account and
            respond with confirmation within 7 business days (typically faster).
          </p>
        </DocSection>

        <DocSection id="local-mode" title="3. Offline / Local-only mobile data" kicker="How to delete">
          <p className="ed-prose">
            If you use the mobile app in <strong>Local Mode</strong>, no hosted account or server data exists - your
            ledger is stored solely inside an encrypted SQLCipher database on your phone. To erase it permanently:
          </p>
          <ul className="ed-prose list-disc space-y-2 pl-5">
            <li>Clear the app&rsquo;s storage in Android system settings, or uninstall the fynd.money app.</li>
            <li>Because Android Auto Backup is disabled (<code>allowBackup=&quot;false&quot;</code>), uninstalling wipes all local ledger data immediately.</li>
          </ul>
        </DocSection>

        <DocSection id="what-is-deleted" title="4. What gets deleted" kicker="Data impact">
          <p className="ed-prose">
            Deleting a hosted account cascades across your records on fynd.money:
          </p>
          <ul className="ed-prose list-disc space-y-2 pl-5">
            <li>Profile details (name, email address, Google sign-in link, password hash, preferences, timezone).</li>
            <li>All accounts, transactions, splits, history logs, budgets, goals, recurring rules, automations (finScript), and tax profile.</li>
            <li>Synced encrypted AI provider keys, memories, storage connection credentials, MCP tokens, OAuth grants, active sessions, and notifications.</li>
            <li>Receipt attachments stored on the server&rsquo;s default storage or Cloudflare R2 (files stored inside your own connected Google Drive or Telegram account remain under your control in those services).</li>
          </ul>
        </DocSection>

        <DocSection id="retention" title="5. Timing, self-hosted instances & retained records" kicker="Data impact">
          <ul className="ed-prose list-disc space-y-2 pl-5">
            <li>
              <strong>Immediate removal:</strong> Live database rows and active sessions/tokens are deleted immediately
              when you confirm deletion in the app.
            </li>
            <li>
              <strong>Server backups &amp; minimal audit logs:</strong> Encrypted database backups expire on the server
              backup rotation schedule (if applicable). Non-financial security audit records that reference an admin
              action (without ledger entries, amounts, or AI messages) may remain for security integrity.
            </li>
            <li>
              <strong>Self-hosted instances:</strong> If you use a self-hosted fynd.money server run by yourself or
              someone else, contact that server&rsquo;s administrator or delete the account directly on that instance.
            </li>
          </ul>
          <div className="mt-6 flex flex-wrap gap-3 border-t border-[hsl(var(--ed-rule))] pt-5">
            <a
              href="mailto:admin@fynd.money?subject=Account%20Deletion%20Request"
              className="inline-flex min-h-[42px] items-center gap-2 rounded-[8px] bg-primary-solid px-4 text-[13px] font-medium text-white transition-colors hover:bg-primary-solid/90"
            >
              <Mail className="h-3.5 w-3.5" aria-hidden="true" /> Email deletion request
            </a>
            <Link
              to="/privacy"
              className="inline-flex min-h-[42px] items-center gap-1.5 rounded-[8px] border border-[hsl(var(--ed-rule-strong))] px-4 text-[13px] text-foreground transition-colors hover:border-[hsl(var(--ed-accent))]"
            >
              <Shield className="h-3.5 w-3.5" aria-hidden="true" /> Privacy policy
            </Link>
            <Link
              to="/landing"
              className="inline-flex min-h-[42px] items-center gap-1.5 rounded-[8px] border border-[hsl(var(--ed-rule-strong))] px-4 text-[13px] text-foreground transition-colors hover:border-[hsl(var(--ed-accent))]"
            >
              <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" /> Back to overview
            </Link>
          </div>
          <p className="mt-4 flex items-center gap-1.5 text-[12px] text-muted-foreground">
            <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
            Permanent deletion cannot be undone once confirmed.
          </p>
        </DocSection>
      </DocShell>
    </EditorialShell>
  );
}
