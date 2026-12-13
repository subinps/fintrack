import { Link } from 'react-router-dom';
import { ArrowLeft, FileText } from 'lucide-react';
import { EditorialShell } from '@/components/editorial/EditorialShell';
import { DocSection, DocShell } from '@/components/editorial/DocShell';

const SECTIONS = [
  { id: 'collected', label: 'Information collected', group: 'Data' },
  { id: 'usage', label: 'How data is used', group: 'Data' },
  { id: 'security', label: 'Encryption & keys', group: 'Security' },
  { id: 'sharing', label: 'Third parties & AI BYOK', group: 'Security' },
  { id: 'choices', label: 'Export & deletion', group: 'Control' },
  { id: 'contact', label: 'Contact', group: 'Control' },
];

export function PrivacyPage() {
  return (
    <EditorialShell>
      <DocShell
        eyebrow="Legal · Privacy"
        title={
          <>
            Privacy <em>policy.</em>
          </>
        }
        lede="How Fynd Money stores your ledger, hashes credentials, syncs AI BYOK keys, and lets you export or erase everything."
        meta={
          <>
            <span className="ed-chip">Updated January 22, 2026</span>
            <span className="ed-chip">No third-party analytics</span>
          </>
        }
        sections={SECTIONS}
      >
        <DocSection id="collected" title="1. Information we collect" kicker="Data">
          <p className="ed-prose">
            Fynd Money collects only the data you enter to operate your ledger and synchronize across devices:
          </p>
          <ul className="ed-prose list-disc space-y-2 pl-5">
            <li>Account identifiers such as your name and email address (or Google OAuth subject if linked).</li>
            <li>Accounts, transactions, splits, budgets, investments, attachments, and preferences you create.</li>
            <li>Encrypted AI provider API keys and memories when you enable synced BYOK AI assistance.</li>
          </ul>
        </DocSection>

        <DocSection id="usage" title="2. How your information is used" kicker="Data">
          <p className="ed-prose">
            Your records are used exclusively to compute your balances, reports, reminders, and automations, and to
            deliver account security emails (verification, password resets, and session alerts). Fynd Money does not run
            third-party advertising trackers or sell user data.
          </p>
        </DocSection>

        <DocSection id="security" title="3. Security & encryption" kicker="Security">
          <p className="ed-prose">
            Passwords are hashed with bcrypt, refresh tokens are stored hashed and rotated per session, and synced BYOK
            AI keys are encrypted at rest with per-user AES-GCM secrets before hitting the database.
          </p>
        </DocSection>

        <DocSection id="sharing" title="4. Third-party providers & AI BYOK" kicker="Security">
          <p className="ed-prose">
            We do not share your personal ledger with third parties except when you explicitly direct Fynd Money to call an
            external integration (for example, your chosen AI provider when sending a chat turn/receipt or market-price
            lookups), or where legally required.
          </p>
        </DocSection>

        <DocSection id="choices" title="5. Export, retention & deletion" kicker="Control">
          <p className="ed-prose">
            You can export your ledger data or delete your account at any time inside Fynd Money. Mobile users may also
            run completely offline with an on-device SQLite database without creating a hosted account.
          </p>
        </DocSection>

        <DocSection id="contact" title="6. Contact" kicker="Control">
          <p className="ed-prose">
            Questions about privacy or data handling can be sent to{' '}
            <a href="mailto:mail@find.money" className="ed-link">
              mail@find.money
            </a>
            .
          </p>
          <div className="mt-6 flex flex-wrap gap-3 border-t border-[hsl(var(--ed-rule))] pt-5">
            <Link
              to="/terms"
              className="inline-flex min-h-[42px] items-center gap-2 rounded-[8px] bg-primary-solid px-4 text-[13px] font-medium text-white transition-colors hover:bg-primary-solid/90"
            >
              <FileText className="h-3.5 w-3.5" aria-hidden="true" /> Read terms of service
            </Link>
            <Link
              to="/landing"
              className="inline-flex min-h-[42px] items-center gap-1.5 rounded-[8px] border border-[hsl(var(--ed-rule-strong))] px-4 text-[13px] text-foreground transition-colors hover:border-[hsl(var(--ed-accent))]"
            >
              <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" /> Back to overview
            </Link>
          </div>
        </DocSection>
      </DocShell>
    </EditorialShell>
  );
}
