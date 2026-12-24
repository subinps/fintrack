import { Link } from 'react-router-dom';
import {
  ArrowRight,
  ArrowUpRight,
  BookOpen,
  Bot,
  Camera,
  Check,
  Code2,
  Database,
  FileSpreadsheet,
  FolderSync,
  HelpCircle,
  Landmark,
  Mail,
  PieChart,
  Scale,
  Server,
  Share2,
  ShieldCheck,
  Smartphone,
  Sparkles,
  Target,
  TrendingUp,
  Zap,
} from 'lucide-react';
import { EditorialShell } from '@/components/editorial/EditorialShell';
import { DocSection, DocShell, type DocSectionHeading } from '@/components/editorial/DocShell';
import { CodeBlock } from '@/components/editorial/CodeBlock';
import { REPO_URL } from '@/lib/page-meta';

const SECTIONS: DocSectionHeading[] = [
  { id: 'why-fynd', label: 'Why fynd.money', group: 'Overview' },
  { id: 'three-ways', label: 'Hosted, self-host & offline', group: 'Overview' },
  { id: 'double-entry', label: 'Double-entry made simple', group: 'Core ideas' },
  { id: 'ways-to-record', label: 'Ways to record entries', group: 'Easy capture' },
  { id: 'share-to', label: 'Share to fynd.money', group: 'Easy capture' },
  { id: 'ai-assistant', label: 'Built-in AI assistant', group: 'Easy capture' },
  { id: 'notifications', label: 'Notification capture', group: 'Easy capture' },
  { id: 'email-agent', label: 'Email → drafts via AI', group: 'Easy capture' },
  { id: 'what-is-mcp', label: 'What is MCP?', group: 'Connect AI' },
  { id: 'connect-claude', label: 'Connect Claude & Cursor', group: 'Connect AI' },
  { id: 'connect-chatgpt', label: 'Connect ChatGPT', group: 'Connect AI' },
  { id: 'connect-muse', label: 'Connect Muse AI', group: 'Connect AI' },
  { id: 'mcp-safety', label: 'Draft vs Direct safety', group: 'Connect AI' },
  { id: 'accounts-ledger', label: 'Accounts & transactions', group: 'Features' },
  { id: 'budgets-goals', label: 'Budgets & goals', group: 'Features' },
  { id: 'investments-loans', label: 'Investments & loans', group: 'Features' },
  { id: 'shared-splits', label: 'Shared splits & groups', group: 'Features' },
  { id: 'recurring', label: 'Recurring bills & income', group: 'Features' },
  { id: 'finscript', label: 'finScript automations', group: 'Features' },
  { id: 'imports-reconcile', label: 'Import & reconcile', group: 'Features' },
  { id: 'reports-tax', label: 'Reports, insights & tax', group: 'Features' },
  { id: 'shortcuts-ui', label: 'Shortcuts & customization', group: 'Everyday tips' },
  { id: 'mobile-extras', label: 'Mobile app extras', group: 'Everyday tips' },
  { id: 'storage-privacy', label: 'Storage, privacy & backups', group: 'Trust' },
  { id: 'self-host', label: 'Open-source & self-hosting', group: 'Trust' },
  { id: 'faq', label: 'Frequently asked questions', group: 'Help' },
];

const MCP_JSON = `{
  "mcpServers": {
    "fynd": {
      "type": "http",
      "url": "https://fynd.money/mcp",
      "headers": {
        "Authorization": "Bearer ft_pat_your_token_here"
      }
    }
  }
}`;

const CLAUDE_CODE_CMD = `claude mcp add --transport http fynd https://fynd.money/mcp \\
  --header "Authorization: Bearer ft_pat_your_token_here"`;

const FINSCRIPT_EXAMPLE = `// Auto-tag coffee entries and alert if spending exceeds ₹2,000 this month
on transaction.created
if description matches /starbucks|coffee|cafe/i
then
  add_tag "coffee"
  if spent("Food & Dining", "month") > 2000
    notify "Coffee check: Food & Dining crossed ₹2,000 this month"
  end
end`;

function Callout({
  icon: Icon,
  title,
  children,
}: {
  icon: typeof Sparkles;
  title: string;
  children: React.ReactNode;
}) {
  return (
    <div className="rounded-[12px] border border-[hsl(var(--ed-rule-strong))] bg-[hsl(var(--ed-paper-raised))] p-4">
      <div className="flex items-start gap-3">
        <span className="mt-0.5 inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-[8px] bg-[hsl(var(--ed-accent-wash))] text-[hsl(var(--ed-accent))]">
          <Icon className="h-4 w-4" aria-hidden="true" />
        </span>
        <div className="min-w-0 space-y-1">
          <p className="text-[13.5px] font-semibold text-foreground">{title}</p>
          <div className="text-[13px] leading-relaxed text-muted-foreground">{children}</div>
        </div>
      </div>
    </div>
  );
}

function StepList({ steps }: { steps: { title: string; detail: React.ReactNode }[] }) {
  return (
    <ol className="space-y-3">
      {steps.map((step, index) => (
        <li
          key={step.title}
          className="flex gap-3 rounded-[10px] border border-[hsl(var(--ed-rule))] bg-[hsl(var(--ed-paper-raised))] p-3.5"
        >
          <span className="ed-num mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-[hsl(var(--ed-accent-wash))] text-[11px] font-semibold text-[hsl(var(--ed-accent))]">
            {index + 1}
          </span>
          <div className="min-w-0">
            <p className="text-[13.5px] font-semibold text-foreground">{step.title}</p>
            <div className="mt-1 text-[13px] leading-relaxed text-muted-foreground">{step.detail}</div>
          </div>
        </li>
      ))}
    </ol>
  );
}

export function GuidePage() {
  return (
    <EditorialShell>
      <DocShell
        eyebrow="User Guide · FAQ"
        title={
          <>
            Everything about <em>fynd.money</em>
          </>
        }
        lede="Why we built a double-entry money app around effortless capture, how to connect AI assistants like Muse AI, Claude, and ChatGPT over MCP, and how every feature works — in plain English."
        meta={
          <>
            <span className="ed-chip">Plain-English guide</span>
            <span className="ed-chip">165 MCP tools</span>
            <span className="ed-chip">Web · Android · Self-hosted</span>
          </>
        }
        sections={SECTIONS}
      >
        {/* ── 1. Why fynd.money ─────────────────────────────────────────── */}
        <DocSection id="why-fynd" title="Why fynd.money exists" kicker="Overview">
          <div className="ed-prose">
            <p>
              Most people start tracking expenses with good intentions, then stop after a week because manually typing
              every coffee, UPI payment, and bill into forms gets exhausting. And even when they stick with it, typical
              expense trackers get the math wrong — counting investments, loan repayments, and transfers between your own
              accounts as &ldquo;spending.&rdquo;
            </p>
            <p>fynd.money was built around two core ideas:</p>
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <Callout icon={Zap} title="1. Make recording effortless">
              Share a payment screenshot from GPay/PhonePe/Slice, chat with AI, enable optional Android notification
              capture, import bank statements, or connect your email agent (like Muse AI) over MCP to draft entries for
              you. You approve drafts in one tap instead of typing from scratch.
            </Callout>
            <Callout icon={Scale} title="2. Pure double-entry accuracy">
              Every transaction always has two balanced sides. Moving ₹10,000 into a mutual fund or paying off a credit
              card changes where your money lives — it does not falsely inflate your monthly expenses.
            </Callout>
          </div>
        </DocSection>

        {/* ── 2. Three ways to run ──────────────────────────────────────── */}
        <DocSection id="three-ways" title="Three ways to use fynd.money" kicker="Overview">
          <div className="grid gap-3 md:grid-cols-3">
            {[
              {
                icon: Sparkles,
                name: 'Hosted web & mobile',
                body: 'Create a free account at fynd.money and use the web app, PWA (great on iOS), and Android app right away.',
              },
              {
                icon: Server,
                name: 'Self-host your own',
                body: 'Source-available on GitHub. Run one Docker container or Node + PostgreSQL on your own server and point the mobile app to your URL.',
              },
              {
                icon: Smartphone,
                name: 'Local-only on mobile',
                body: 'Pick Local Mode on Android when launching the app. Your ledger stays inside an encrypted SQLite (SQLCipher) database on your phone — zero server needed.',
              },
            ].map((item) => (
              <div
                key={item.name}
                className="rounded-[12px] border border-[hsl(var(--ed-rule))] bg-[hsl(var(--ed-paper-raised))] p-4"
              >
                <item.icon className="h-4 w-4 text-[hsl(var(--ed-accent))]" aria-hidden="true" />
                <h3 className="mt-2.5 text-[14px] font-semibold text-foreground">{item.name}</h3>
                <p className="mt-1 text-[13px] leading-relaxed text-muted-foreground">{item.body}</p>
              </div>
            ))}
          </div>
        </DocSection>

        {/* ── 3. Double-entry made simple ───────────────────────────────── */}
        <DocSection id="double-entry" title="Double-entry accounting, in plain English" kicker="Core ideas">
          <div className="ed-prose">
            <p>
              In regular expense tracker apps, there is only one number: &ldquo;I spent ₹5,000.&rdquo; That breaks down
              the moment you invest in stocks, transfer money between banks, repay a loan, or split dinner with friends.
              Suddenly your reports claim you spent your SIP money and your credit card payment twice.
            </p>
            <p>
              In <strong>fynd.money</strong>, every transaction records <strong>where money came from</strong> and{' '}
              <strong>where money went</strong> — and both sides must always match. You don&rsquo;t need accounting
              training: Quick Entry handles both sides for you automatically.
            </p>
          </div>

          <div className="overflow-x-auto rounded-[12px] border border-[hsl(var(--ed-rule))]">
            <table className="w-full text-left text-[13px]">
              <thead className="border-b border-[hsl(var(--ed-rule))] bg-[hsl(var(--ed-paper-raised))]">
                <tr>
                  <th className="px-4 py-2.5 font-semibold text-foreground">Real-life action</th>
                  <th className="px-4 py-2.5 font-semibold text-muted-foreground">Typical tracker</th>
                  <th className="px-4 py-2.5 font-semibold text-[hsl(var(--ed-accent))]">fynd.money (double-entry)</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[hsl(var(--ed-rule))]">
                {[
                  [
                    'Buy ₹10,000 mutual fund',
                    'Often logged as an expense (makes spending look huge)',
                    'Bank −₹10,000 → Mutual Fund +₹10,000. Net worth unchanged; real expense = ₹0.',
                  ],
                  [
                    'Pay ₹5,000 credit card bill',
                    'Counted as spending a second time after the purchases',
                    'Bank −₹5,000 → Credit Card Liability +₹5,000. Clears debt with zero double-counting.',
                  ],
                  [
                    'Dinner ₹1,200 (friend owes ₹600)',
                    'Shows ₹1,200 food spend until you manually adjust',
                    'Card −₹1,200 → Food ₹600 + Receivable (Friend) ₹600. True spending is ₹600.',
                  ],
                  [
                    'Move cash to savings wallet',
                    'Shows as both an expense and income',
                    'Wallet −₹2,000 → Savings +₹2,000. Clean transfer, zero distortion.',
                  ],
                  [
                    'Receive ₹50,000 salary',
                    'Adds +₹50,000 with no source history',
                    'Salary Income → Bank +₹50,000. Balances, reports, and tax stay aligned.',
                  ],
                ].map(([action, other, fynd]) => (
                  <tr key={action}>
                    <td className="px-4 py-3 font-medium text-foreground">{action}</td>
                    <td className="px-4 py-3 text-muted-foreground">{other}</td>
                    <td className="px-4 py-3 text-foreground">{fynd}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <Callout icon={Check} title="No rounding drift, ever">
            Every amount is stored internally as exact integer paise (no floating-point decimals) and enforced by the
            database so balances can never quietly drift apart.
          </Callout>
        </DocSection>

        {/* ── 4. Ways to record ─────────────────────────────────────────── */}
        <DocSection id="ways-to-record" title="Every way to record a transaction" kicker="Easy capture">
          <p className="ed-prose">
            Pick whichever method takes the least effort in that moment. Every channel flows into the same double-entry
            ledger — and AI/automated channels create <strong>drafts</strong> you can review before posting.
          </p>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {[
              { icon: Zap, title: 'Quick entry', body: 'Pick amount, Money leaves, and Money lands in — works for expenses, income, transfers, investments, and loans.' },
              { icon: Share2, title: 'Share to fynd.money', body: 'Share any UPI screenshot or payment text from another app straight to fynd.money.' },
              { icon: Camera, title: 'Receipt & AI chat', body: 'Type “paid ₹240 for coffee” or upload a photo; AI reads details and drafts or logs it.' },
              { icon: Smartphone, title: 'Notification capture', body: 'Optional Android listener filters bank/UPI alerts, drops OTPs/promos, and drafts real payments.' },
              { icon: Mail, title: 'Email via AI agents', body: 'Connect your email + fynd.money MCP to Muse AI or another agent to scan bank alerts and draft entries.' },
              { icon: FileSpreadsheet, title: 'Statement import', body: 'Upload CSV, XLSX, or OFX statements with duplicate detection and smart category rules.' },
            ].map((item) => (
              <div
                key={item.title}
                className="rounded-[12px] border border-[hsl(var(--ed-rule))] bg-[hsl(var(--ed-paper-raised))] p-4"
              >
                <item.icon className="h-4 w-4 text-[hsl(var(--ed-accent))]" aria-hidden="true" />
                <h3 className="mt-2 text-[13.5px] font-semibold text-foreground">{item.title}</h3>
                <p className="mt-1 text-[12.5px] leading-relaxed text-muted-foreground">{item.body}</p>
              </div>
            ))}
          </div>
        </DocSection>

        {/* ── 5. Share to fynd.money ────────────────────────────────────── */}
        <DocSection id="share-to" title="Share to fynd.money (Android)" kicker="Easy capture">
          <div className="ed-prose">
            <p>
              Right after paying in GPay, PhonePe, Paytm, Slice, or your bank app, tap Android&rsquo;s{' '}
              <strong>Share</strong> button and choose <strong>fynd.money</strong>.
            </p>
          </div>
          <StepList
            steps={[
              {
                title: 'Share a screenshot or payment message',
                detail: 'A sleek pop-up sheet appears directly over the payment app — no need to switch apps or wait.',
              },
              {
                title: 'Add optional context',
                detail: 'Add a short note like “Team lunch — split with Rahul” or “Paid from HDFC Savings” so AI picks the exact category and account.',
              },
              {
                title: 'Background auto-drafting',
                detail: 'Tap Send & Draft. fynd.money AI extracts the amount, merchant, account, date, and category in the background and sends a notification once drafted.',
              },
              {
                title: 'Review in Share History & Drafts',
                detail: 'Every shared item appears in Share History linked straight to its AI chat thread and resulting draft or posted transaction. Approve with one tap or retry if needed.',
              },
            ]}
          />
        </DocSection>

        {/* ── 6. Built-in AI assistant ──────────────────────────────────── */}
        <DocSection id="ai-assistant" title="Built-in AI assistant (Bring Your Own Key)" kicker="Easy capture">
          <div className="ed-prose">
            <p>
              fynd.money lets you plug in your own AI key so your usage stays private and directly billed to your chosen
              provider (including free tiers). Supported providers:
            </p>
            <ul className="list-disc space-y-1 pl-5">
              <li><strong>Google Gemini (Recommended)</strong> — fast receipt scanning &amp; tool calling via Google AI Studio (<code>gemini-3.8-flash</code> / <code>gemini-3.5-flash-lite</code>)</li>
              <li><strong>OpenRouter</strong> — one key for free &amp; paid chat + receipt-reading models (defaults to <code>openrouter/free</code>)</li>
              <li><strong>NVIDIA NIM</strong> — hosted Nemotron, Qwen &amp; Gemma models</li>
              <li><strong>OpenAI</strong> &amp; <strong>Anthropic Claude</strong></li>
              <li><strong>Multiple custom OpenAI-compatible providers</strong> — name each one (Groq, DeepSeek, Together, Ollama, etc.)</li>
            </ul>
            <p>
              Keys are encrypted with <strong>AES-256-GCM</strong> and synced across your web and mobile apps so you only
              set them up once. Inside chat, you can switch between <strong>Draft</strong> mode (safe review before
              posting) and <strong>Direct</strong> mode, save <strong>memories</strong> (like &ldquo;Default paying
              account: Slice CC&rdquo;), attach receipt images, and revisit full chat history anytime.
            </p>
          </div>
          <Callout icon={Sparkles} title="How to get a free OpenRouter API key (recommended — takes 1 minute)">
            <StepList
              steps={[
                {
                  title: 'Create a free OpenRouter account',
                  detail: (
                    <>
                      Go to{' '}
                      <a href="https://openrouter.ai" target="_blank" rel="noreferrer" className="underline underline-offset-4">
                        openrouter.ai
                      </a>{' '}
                      and click <strong>Sign in</strong> (Google, GitHub, or email works — no credit card required for free models).
                    </>
                  ),
                },
                {
                  title: 'Open API Keys & create a new key',
                  detail: (
                    <>
                      Open{' '}
                      <a href="https://openrouter.ai/keys" target="_blank" rel="noreferrer" className="underline underline-offset-4">
                        openrouter.ai/keys
                      </a>{' '}
                      and click <strong>Create Key</strong>. Name it <code>fynd.money</code>. Optional: set a credit limit or leave it at{' '}
                      <strong>$0</strong> if you only want to use free models.
                    </>
                  ),
                },
                {
                  title: 'Copy your sk-or-v1-… key immediately',
                  detail: 'OpenRouter only shows the full secret once. Copy it straight to your clipboard.',
                },
                {
                  title: 'Paste it into fynd.money',
                  detail: (
                    <>
                      Open <strong>Settings → AI Assistant</strong> (web) or <strong>Hub → AI Provider &amp; Models</strong> (mobile),
                      pick <strong>OpenRouter</strong>, paste the key, and tap <strong>Save</strong>. Keep{' '}
                      <code>openrouter/free</code> selected — it automatically picks a working free model for both chat and receipt
                      screenshots (no Base URL needed).
                    </>
                  ),
                },
                {
                  title: 'Optional: browse live models or tighten privacy',
                  detail: (
                    <>
                      Tap <strong>Fetch models</strong> to switch to any model on OpenRouter (for example{' '}
                      <code>openai/gpt-4.1-mini</code> or <code>anthropic/claude-sonnet-4</code> for paid accuracy). You can also
                      configure data-retention preferences in{' '}
                      <a href="https://openrouter.ai/settings/privacy" target="_blank" rel="noreferrer" className="underline underline-offset-4">
                        OpenRouter Privacy Settings
                      </a>
                      .
                    </>
                  ),
                },
              ]}
            />
          </Callout>
        </DocSection>

        {/* ── 7. Notification capture ───────────────────────────────────── */}
        <DocSection id="notifications" title="Android notification capture" kicker="Easy capture">
          <div className="ed-prose">
            <p>
              Available on direct/self-built Android builds (stripped automatically from Google Play Store builds for
              policy compliance). When you turn it on and pick which bank/UPI apps to watch:
            </p>
            <ul className="list-disc space-y-1.5 pl-5">
              <li><strong>Safety-first filtering:</strong> Messages containing sensitive keywords like <strong>OTP</strong> or your custom ignore list are dropped immediately and never logged.</li>
              <li><strong>Keyword matching:</strong> Only notifications matching your chosen keywords enter the Queue.</li>
              <li><strong>Noise blocking:</strong> Promotional offers, balance checks, bill-due reminders, and AutoPay pause notices are skipped automatically.</li>
              <li><strong>Draft-first accounts &amp; entries:</strong> Matched payments are sent to your configured AI key, drafted with details, and if a new category/account is suggested it stays a proposal until you approve the entry.</li>
            </ul>
          </div>
        </DocSection>

        {/* ── 8. Email -> drafts via AI ─────────────────────────────────── */}
        <DocSection id="email-agent" title="Turn transaction emails into drafts via AI agents" kicker="Easy capture">
          <div className="ed-prose">
            <p>
              If you already use an AI agent with access to your email inbox (for example, any MCP-compatible assistant
              with Gmail/Outlook access), you can combine it with <strong>fynd.money MCP</strong> so you never miss a
              card swipe, UPI debit, or refund email.
            </p>
          </div>
          <StepList
            steps={[
              {
                title: 'Connect your email to your AI agent',
                detail: 'Give your preferred AI agent read access to your bank, card, and UPI alert emails (Gmail, Outlook, etc.).',
              },
              {
                title: 'Connect fynd.money MCP in Drafts mode',
                detail: 'Use a Draft-only key or OAuth connection so the agent can read your accounts and create draft entries — never silently altering posted balances.',
              },
              {
                title: 'Ask it to scan recent transaction emails',
                detail: (
                  <>
                    Try: <em>&ldquo;Check my bank and UPI transaction emails from today, skip OTPs and marketing, check for duplicates in fynd.money, and draft every new payment or refund.&rdquo;</em>
                  </>
                ),
              },
              {
                title: 'Approve drafts in one tap',
                detail: 'Open Transactions → Drafts in fynd.money on web or mobile, verify or edit any detail, and approve them into your ledger.',
              },
            ]}
          />
        </DocSection>

        {/* ── 9. What is MCP ────────────────────────────────────────────── */}
        <DocSection id="what-is-mcp" title="What is MCP?" kicker="Connect AI">
          <div className="ed-prose">
            <p>
              <strong>MCP (Model Context Protocol)</strong> is an open standard that lets AI apps (like Muse AI, Claude,
              ChatGPT, and Cursor) connect securely to your tools and data.
            </p>
            <p>
              Instead of copying CSVs or pasting bank statements into chat, connecting fynd.money over MCP gives your AI
              assistant <strong>165 structured tools</strong> (<strong>77 read</strong> and <strong>88 write</strong>)
              covering accounts, categories, transactions, receipts, budgets, goals, investments, loans, shared splits,
              recurring bills, finScript, reconciliation, reports, and tax.
            </p>
          </div>
          <Callout icon={ShieldCheck} title="Where to find your MCP URL & keys">
            Sign in to the web app (or mobile app) and open <strong>Connect AI</strong>. Your MCP endpoint is{' '}
            <code>https://fynd.money/mcp</code> (or <code>https://your-domain.com/mcp</code> if you self-host).
          </Callout>
          <Callout icon={Zap} title="Tool mode vs. Feature packs (how they work together)">
            <p>
              When creating an MCP key, <strong>Tool mode</strong> and <strong>Limit to feature packs</strong> are two
              independent controls:
            </p>
            <div className="mt-2.5 overflow-x-auto rounded-[8px] border border-[hsl(var(--ed-rule))]">
              <table className="w-full min-w-[440px] border-collapse text-left text-[12.5px]">
                <thead className="bg-[hsl(var(--ed-paper-sunk))] text-foreground">
                  <tr>
                    <th className="px-3 py-2 font-semibold">Setting</th>
                    <th className="px-3 py-2 font-semibold">Controls</th>
                    <th className="px-3 py-2 font-semibold">Options</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[hsl(var(--ed-rule))]">
                  <tr>
                    <td className="px-3 py-2 font-medium text-foreground">Tool mode</td>
                    <td className="px-3 py-2"><strong>How</strong> tools are loaded</td>
                    <td className="px-3 py-2">
                      <strong>Compact (recommended):</strong> loads 16 core tools + <code>find_tools</code> +{' '}
                      <code>call_tool</code> upfront (~2.9K tokens — saves ~90%).<br />
                      <strong>Full:</strong> loads every allowed tool directly upfront (~23.6K tokens for all 165 tools).
                    </td>
                  </tr>
                  <tr>
                    <td className="px-3 py-2 font-medium text-foreground">Limit to feature packs</td>
                    <td className="px-3 py-2"><strong>Which</strong> features the key may access</td>
                    <td className="px-3 py-2">
                      <strong>Leave empty</strong> to allow all 14 packs.<br />
                      <strong>Select specific packs</strong> (e.g. only <code>Core</code> + <code>Ledger extras</code>)
                      to block everything else — even via <code>find_tools</code> or <code>call_tool</code>.
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>
            <p className="mt-2.5">
              <strong>Example:</strong> Choosing <strong>Compact</strong> + <strong>Core</strong> &amp;{' '}
              <strong>Ledger extras</strong> loads only the 16 Core tools + <code>find_tools</code> +{' '}
              <code>call_tool</code> upfront, and lets the AI discover/call <em>only</em> Core and Ledger extras tools
              (Budgets, Goals, Shared splits, Tax, etc. are blocked).
            </p>
            <p className="mt-1.5">
              You can also override per connection using query parameters like{' '}
              <code>/mcp?mode=compact&amp;packs=core,budgets</code> or <code>/mcp?mode=full</code> — query{' '}
              <code>packs</code> can only narrow what the token allows, never widen it.
            </p>
          </Callout>
        </DocSection>

        {/* ── 10. Connect Claude & Cursor ───────────────────────────────── */}
        <DocSection id="connect-claude" title="How to connect Claude Desktop, Claude Code & Cursor" kicker="Connect AI">
          <StepList
            steps={[
              {
                title: 'Generate a key in fynd.money',
                detail: 'Go to Connect AI → New token. Pick Read only or Read + write, keep “Writes land as” on Drafts, optionally restrict to specific accounts, and copy the secret.',
              },
              {
                title: 'Paste the JSON config',
                detail: 'Add this snippet into your Claude Desktop or Cursor MCP configuration file (or use the one-click copy snippet shown when your key is created).',
              },
              {
                title: 'Ask in plain English',
                detail: 'Try “What did I spend on food this month?”, “What is my net worth?”, or “Draft ₹450 for petrol paid from Slice CC yesterday.”',
              },
            ]}
          />
          <CodeBlock label="Claude Desktop / Cursor MCP JSON" code={MCP_JSON} />
          <CodeBlock label="Claude Code CLI" code={CLAUDE_CODE_CMD} />
        </DocSection>

        {/* ── 11. Connect ChatGPT ───────────────────────────────────────── */}
        <DocSection id="connect-chatgpt" title="How to connect ChatGPT" kicker="Connect AI">
          <div className="ed-prose">
            <p>
              ChatGPT connectors use <strong>OAuth 2.1</strong> rather than a pasted API key. You must use a public HTTPS
              URL (<code>https://fynd.money/mcp</code> or your self-hosted HTTPS domain).
            </p>
          </div>
          <StepList
            steps={[
              {
                title: 'Open ChatGPT Connectors',
                detail: 'In ChatGPT, go to Settings → Apps & Connectors (Developer Mode) → Create connector.',
              },
              {
                title: 'Enter your fynd.money MCP endpoint',
                detail: 'Paste https://fynd.money/mcp (or your self-hosted /mcp URL) and select OAuth.',
              },
              {
                title: 'Sign in & authorize',
                detail: 'Log in with your fynd.money password or Google account and approve access. If automatic registration fails behind a reverse proxy, click “Generate ChatGPT OAuth Client” inside Connect AI and paste the Client ID, Client Secret, Auth URL, and Token URL into Advanced OAuth settings.',
              },
            ]}
          />
        </DocSection>

        {/* ── 12. Connect Muse AI ───────────────────────────────────────── */}
        <DocSection id="connect-muse" title="How to connect Muse AI via MCP" kicker="Connect AI">
          <div className="ed-prose">
            <p>
              You connect <strong>Muse AI</strong> to fynd.money just like Claude or Cursor — no complicated setup.
              Create an MCP key in fynd.money, send the JSON config straight to Muse AI, and ask it to add fynd.money as
              a connector.
            </p>
            <p>
              Because Muse AI is a live agent running <strong>24×7</strong>, once connected you can go beyond one-off
              questions — for example, you can additionally ask it to watch your transaction emails and automatically
              draft or record expenses in your tracker while you go about your day.
            </p>
          </div>
          <StepList
            steps={[
              {
                title: 'Create a key in Connect AI',
                detail: 'Open Connect AI → New token in fynd.money. Choose Read + write, keep “Writes land as” on Drafts (recommended), optionally limit to specific accounts, and copy the generated JSON config.',
              },
              {
                title: 'Send the JSON config to Muse AI',
                detail: (
                  <>
                    Paste the JSON config right into chat with Muse AI and say:{' '}
                    <em>&ldquo;Please add fynd.money as an MCP connector using this config.&rdquo;</em>
                  </>
                ),
              },
              {
                title: 'Start using it anytime',
                detail: (
                  <>
                    Ask questions (<em>&ldquo;What is my net worth?&rdquo;</em>, <em>&ldquo;How much did I spend on food this week?&rdquo;</em>), log entries (<em>&ldquo;Draft ₹240 coffee from Slice CC&rdquo;</em>), or — if your email is also connected — ask Muse AI to check incoming transaction emails and draft them in fynd.money.
                  </>
                ),
              },
            ]}
          />
          <CodeBlock label="JSON config to send to Muse AI" code={MCP_JSON} />
          <Callout icon={Bot} title="Keep it safe with Draft mode">
            Leave your key in <strong>Drafts</strong> mode so automated or 24×7 agent entries wait cleanly inside{' '}
            <strong>Transactions → Drafts</strong> for your quick review. You can edit permissions or revoke the key
            anytime in <strong>Connect AI</strong>.
          </Callout>
        </DocSection>

        {/* ── 13. Draft vs Direct safety ────────────────────────────────── */}
        <DocSection id="mcp-safety" title="MCP permissions: Draft vs Direct mode" kicker="Connect AI">
          <div className="grid gap-3 sm:grid-cols-2">
            <Callout icon={ShieldCheck} title="Draft mode (default & recommended)">
              Write tools create <strong>DRAFT</strong> entries waiting for your approval in fynd.money. Destructive or
              direct-post tools (like <code>delete_transaction</code>, <code>approve_draft</code>, or{' '}
              <code>commit_statement_import</code>) are intentionally blocked on Draft keys so an AI mistake cannot
              overwrite your posted history.
            </Callout>
            <Callout icon={Zap} title="Direct mode (power users)">
              Writes post straight to your ledger immediately. Still protected by account allow-lists, expiry dates,
              large-amount confirmation (₹10 lakh+), overdraft warnings, and full audit logging in{' '}
              <strong>Connect AI → Activity</strong>.
            </Callout>
          </div>
          <p className="ed-prose">
            Every key can be limited to specific accounts (so an agent only sees your checking account, not investments)
            and revoked instantly.
          </p>
        </DocSection>

        {/* ── 14. Accounts & transactions ───────────────────────────────── */}
        <DocSection id="accounts-ledger" title="Accounts, categories & transactions" kicker="Features">
          <div className="ed-prose">
            <ul className="list-disc space-y-1.5 pl-5">
              <li><strong>Five clear account groups:</strong> Assets (banks, cash, wallets, investments, receivables), Liabilities (credit cards, loans), Income, Expenses, and Equity (opening balances).</li>
              <li><strong>Quick Entry &amp; Multi-split:</strong> Record simple 2-account movements (not just expenses — investments, loan repayments, and transfers too) or multi-line balanced splits. Includes quick-amount chips (₹100 / ₹500 / ₹1,000 / ₹5,000), a one-tap account swap button, remembered recent accounts, inline <em>+ New account</em> creation, natural-language dates (<em>today</em>, <em>yesterday</em>, <em>friday</em>, <em>last friday</em>, <em>15 nov</em>, <em>15/11</em>), <strong>Save &amp; add another</strong>, and <strong>Duplicate</strong>.</li>
              <li><strong>Mistake-proof guardrails:</strong> Built-in confirmation prompt on large amounts (₹10,00,000+) and overdraft warnings when an entry would push an account below zero.</li>
              <li><strong>Change history &amp; source badges:</strong> Click <strong>History</strong> on any transaction (web or mobile) to see who changed what and when. Badges show whether an entry came from Manual, AI, MCP, Import, Share, or Recurring.</li>
              <li><strong>Tags, search, receipts &amp; bulk actions:</strong> Filter by date, account, source, or tag, attach/preview/link unlinked receipts anytime, and edit/delete in bulk.</li>
              <li><strong>Trash &amp; restore:</strong> Deleted entries stay safely in Trash until you restore or permanently clear them.</li>
            </ul>
          </div>
        </DocSection>

        {/* ── 15. Budgets & goals ───────────────────────────────────────── */}
        <DocSection id="budgets-goals" title="Budgets & savings goals (setup & daily use)" kicker="Features">
          <div className="grid gap-3 sm:grid-cols-2">
            <Callout icon={PieChart} title="Dynamic budgets">
              Track either individual <strong>accounts</strong> or entire <strong>categories</strong>. When you track a
              category, any new expense account added under it automatically rolls into that budget — no manual editing.
            </Callout>
            <Callout icon={Target} title="Linked savings goals">
              Link every goal directly to a real savings account so progress reflects real money you actually hold —
              never a fake number disconnected from your bank balance.
            </Callout>
          </div>
          <div className="ed-prose">
            <p><strong>How to set up Budgets:</strong></p>
          </div>
          <StepList
            steps={[
              {
                title: 'Open Budgets and pick or create a plan',
                detail: 'Start from scratch or use a built-in template. Choose your cycle (monthly or weekly) and whether unspent amounts roll over to the next period.',
              },
              {
                title: 'Add budget lines (Category or Account)',
                detail: 'Pick an entire Category (e.g., Food & Dining — automatically tracks Swiggy, Groceries, Cafes, and any future account added under it) or pick a specific Account.',
              },
              {
                title: 'Set your limit & watch your pace',
                detail: 'fynd.money calculates spent vs limit, today’s pace marker (are you spending faster than the month is passing?), safe-to-spend balance, and threshold alerts before you overspend.',
              },
            ]}
          />
          <div className="ed-prose mt-2">
            <p><strong>How to set up &amp; use Savings Goals:</strong></p>
          </div>
          <StepList
            steps={[
              {
                title: 'Create a goal & pick its target',
                detail: 'Open Goals → New goal. Enter a name (e.g., Emergency Fund, Japan Trip, New Laptop), your target amount, and an optional target date.',
              },
              {
                title: 'Link a real savings account (optional)',
                detail: 'Attach the goal to the bank/liquid/investment account holding that money so your goal progress stays synced with reality.',
              },
              {
                title: 'Contribute manually or on a schedule',
                detail: 'Record transfers from your main checking account into your goal’s linked account (or set up a recurring rule). fynd.money shows your progress percentage, monthly amount needed, and projected finish date.',
              },
            ]}
          />
        </DocSection>

        {/* ── 16. Investments & loans ───────────────────────────────────── */}
        <DocSection id="investments-loans" title="Investments, debts & loans (setup & daily use)" kicker="Features">
          <div className="ed-prose">
            <p>
              Because fynd.money is double-entry, buying investments or paying off debt never distorts your monthly
              expenses.
            </p>
            <p><strong>How to set up Investments:</strong></p>
          </div>
          <StepList
            steps={[
              {
                title: 'Add an investment account',
                detail: 'Open Investments → Add investment. Pick the type (mutual fund, stock, ETF, gold, bond, crypto), enter its ticker symbol (for live quotes), and optionally set your opening holdings.',
              },
              {
                title: 'Enter Amount + Quantity (purchase price is auto-computed)',
                detail: 'Always enter the total amount invested and the number of units bought. fynd.money calculates the exact purchase price automatically (amount ÷ quantity) — and each time you buy more, it updates your weighted average buy price.',
              },
              {
                title: 'Buy, sell & refresh prices',
                detail: 'Record buys as transfers from your bank account to the investment account (and sales back to bank). Tap Refresh prices to see live market value, allocation mix, and true unrealised/realised gains.',
              },
            ]}
          />
          <div className="ed-prose mt-2">
            <p><strong>How to set up Debts, Credit Cards &amp; Loans:</strong></p>
            <ul className="list-disc space-y-1.5 pl-5">
              <li><strong>Add a liability or receivable:</strong> Open Debts &amp; Loans → Add. Clearly separate the <em>Original loan amount</em> from the <em>Current amount still owed</em> (leave blank if the full amount is still owed).</li>
              <li><strong>Credit cards:</strong> Record purchases from your card liability account to your expense category. When you pay the monthly bill, record a transfer from Bank → Credit Card — zero double-counting.</li>
              <li><strong>Amortisation &amp; payoff scenarios:</strong> Add interest rate and tenure to inspect your repayment schedule and test how extra payments cut interest and finish sooner.</li>
              <li><strong>Safe deletion:</strong> An investment account with linked buy/sell entries cannot be silently deleted — handle or reassign those linked entries first so historical balances stay accurate.</li>
            </ul>
          </div>
        </DocSection>

        {/* ── 17. Shared splits ─────────────────────────────────────────── */}
        <DocSection id="shared-splits" title="Shared bills, trips & groups (setup & daily use)" kicker="Features">
          <div className="ed-prose">
            <p>
              Split rent, trips, groceries, or dinners with friends and family without messing up your personal budgets.
              (Note: inviting registered people requires Server Mode.)
            </p>
          </div>
          <StepList
            steps={[
              {
                title: 'Create a group & choose posting mode',
                detail: 'Open Shared → New group (e.g., “Goa Trip” or “Flatmates”). Pick Approve-first (members confirm & pick their own expense category before posting) or Auto mode, and optionally turn on Simplify debts (cross-net).',
              },
              {
                title: 'Add members',
                detail: 'Invite friends by their fynd.money account, or add offline/unregistered friends directly in standard groups to track IOUs.',
              },
              {
                title: 'Set your default account (“My default account”)',
                detail: 'Inside group settings, choose which bank/card account you usually pay from so settling and booking stays fast.',
              },
              {
                title: 'Add shared expenses & receipts',
                detail: 'Enter total amount, who paid, attach the bill photo, and choose Equal or Custom shares. Your personal spending reflects only your share — the rest sits cleanly as receivable/payable.',
              },
              {
                title: 'Add to my books & settle up',
                detail: 'When another member adds an expense, tap “Add to my books” to choose which personal category it belongs in (explicit-category control). At trip end, use Simplify debts to turn chains (A owes B, B owes C) into the fewest direct payments, then tap Settle up.',
              },
            ]}
          />
        </DocSection>

        {/* ── 18. Recurring bills ───────────────────────────────────────── */}
        <DocSection id="recurring" title="Recurring bills & scheduled income (setup & use)" kicker="Features">
          <div className="ed-prose">
            <p>
              Automate rent, EMIs, SIPs, salary, and subscriptions so you don&rsquo;t have to re-enter them every month:
            </p>
          </div>
          <StepList
            steps={[
              {
                title: 'Create a rule (or promote an existing transaction)',
                detail: 'Open Recurring → New rule, or open any past transaction in Transactions and tap Make recurring to copy its accounts and amount automatically.',
              },
              {
                title: 'Choose schedule & due behavior',
                detail: 'Pick Weekly, Every 2 weeks, Monthly, Quarterly, or Yearly, and choose “Ask me first” (creates a draft/confirmation) or “Post automatically.”',
              },
              {
                title: 'Manage day-to-day effortlessly',
                detail: 'Pause or resume anytime, Skip next (skips one occurrence only), Run now (posts early), edit a single occurrence, retry failed runs, inspect full run history, and check the 30-day cash forecast & auto-detected suggestions.',
              },
            ]}
          />
        </DocSection>

        {/* ── 19. finScript ─────────────────────────────────────────────── */}
        <DocSection id="finscript" title="finScript automations" kicker="Features">
          <div className="ed-prose">
            <p>
              <strong>finScript</strong> is fynd.money&rsquo;s built-in, safe scripting language for automating your
              finances. It runs inside a strict sandbox with a wall-clock timeout and full dry-run testing, so a script
              can never break your ledger.
            </p>
            <p><strong>Where you can use finScript:</strong></p>
            <ul className="list-disc space-y-1.5 pl-5">
              <li><strong>On new transactions:</strong> Auto-tag merchants, categorize tricky descriptions, or send smart reminders when spending crosses a limit.</li>
              <li><strong>On a schedule:</strong> Run daily, weekly, or monthly checks (e.g., low bank balance alerts or monthly savings nudges).</li>
              <li><strong>From webhooks:</strong> Trigger rules from external services like Shortcuts, Tasker, or IFTTT.</li>
              <li><strong>Manual dry-runs:</strong> Test any rule safely against your real data before enabling it.</li>
            </ul>
          </div>
          <CodeBlock label="Example finScript rule" code={FINSCRIPT_EXAMPLE} />
          <p className="ed-prose">
            Explore the full syntax and live interactive sandbox in the{' '}
            <Link to="/finscript" className="ed-link">
              finScript manual <ArrowRight className="inline h-3.5 w-3.5" aria-hidden="true" />
            </Link>
            .
          </p>
        </DocSection>

        {/* ── 20. Import & reconcile ────────────────────────────────────── */}
        <DocSection id="imports-reconcile" title="Statement import & reconciliation (step by step)" kicker="Features">
          <StepList
            steps={[
              {
                title: 'Upload your bank statement (CSV, XLSX, or OFX)',
                detail: 'Open Reconcile / Import statement and drop in your downloaded bank export. fynd.money auto-detects date, description, and debit/credit columns.',
              },
              {
                title: 'Preview, auto-categorise & skip duplicates',
                detail: 'Review detected rows before saving. Duplicates are flagged automatically, and you can create reusable rules (Contains, Equals, or Pattern/regex) so merchants like Swiggy or Salary map to the right account automatically next time.',
              },
              {
                title: 'Reconcile against closing balance',
                detail: 'Enter your bank statement closing balance and check off matching lines. If a small fee or missed entry creates a difference, post a single adjustment entry — and undo it cleanly anytime.',
              },
            ]}
          />
        </DocSection>

        {/* ── 21. Reports, insights & tax ───────────────────────────────── */}
        <DocSection id="reports-tax" title="Reports, insights & tax helper" kicker="Features">
          <div className="ed-prose">
            <ul className="list-disc space-y-1.5 pl-5">
              <li><strong>Insights:</strong> Monthly recap of money in, money out, net savings, savings rate, top spending categories, and unusual charges.</li>
              <li><strong>Financial reports:</strong> Pick any date range preset (or custom range) to view <strong>Profit &amp; Loss</strong>, <strong>Balance Sheet</strong>, <strong>Cash Flow</strong>, and <strong>Trial Balance</strong>. Export cleanly to CSV, XLSX, or PDF in one click.</li>
              <li><strong>India-focused tax helper:</strong> Automatically detects the Indian financial year, compares old vs new tax regimes, tracks deductions (e.g., 80C/80D), and computes <strong>FIFO lot-wise capital gains</strong> (STCG &amp; LTCG) from investment sales whenever unit counts are recorded.</li>
            </ul>
          </div>
        </DocSection>

        {/* ── 22. Shortcuts & customization ─────────────────────────────── */}
        <DocSection id="shortcuts-ui" title="Keyboard shortcuts, privacy mode & customization" kicker="Everyday tips">
          <p className="ed-prose">
            Small details that make daily use noticeably faster on desktop and mobile web:
          </p>
          <div className="overflow-x-auto rounded-[12px] border border-[hsl(var(--ed-rule))]">
            <table className="w-full text-left text-[13px]">
              <thead className="border-b border-[hsl(var(--ed-rule))] bg-[hsl(var(--ed-paper-raised))]">
                <tr>
                  <th className="px-4 py-2.5 font-semibold text-foreground">Shortcut</th>
                  <th className="px-4 py-2.5 font-semibold text-foreground">What it does</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[hsl(var(--ed-rule))]">
                {[
                  ['Ctrl / ⌘ + K', 'Open Command Palette to jump anywhere or toggle actions'],
                  ['Ctrl / ⌘ + /', 'Open full keyboard shortcut cheat sheet'],
                  ['?', 'Open quick help for the page you are currently viewing'],
                  ['N or C', 'Open New transaction dialog from anywhere'],
                  ['/', 'Focus search'],
                  ['Ctrl / ⌘ + Enter', 'Save transaction (and start another when adding)'],
                  ['Shift + ← / →', 'Switch between Quick Entry and Multi-split inside the entry dialog'],
                  ['G then letter', 'Fast jump: O Overview, T Transactions, B Budgets, L Goals, I Investments, A Bank & Cash, V Insights, K Reconcile, C Recurring, M Automations, H Categories, X Trash, D Debts, S Shared, R Reports, Y Tax, W Connect AI, P Settings'],
                ].map(([keys, desc]) => (
                  <tr key={keys}>
                    <td className="whitespace-nowrap px-4 py-2.5 font-mono text-[12px] font-medium text-foreground">{keys}</td>
                    <td className="px-4 py-2.5 text-muted-foreground">{desc}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="ed-prose">
            <ul className="list-disc space-y-1.5 pl-5">
              <li><strong>Privacy mode:</strong> Toggle the eye icon in the header or Settings to blur every rupee figure on screen (hover to peek) — ideal in public or while screen-sharing.</li>
              <li><strong>Customize your workspace:</strong> Hide sidebar modules you don&rsquo;t use, rearrange Overview cards, toggle the floating AI button, and pick Light/Dark/System themes, palettes (Void, Graphite, Navy, Violet), custom accent colors, text size, compact density, and reduced motion.</li>
              <li><strong>Account security controls:</strong> View and revoke active signed-in devices, set your account timezone (keeps &ldquo;today&rdquo; consistent across web, phone, and AI), add/change a password even if you signed up with Google, and confirm sensitive actions (deleting account or MCP keys) with email OTP step-up verification.</li>
            </ul>
          </div>
        </DocSection>

        {/* ── 23. Mobile app extras ─────────────────────────────────────── */}
        <DocSection id="mobile-extras" title="Mobile app everyday extras" kicker="Everyday tips">
          <div className="ed-prose">
            <ul className="list-disc space-y-1.5 pl-5">
              <li><strong>Offline outbox (Server Mode):</strong> Recording an entry with weak or no internet saves it in a safe local outbox with an idempotency key and syncs automatically once back online — never losing data or creating duplicates.</li>
              <li><strong>Share History &amp; retry:</strong> Every receipt or message sent via <em>Share to fynd.money</em> shows live status (Processing, Drafted, Needs detail, Failed), links directly to its AI chat thread and resulting transaction, and lets you retry failed items in one tap.</li>
              <li><strong>Android home screen widgets:</strong> Pin <em>Balance</em>, <em>Quick Actions</em>, or <em>Pulse</em> widgets straight to your Android home screen.</li>
              <li><strong>Customizable navigation:</strong> Reorder or toggle bottom tabs, Home cards, and Hub shortcuts inside Settings.</li>
              <li><strong>Receipts vault:</strong> Browse all attached and unlinked receipts, zoom full-screen, and link old receipts to transactions anytime.</li>
              <li><strong>Biometric lock &amp; grace period:</strong> Optional fingerprint/face unlock with a configurable grace period and passcode fallback.</li>
              <li><strong>In-app updates (OTA):</strong> Check for JavaScript updates directly in <em>Settings → App &amp; updates</em>.</li>
              <li><strong>iOS PWA install:</strong> Open fynd.money in Safari → <em>Share → Add to Home Screen</em> for a smooth mobile app experience with bottom dock navigation.</li>
            </ul>
          </div>
        </DocSection>

        {/* ── 24. Storage, privacy & backups ────────────────────────────── */}
        <DocSection id="storage-privacy" title="Receipt storage, privacy & backups" kicker="Trust">
          <div className="grid gap-3 sm:grid-cols-2">
            <Callout icon={FolderSync} title="Choose your receipt storage">
              Pick one active storage backend in Settings: <strong>Default storage</strong> (50 MB server/R2),{' '}
              <strong>opt-in Google Drive</strong> (Drive permission is only asked when you explicitly click Connect —
              never during normal Google sign-in — and shows your real Drive space), or <strong>Telegram</strong>{' '}
              private storage.
            </Callout>
            <Callout icon={Database} title="Portable JSON backups">
              Download your entire account (accounts, categories, transactions) as a portable JSON backup anytime, or
              restore from a previous backup. No vendor lock-in.
            </Callout>
          </div>
          <div className="ed-prose">
            <ul className="list-disc space-y-1.5 pl-5">
              <li><strong>Encrypted secrets:</strong> Synced AI keys, storage tokens, and automation secrets are encrypted at rest with AES-256-GCM.</li>
              <li><strong>Biometric lock:</strong> Optional fingerprint/face lock on mobile with configurable grace period.</li>
              <li><strong>Account deletion:</strong> Permanently erase your hosted account inside the app or follow our{' '}
                <Link to="/delete-account" className="ed-link">account deletion guide</Link>.
              </li>
            </ul>
          </div>
        </DocSection>

        {/* ── 23. Open-source & self-hosting ────────────────────────────── */}
        <DocSection id="self-host" title="Open-source, self-hosting & mobile local mode" kicker="Trust">
          <div className="ed-prose">
            <p>
              Don&rsquo;t want your financial data on anyone else&rsquo;s server? You have full freedom to run fynd.money
              yourself:
            </p>
            <ul className="list-disc space-y-1.5 pl-5">
              <li><strong>Self-host with Docker or Node.js + PostgreSQL:</strong> Clone the repository, configure <code>backend/.env</code>, run the container, and set <code>ALLOW_SIGNUP=first-user</code> for a private personal instance. Point the Android app straight at your server URL.</li>
              <li><strong>Use Local Mode on Android:</strong> Skip servers altogether — choose Local Mode on first launch to keep everything inside an encrypted on-device SQLite (SQLCipher) database. Works completely offline (note: collaborative features like inviting friends to shared groups require Server Mode).</li>
              <li><strong>License:</strong> Published under the <strong>PolyForm Noncommercial License 1.0.0</strong> — free to inspect, self-host, modify, and share for personal and non-commercial use. Commercial hosting or resale requires a separate license (<code>admin@fynd.money</code>).</li>
            </ul>
            <p className="mt-3 flex flex-wrap gap-3">
              <a
                href={REPO_URL}
                target="_blank"
                rel="noreferrer"
                className="ed-link inline-flex items-center gap-1"
              >
                GitHub repository <ArrowUpRight className="h-3.5 w-3.5" aria-hidden="true" />
              </a>
              <Link to="/api-docs" className="ed-link inline-flex items-center gap-1">
                <Code2 className="h-3.5 w-3.5" aria-hidden="true" /> API &amp; MCP reference
              </Link>
              <Link to="/finscript" className="ed-link inline-flex items-center gap-1">
                <BookOpen className="h-3.5 w-3.5" aria-hidden="true" /> finScript manual
              </Link>
            </p>
          </div>
        </DocSection>

        {/* ── 24. FAQ ───────────────────────────────────────────────────── */}
        <DocSection id="faq" title="Frequently asked questions" kicker="Help">
          <div className="divide-y divide-[hsl(var(--ed-rule))] rounded-[12px] border border-[hsl(var(--ed-rule))] bg-[hsl(var(--ed-paper-raised))]">
            {[
              {
                q: 'Do I need to know accounting to use fynd.money?',
                a: 'No. Quick Entry handles double-entry behind the scenes automatically. You just pick an amount, where money left, and where it went. Multi-split is only there if you want it.',
              },
              {
                q: 'Why isn’t investing counted as an expense?',
                a: 'Because buying mutual funds, stocks, or gold converts cash into another asset — you still own that value. fynd.money tracks it as an asset transfer so your real spending stays accurate.',
              },
              {
                q: 'Is fynd.money free? Are there ads?',
                a: 'Yes, it is free to use with zero ads and zero tracking of your spending history. For AI features, you simply plug in your own provider key (many providers like Google Gemini and OpenRouter offer free tiers).',
              },
              {
                q: 'What if an AI agent drafts something wrong?',
                a: 'By default, AI sharing, notification capture, and MCP keys all run in Draft mode. Wrong entries sit in Transactions → Drafts where you can edit or discard them before they affect your balances.',
              },
              {
                q: 'How do I connect Muse AI to fynd.money?',
                a: 'Just like Claude or Cursor — create an MCP key in Connect AI, send the generated JSON config straight to Muse AI, and ask it to add fynd.money as a connector. Because Muse AI runs 24×7 as a live agent, you can also ask it to watch your transaction emails and draft entries automatically.',
              },
              {
                q: 'Why don’t I see notification capture in the Play Store build?',
                a: 'Google Play restricts NotificationListenerService permissions for finance apps, so Play Store builds strip it automatically with PLAY_STORE_SAFE=true. You can still use Share to fynd.money, AI chat, email-via-MCP, or self-built APKs.',
              },
              {
                q: 'Does it work on iPhone / iOS?',
                a: 'Yes — open fynd.money in Safari and tap Add to Home Screen to install it as a mobile-optimized PWA with quick entry, bottom dock navigation, and full feature parity with desktop.',
              },
              {
                q: 'Can I delete my data or move away anytime?',
                a: 'Yes. Export a full JSON backup (or CSV/XLSX/PDF reports) anytime, and permanently delete your hosted account directly in Settings or via /delete-account.',
              },
              {
                q: 'Can I resell or build a paid SaaS using fynd.money’s code?',
                a: 'No. fynd.money uses PolyForm Noncommercial 1.0.0 — free for personal and non-commercial self-hosting and modification. Commercial use or resale requires written permission from admin@fynd.money.',
              },
            ].map((item) => (
              <details key={item.q} className="group px-4 py-3.5">
                <summary className="flex cursor-pointer list-none items-center justify-between gap-3 text-[14px] font-semibold text-foreground">
                  <span className="flex items-center gap-2">
                    <HelpCircle className="h-4 w-4 shrink-0 text-[hsl(var(--ed-accent))]" aria-hidden="true" />
                    {item.q}
                  </span>
                  <span className="font-mono text-sm text-muted-foreground transition-transform group-open:rotate-45">+</span>
                </summary>
                <p className="mt-2.5 pl-6 text-[13.5px] leading-relaxed text-muted-foreground">{item.a}</p>
              </details>
            ))}
          </div>

          <div className="mt-6 flex flex-wrap gap-3">
            <Link
              to="/login"
              className="inline-flex min-h-[42px] items-center gap-2 rounded-[8px] bg-primary-solid px-5 text-[13.5px] font-medium text-white transition-colors hover:bg-primary-solid/90"
            >
              Get started free <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
            </Link>
            <Link
              to="/landing"
              className="inline-flex min-h-[42px] items-center gap-1.5 rounded-[8px] border border-[hsl(var(--ed-rule-strong))] px-4 text-[13px] text-foreground transition-colors hover:border-[hsl(var(--ed-accent))]"
            >
              <Landmark className="h-3.5 w-3.5" aria-hidden="true" /> Product overview
            </Link>
            <Link
              to="/api-docs"
              className="inline-flex min-h-[42px] items-center gap-1.5 rounded-[8px] border border-[hsl(var(--ed-rule-strong))] px-4 text-[13px] text-foreground transition-colors hover:border-[hsl(var(--ed-accent))]"
            >
              <TrendingUp className="h-3.5 w-3.5" aria-hidden="true" /> API reference
            </Link>
          </div>
        </DocSection>
      </DocShell>
    </EditorialShell>
  );
}
