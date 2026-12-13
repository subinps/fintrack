import { Link } from 'react-router-dom';
import { ArrowLeft, Shield } from 'lucide-react';
import { EditorialShell } from '@/components/editorial/EditorialShell';
import { DocSection, DocShell } from '@/components/editorial/DocShell';

const SECTIONS = [
  { id: 'acceptance', label: 'Acceptance of terms', group: 'Agreement' },
  { id: 'license', label: 'Personal use & source', group: 'Agreement' },
  { id: 'ownership', label: 'Your data & ledger', group: 'Ownership' },
  { id: 'disclaimer', label: 'Disclaimer & liability', group: 'Legal' },
  { id: 'updates', label: 'Changes & governing law', group: 'Legal' },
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
        lede="Plain rules governing how fynd.money may be used on the hosted instance or self-hosted deployments."
        meta={
          <>
            <span className="ed-chip">Updated January 22, 2026</span>
            <span className="ed-chip">Personal finance ledger</span>
          </>
        }
        sections={SECTIONS}
      >
        <DocSection id="acceptance" title="1. Acceptance of terms" kicker="Agreement">
          <p className="ed-prose">
            By accessing or using fynd.money on any hosted web, API, or mobile client, you agree to these Terms of Service
            and applicable laws. If you do not agree with any provision here, discontinue using the hosted service.
          </p>
        </DocSection>

        <DocSection id="license" title="2. Personal use & hosted access" kicker="Agreement">
          <p className="ed-prose">
            You are granted a personal, non-exclusive license to track your accounts, budgets, investments, and shared
            group expenses through fynd.money. Open-source distributions remain governed by the repository MIT license.
          </p>
          <ul className="ed-prose list-disc space-y-2 pl-5">
            <li>Do not probe, disrupt, or overload shared hosted API infrastructure or bypass authentication checks.</li>
            <li>Keep your credentials, refresh tokens, and scoped MCP / API keys confidential.</li>
            <li>Third-party AI keys (BYOK) are billed and governed under the provider you connect.</li>
          </ul>
        </DocSection>

        <DocSection id="ownership" title="3. Your ledger & data ownership" kicker="Ownership">
          <p className="ed-prose">
            All financial records, transactions, attachments, and scripts you enter remain yours. You may export your
            data at any time or permanently delete your account from Profile &rarr; Account Settings.
          </p>
        </DocSection>

        <DocSection id="disclaimer" title="4. Warranty disclaimer & liability" kicker="Legal">
          <p className="ed-prose">
            fynd.money is provided on an &ldquo;as is&rdquo; and &ldquo;as available&rdquo; basis for personal bookkeeping
            and informational tracking, without financial, tax, or investment advice warranties.
          </p>
          <p className="ed-prose">
            To the fullest extent permitted by law, fynd.money and its contributors are not liable for indirect,
            incidental, or consequential losses resulting from use or unavailability of the software.
          </p>
        </DocSection>

        <DocSection id="updates" title="5. Modifications & governing law" kicker="Legal">
          <p className="ed-prose">
            These terms may be revised as features evolve; the effective date appears at the top of this page. Continued
            use after revisions take effect constitutes acceptance of the updated terms.
          </p>
          <div className="mt-6 flex flex-wrap gap-3 border-t border-[hsl(var(--ed-rule))] pt-5">
            <Link
              to="/privacy"
              className="inline-flex min-h-[42px] items-center gap-2 rounded-[8px] bg-primary-solid px-4 text-[13px] font-medium text-white transition-colors hover:bg-primary-solid/90"
            >
              <Shield className="h-3.5 w-3.5" aria-hidden="true" /> Read privacy policy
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
