import { Link } from 'react-router-dom';
import { ArrowLeft, Shield, Trash2 } from 'lucide-react';
import { EditorialShell } from '@/components/editorial/EditorialShell';
import { DocSection, DocShell } from '@/components/editorial/DocShell';

const SECTIONS = [
  { id: 'acceptance', label: 'Acceptance of terms', group: 'Agreement' },
  { id: 'license', label: 'Source-available license', group: 'Agreement' },
  { id: 'hosted', label: 'Hosted service & accounts', group: 'Service' },
  { id: 'ownership', label: 'Your data & deletion', group: 'Ownership' },
  { id: 'third-party', label: 'AI keys, MCP & storage', group: 'Ownership' },
  { id: 'disclaimer', label: 'No financial advice & liability', group: 'Legal' },
  { id: 'updates', label: 'Changes & contact', group: 'Legal' },
];

export function TermsPage() {
  return (
    <EditorialShell>
      <DocShell
        eyebrow="Legal · Terms"
        title={
          <>
            Terms of <em>service.</em>
          </>
        }
        lede="Terms governing the fynd.money hosted web service, the Google Play / mobile app, and the PolyForm Noncommercial 1.0.0 source-available software."
        meta={
          <>
            <span className="ed-chip">Updated December 19, 2026</span>
            <span className="ed-chip">PolyForm Noncommercial 1.0.0</span>
          </>
        }
        sections={SECTIONS}
      >
        <DocSection id="acceptance" title="1. Acceptance of terms" kicker="Agreement">
          <p className="ed-prose">
            By accessing or using fynd.money (the hosted web service at <code>fynd.money</code>, its API/MCP endpoint,
            or the mobile app distributed via Google Play or direct builds), you agree to these Terms of Service and our{' '}
            <Link to="/privacy" className="ed-link">
              Privacy Policy
            </Link>
            . If you do not agree, do not use the hosted service or app.
          </p>
        </DocSection>

        <DocSection id="license" title="2. Source-available license (non-commercial)" kicker="Agreement">
          <p className="ed-prose">
            The fynd.money source code is made available under the{' '}
            <a
              href="https://polyformproject.org/licenses/noncommercial/1.0.0"
              target="_blank"
              rel="noreferrer"
              className="ed-link"
            >
              PolyForm Noncommercial License 1.0.0
            </a>{' '}
            (source-available, not OSI-approved open source).
          </p>
          <ul className="ed-prose list-disc space-y-2 pl-5">
            <li>You may inspect, self-host, modify, and share fynd.money for personal, educational, research, and non-commercial purposes.</li>
            <li>You may <strong>not</strong> use fynd.money or modified versions for commercial purposes, resell it, or offer it as a paid or ad-supported SaaS without a separate written commercial license from fynd.money (<code>admin@fynd.money</code>).</li>
            <li>You must preserve the copyright and license notices on any distributed copies or modifications.</li>
          </ul>
        </DocSection>

        <DocSection id="hosted" title="3. Hosted service & acceptable use" kicker="Service">
          <p className="ed-prose">
            You may use the hosted fynd.money service for personal bookkeeping, budgeting, portfolio tracking, and shared
            expense tracking with friends or household members. When using hosted infrastructure:
          </p>
          <ul className="ed-prose list-disc space-y-2 pl-5">
            <li>Keep your login credentials, Google account, refresh tokens, and scoped MCP / API tokens confidential.</li>
            <li>Do not probe, scrape, overload, reverse-engineer access controls, or disrupt shared API/MCP servers.</li>
            <li>Do not use shared split groups to send spam, abusive notes, or unlawful content to other users.</li>
            <li>We may suspend or terminate hosted accounts that violate these rules or threaten platform security.</li>
          </ul>
          <p className="ed-prose mt-3">
            When you self-host fynd.money on your own server, you (or your server administrator) are solely responsible
            for hosting security, backups, updates, SMTP delivery, and compliance with applicable laws.
          </p>
        </DocSection>

        <DocSection id="ownership" title="4. Your data & account deletion" kicker="Ownership">
          <p className="ed-prose">
            All accounts, ledger entries, receipts, budgets, and scripts you enter remain yours. You may export your
            data as JSON/XLSX/CSV or permanently delete your account at any time - see our{' '}
            <Link to="/delete-account" className="ed-link">
              Account Deletion page
            </Link>
            . For mobile Local Mode, you are responsible for keeping backups before uninstalling or resetting your device.
          </p>
        </DocSection>

        <DocSection id="third-party" title="5. Third-party AI keys (BYOK), MCP & storage" kicker="Ownership">
          <ul className="ed-prose list-disc space-y-2 pl-5">
            <li>Third-party AI provider API keys (Gemini, OpenAI, Anthropic, OpenRouter, NVIDIA NIM, custom endpoints) are billed and governed by the provider you choose.</li>
            <li>AI-generated transaction drafts, receipt parses, and categorizations can contain errors - always review drafts before approving them into your ledger.</li>
            <li>External MCP clients act under the scopes and write mode you configure (Draft vs. Direct). Revoke unused keys promptly.</li>
            <li>Optional connected storage backends (your Google Drive or Telegram account) are governed by those providers&rsquo; terms and quotas.</li>
          </ul>
        </DocSection>

        <DocSection id="disclaimer" title="6. No financial advice, warranty disclaimer & liability" kicker="Legal">
          <p className="ed-prose">
            fynd.money is a personal bookkeeping tool provided <strong>&ldquo;as is&rdquo;</strong> and{' '}
            <strong>&ldquo;as available&rdquo;</strong> without warranties of any kind. It does <strong>not</strong>{' '}
            provide financial, investment, tax, accounting, or legal advice. Tax slab tables, loan schedules, market
            prices, and AI outputs are informational only - verify critical numbers independently or with a qualified
            professional.
          </p>
          <p className="ed-prose mt-3">
            To the fullest extent permitted by law, fynd.money and its contributors are not liable for any indirect,
            incidental, special, or consequential damages, data loss, or financial decisions arising from use of the
            hosted service, mobile app, or source code.
          </p>
        </DocSection>

        <DocSection id="updates" title="7. Plans, trial, cancellation & billing" kicker="Billing">
          <p className="ed-prose">
            <strong>Local Mode</strong> on Android stores your ledger solely on your device and is always free.{' '}
            <strong>Self-hosted instances</strong> do not enforce trials or paywalls.{' '}
            <strong>Hosted Cloud Mode</strong> on fynd.money (web and Android sync, cloud receipt storage, shared
            goals, server-side automations, notifications, and MCP access) includes a <strong>1-month free trial</strong>{' '}
            with no card required, after which continued Cloud Mode writes are <strong>₹89 per month</strong>.
          </p>
          <ul className="ed-prose mt-3 list-disc space-y-2 pl-5">
            <li><strong>Cancellation:</strong> You may cancel your web subscription anytime from Profile &rarr; Account &rarr; Plan &amp; Billing (cancels at the end of the current paid period). Android subscriptions are managed through Google Play.</li>
            <li><strong>After trial expiry:</strong> Read access, JSON/CSV/XLSX exports, and account deletion remain open so you never lose access to your data. Only new Cloud Mode writes pause until you subscribe or switch to Local Mode.</li>
            <li><strong>Payment processors:</strong> Web billing is processed by Razorpay (UPI, cards, netbanking); Android in-app billing uses Google Play Billing.</li>
          </ul>
        </DocSection>

        <DocSection id="changes" title="8. Changes & contact" kicker="Legal">
          <p className="ed-prose">
            We may update these terms as the software and hosted service evolve. The effective date appears at the top
            of this page; continued use after changes take effect means you accept the updated terms. Questions or
            commercial licensing inquiries:{' '}
            <a href="mailto:admin@fynd.money" className="ed-link">
              admin@fynd.money
            </a>
            .
          </p>
          <div className="mt-6 flex flex-wrap gap-3 border-t border-[hsl(var(--ed-rule))] pt-5">
            <Link
              to="/privacy"
              className="inline-flex min-h-[42px] items-center gap-2 rounded-[8px] bg-primary-solid px-4 text-[13px] font-medium text-white transition-colors hover:bg-primary-solid/90"
            >
              <Shield className="h-3.5 w-3.5" aria-hidden="true" /> Privacy policy
            </Link>
            <Link
              to="/delete-account"
              className="inline-flex min-h-[42px] items-center gap-1.5 rounded-[8px] border border-[hsl(var(--ed-rule-strong))] px-4 text-[13px] text-foreground transition-colors hover:border-[hsl(var(--ed-accent))]"
            >
              <Trash2 className="h-3.5 w-3.5" aria-hidden="true" /> Account deletion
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
