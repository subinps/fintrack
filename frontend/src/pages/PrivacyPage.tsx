import { Link } from 'react-router-dom';
import { ArrowLeft, FileText, Trash2 } from 'lucide-react';
import { EditorialShell } from '@/components/editorial/EditorialShell';
import { DocSection, DocShell } from '@/components/editorial/DocShell';

const SECTIONS = [
  { id: 'modes', label: 'Hosted, self-hosted & local', group: 'Overview' },
  { id: 'collected', label: 'Information collected', group: 'Data' },
  { id: 'permissions', label: 'Mobile permissions', group: 'Data' },
  { id: 'usage', label: 'How data is used', group: 'Data' },
  { id: 'security', label: 'Encryption & security', group: 'Security' },
  { id: 'sharing', label: 'Third parties, storage & AI', group: 'Security' },
  { id: 'choices', label: 'Export, retention & deletion', group: 'Control' },
  { id: 'children', label: 'Children & updates', group: 'Control' },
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
        lede="How fynd.money handles your financial ledger, mobile permissions, optional receipt storage, BYOK AI keys, and data deletion - whether you use fynd.money, self-host it, or stay fully offline."
        meta={
          <>
            <span className="ed-chip">Updated December 28, 2026</span>
            <span className="ed-chip">No ads or tracking SDKs</span>
          </>
        }
        sections={SECTIONS}
      >
        <DocSection id="modes" title="1. Hosted, self-hosted & local-only modes" kicker="Overview">
          <p className="ed-prose">
            fynd.money can be used in three ways, and your data flows differently in each:
          </p>
          <ul className="ed-prose list-disc space-y-2 pl-5">
            <li>
              <strong>Hosted service (fynd.money):</strong> Data you enter is stored in the hosted PostgreSQL database
              operated by fynd.money, scoped strictly to your account.
            </li>
            <li>
              <strong>Self-hosted instance:</strong> Data is stored exclusively on the server and database operated by
              you or your instance administrator. That operator controls backups, SMTP email delivery, storage, and
              retention settings.
            </li>
            <li>
              <strong>Mobile Local Mode (offline):</strong> All accounts, entries, budgets, and settings live solely in
              an encrypted SQLCipher SQLite database on your device. No account is created and no ledger data is sent to
              fynd.money servers.
            </li>
          </ul>
        </DocSection>

        <DocSection id="collected" title="2. Information we collect" kicker="Data">
          <p className="ed-prose">
            In Hosted Mode (and on self-hosted servers), fynd.money stores only what is needed to run your ledger:
          </p>
          <ul className="ed-prose list-disc space-y-2 pl-5">
            <li>Account identifiers: name, email address, bcrypt-hashed password (when set), optional Google OAuth account ID, and timezone.</li>
            <li>Financial records you create: accounts, transactions, double-entry splits, transaction history logs, budgets, goals, debts/loans, investments, tax profile, recurring rules, automations (finScript), and shared split groups.</li>
            <li>Optional receipt attachments you upload or share to the app.</li>
            <li>Optional synced AI settings (provider API keys encrypted at rest with AES-256-GCM and saved user memories) and optional connected storage credentials (encrypted at rest).</li>
            <li>Security &amp; operational metadata: active session records (hashed refresh token, device label, IP, last active time), scoped MCP tokens (stored hashed), and optional MCP tool-call audit logs (which you can pause or clear).</li>
          </ul>
        </DocSection>

        <DocSection id="permissions" title="3. Mobile app permissions" kicker="Data">
          <p className="ed-prose">
            The Android and iOS apps request only the permissions needed for features you choose to use:
          </p>
          <ul className="ed-prose list-disc space-y-2 pl-5">
            <li><strong>Camera (optional):</strong> Used only when you photograph a receipt or bill to attach or scan.</li>
            <li><strong>Notifications (optional):</strong> Used for local bill reminders, draft alerts, and push notifications you enable.</li>
            <li><strong>Biometrics / Fingerprint / Face ID (optional):</strong> Used solely by the OS to unlock the app locally; biometric data never leaves your device.</li>
            <li><strong>Share sheet (user-initiated):</strong> Lets you share receipt images or payment text into fynd.money with an optional note to draft a transaction.</li>
            <li><strong>Android Auto Backup disabled:</strong> Local database and session files are excluded from unencrypted device cloud backups (<code>allowBackup=&quot;false&quot;</code>).</li>
            <li><strong>Notification listener (optional, off by default):</strong> If you explicitly opt in on Android, fynd.money reads notification titles and text only from the payment/bank apps you select so it can draft transactions for your review. Unselected apps are ignored, sensitive alerts (such as OTP, PIN, CVV, passcode, and 2FA codes) are blocked by default before queueing, logging, or AI processing, and data is never sold or used for advertising. You can disable this anytime or skip it completely and use Share to fynd.money or manual entry. (Store builds compiled with <code>PLAY_STORE_SAFE=true</code> omit <code>BIND_NOTIFICATION_LISTENER_SERVICE</code> entirely.)</li>
          </ul>
        </DocSection>

        <DocSection id="usage" title="4. How your information is used" kicker="Data">
          <p className="ed-prose">
            Your data is used solely to compute balances, reports, reconciliation, reminders, automations, shared split
            balances, and to send essential account emails (email verification, password resets, and deletion/step-up
            verification codes). fynd.money does not run advertising networks, sell personal data, or include third-party
            behavioral analytics SDKs.
          </p>
          <p className="ed-prose mt-3">
            Instance administrators using the <code>/admin</code> console can view operational metrics (signup counts,
            system load, error rates, storage usage, and active session counts) - they do not have console access to
            your transactions, amounts, categories, receipts, or AI chats.
          </p>
        </DocSection>

        <DocSection id="security" title="5. Security & encryption" kicker="Security">
          <ul className="ed-prose list-disc space-y-2 pl-5">
            <li>Passwords are hashed with <strong>bcrypt (cost 12)</strong>.</li>
            <li>Refresh tokens are stored as SHA-256 hashes and rotated with reuse detection per session family.</li>
            <li>Personal access tokens (MCP) are stored hashed and scoped with optional read-only/draft mode, expiry, and account allow-lists.</li>
            <li>Synced AI BYOK keys, automation secrets, and storage credentials are encrypted at rest using <strong>AES-256-GCM</strong> with a dedicated server encryption key.</li>
            <li>Mobile Local Mode stores your ledger in an encrypted <strong>SQLCipher</strong> database, with tokens and keys stored in platform Keychain / Keystore.</li>
          </ul>
        </DocSection>

        <DocSection id="sharing" title="6. Third-party services, storage & BYOK AI" kicker="Security">
          <p className="ed-prose">
            fynd.money shares data externally only when you explicitly enable or trigger an integration:
          </p>
          <ul className="ed-prose list-disc space-y-2 pl-5">
            <li><strong>BYOK AI providers:</strong> When you send a chat message, receipt image, or notification alert for drafting, that prompt/content is sent directly to the AI provider you configured (e.g., Gemini, OpenAI, Anthropic, OpenRouter, NVIDIA NIM, or a custom OpenAI-compatible URL) under that provider&rsquo;s privacy terms.</li>
            <li><strong>Optional receipt storage backends:</strong> Receipts use default server storage (local disk or Cloudflare R2) unless you explicitly opt in to connect your own <strong>Google Drive</strong> (Drive scope is requested only when you tap Connect, never during initial Google Sign-In) or <strong>Telegram</strong> bot storage.</li>
            <li><strong>Google Sign-In (optional):</strong> If you sign in with Google, we receive your verified email and profile identifier from Google OAuth.</li>
            <li><strong>Market price lookups:</strong> When you refresh investment prices, only ticker symbols are queried (no personal or holding quantity data is sent).</li>
            <li><strong>MCP clients:</strong> If you authorize an external assistant (such as Claude or Cursor) via OAuth 2.1 or a Bearer token, it accesses only the scopes and accounts granted by that token.</li>
            <li><strong>Billing &amp; subscriptions (hosted fynd.money only):</strong> When you subscribe to Cloud Mode on web, payments are processed by <strong>Razorpay</strong>; Android subscriptions are handled by <strong>Google Play Billing</strong>. fynd.money stores only your subscription status, provider reference ID, and renewal/trial dates - never your card or UPI credentials. Self-hosted instances and Mobile Local Mode collect zero billing data.</li>
          </ul>
        </DocSection>

        <DocSection id="choices" title="7. Export, retention & account deletion" kicker="Control">
          <ul className="ed-prose list-disc space-y-2 pl-5">
            <li>You can export your complete ledger data as JSON at any time from Profile / Settings, or export reports as XLSX/CSV.</li>
            <li>Automated retention sweeps prune expired OTP codes, stale sessions, old audit logs, and trash according to server configuration.</li>
            <li>You can permanently delete your hosted account and all associated records in-app or by email - see our{' '}
              <Link to="/delete-account" className="ed-link">
                Account Deletion page
              </Link>{' '}
              for full instructions.
            </li>
          </ul>
        </DocSection>

        <DocSection id="children" title="8. Children & policy updates" kicker="Control">
          <p className="ed-prose">
            fynd.money is not directed at children under 13 (or the minimum age required by applicable law in your
            country). We do not knowingly collect personal information from children. We may update this Privacy Policy
            as the app evolves; the latest revision date is shown at the top of this page.
          </p>
        </DocSection>

        <DocSection id="contact" title="9. Contact" kicker="Control">
          <p className="ed-prose">
            Questions about privacy, security, or data requests on hosted fynd.money can be sent to{' '}
            <a href="mailto:admin@fynd.money" className="ed-link">
              admin@fynd.money
            </a>
            . For self-hosted instances, contact your instance administrator.
          </p>
          <div className="mt-6 flex flex-wrap gap-3 border-t border-[hsl(var(--ed-rule))] pt-5">
            <Link
              to="/delete-account"
              className="inline-flex min-h-[42px] items-center gap-2 rounded-[8px] bg-primary-solid px-4 text-[13px] font-medium text-white transition-colors hover:bg-primary-solid/90"
            >
              <Trash2 className="h-3.5 w-3.5" aria-hidden="true" /> Delete account info
            </Link>
            <Link
              to="/terms"
              className="inline-flex min-h-[42px] items-center gap-2 rounded-[8px] border border-[hsl(var(--ed-rule-strong))] px-4 text-[13px] text-foreground transition-colors hover:border-[hsl(var(--ed-accent))]"
            >
              <FileText className="h-3.5 w-3.5" aria-hidden="true" /> Terms of service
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
