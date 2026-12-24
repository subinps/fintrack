import type { GuideFeature } from '../types';

export const AUTOMATE_FEATURES: GuideFeature[] = [
  {
    id: 'automations',
    title: 'Automations with FinScript',
    group: 'Automate and AI',
    eyebrow: 'Your ledger, on autopilot',
    intro: [
      'An automation is a small script in Fynd.Money’s own language, FinScript, plus a trigger that decides when it runs. The trigger can be a schedule (for example every Monday at 9 am), a ledger event (after a transaction is created) or a webhook called from outside.',
      'You do not need to be a programmer to use one: Fynd.Money includes ready-made templates such as Pay yourself first, Budget watch, Month-end sweep and Round-up savings. Pick a template, fill in the few numbers it asks for, test it in the safe sandbox, then switch it on. The full language reference lives on the FinScript manual page linked in the app.',
      'FinScript only touches your ledger through a small set of commands: post an entry, spend from an account, transfer between accounts, contribute to a goal, send a notification and write to the run log. It cannot read files or reach the internet.',
    ],
    example:
      'Dev turns on "Pay yourself first": every Monday at 9 am, ₹5,000 moves from his salary account to his savings account if the balance allows, and a notification confirms it. Each run is listed under Automations with its log, duration and any error, so he can see exactly what happened.',
    requirement: 'A Fynd.Money account with at least the accounts your script mentions. Start with the templates and the Rehearse button; rehearse shows what would happen without writing anything.',
    examples: [
      {
        label: 'Check your budgets (run on a schedule)',
        code: `#finScript
// Every Monday at 9am, log any budget at or above 80% used.
for b in budgets
  if b.percentUsed >= 80
    notify("Budget check", b.name + " is at " + text(round(b.percentUsed)) + "%")
  end
end`,
      },
      {
        label: 'Move money to savings (schedule: 0 9 * * 1)',
        code: `#finScript
// Every Monday at 9am: move ₹5,000 from your first liquid account to the next.
let liquid = []
for a in accounts
  if a.type == "ASSET" and (a.subType == "Bank" or a.subType == "Cash" or a.subType == "Savings")
    liquid = liquid + [a.name]
  end
end
if len(liquid) < 2
  throw "Add a second bank or savings account first"
end
transfer(liquid[0], liquid[1], paise(5000), "Weekly savings")
notify("Weekly savings done", "Moved " + formatINR(paise(5000)))`,
      },
      {
        label: 'Top up a goal (schedule: 0 8 1 * *)',
        code: `#finScript
// On the 1st at 8am: put ₹2,000 into a goal and tell me.
goalContribute("Emergency fund", paise(2000))
notify("Goal topped up", "Added ₹2,000 to Emergency fund")`,
      },
      {
        label: 'Post rent on a given date (replace the account names)',
        code: `#finScript
post("Rent", [
  { account: "Rent", amount: paise(25000) },
  { account: "HDFC Savings", amount: -paise(25000) }
], { date: "2026-12-01" })`,
      },
    ],
    risks: [
      'A script can move real money in your ledger. Keep a backup export, and set up or edit an automation carefully — a wrong amount or account name will post what you wrote.',
      'Use Rehearse (sandbox) before enabling any new or edited script. It runs the same code and reports what it would post without writing anything.',
      'Schedules run in the server’s timezone. A weekly 9am rule may fire at a different local hour if your server is in another zone.',
      'A webhook trigger is a public URL. Anyone who gets the URL and secret can run that script; treat the secret like a password and disable webhooks you no longer use.',
      'Automations can only do what the script says, with your own accounts. There is no way for a script to send money to an outside person or read your files.',
      'Every run is recorded with its log and errors. Check the history for repeated failures, which often mean an account was renamed or a balance ran low.',
    ],
    facts: [
      { label: 'Triggers', value: 'Manual, Schedule with a 5-field cron expression (for example 0 9 * * 1 = Mondays at 09:00), Ledger event (transaction created, updated, voided, restored or completed), or Webhook.' },
      { label: 'Variables', value: 'Each automation can store values such as an amount or account name, ready as vars.name inside the script — so you can change them without editing code.' },
      { label: 'Safety limits', value: 'A script stops after its step budget (100,000 steps), a wall-clock time limit, and limits on list size and log lines; loops cannot run forever.' },
      { label: 'Notifications', value: 'At most 20 notify() calls per run; log keeps at most 200 lines of 500 characters.' },
      { label: 'Templates', value: 'Pay yourself first, Month-end sweep, Budget watch, Payday split, Goal top-up, Weekly spending digest, Card due watch and Round-up spare change to goal — each is a working starting point.' },
      { label: 'A script must start with #finScript', value: 'A missing header or a syntax error stops saving before any money can move.' },
    ],
    diagram: {
      title: 'What happens on each run',
      caption: 'The interpreter walks a small tree of statements; there is no eval and no outside network access.',
      nodes: [
        { label: 'Trigger fires', detail: 'Schedule · ledger event · webhook · Run now' },
        { label: 'Inputs loaded', detail: 'accounts, budgets, goals, spending(30), vars' },
        { label: 'Script runs', detail: 'Log lines collected · post/transfer/goalContribute queued' },
        { label: 'Result saved', detail: 'Entries posted in one go · notification sent · run history keeps output' },
      ],
    },
    platforms: {
      web: {
        available: true,
        headline: 'On the web',
        steps: [
          { title: 'Open Automations', detail: 'Choose a template or New automation.' },
          { title: 'Fill in the variables', detail: 'For example the rupee amount and account names. The template explains each one.' },
          { title: 'Rehearse it', detail: 'Press Rehearse to see the log and the entries it would create. Nothing is saved.' },
          { title: 'Pick the trigger and enable', detail: 'Choose schedule, event or webhook, save and switch it on.' },
          { title: 'Watch the run history', detail: 'Open an automation to see each run, its output and any error.' },
        ],
      },
      mobile: {
        available: true,
        headline: 'On the phone',
        steps: [
          { title: 'Open Settings › Automations', detail: 'Review existing automations, their last run and errors.' },
          { title: 'Edit variables', detail: 'Change amounts such as a weekly savings figure; use the web app to author new scripts and see the full manual.' },
        ],
      },
    },
    troubleshooting: [
      { problem: 'The run fails with “Script exceeded its step budget”', fix: 'A loop never ends. Check that a for loop advances or finish with break; if you wrote a while loop, add a counter guard.' },
      { problem: '“Account not found” or similar', fix: 'The script uses an exact account or category name. Rename the account back or update the name in the script.' },
      { problem: 'A webhook run returns 401 or 404', fix: 'The webhook secret or automation id is wrong, or the automation is paused. Copy the URL and secret again from the automation page.' },
      { problem: 'The schedule fires at the wrong hour', fix: 'Cron fields are minute hour day-of-month month day-of-week, in server time. Use UTC in your expression or adjust for the server’s zone.' },
    ],
    faq: [
      { question: 'Can FinScript call the internet or read my files?', answer: 'No. It has a fixed set of ledger and utility functions only. Accounts, budgets, goals, transactions, spending and netWorth are its data.' },
      { question: 'What is the difference between post and spend?', answer: 'post writes a full balanced entry that you describe, with positive amounts on the debit side and negative on credit. spend is a shortcut for money leaving an account into an expense category. transfer moves money between two accounts.' },
      { question: 'Can I see the full command reference?', answer: 'Yes — the finScript manual in the app lists every function with examples, plus a live sandbox where you can try code against sample data.' },
    ],
    developer: {
      summary: 'Scripts are parsed to a tree and interpreted with step and time budgets. post queues balanced entries that are written inside a database transaction at the end of the run.',
      endpoints: ['GET /api/automations', 'GET /api/automations/templates', 'POST /api/automations', 'POST /api/automations/finscript/eval', 'POST /api/automations/:id/run', 'GET /api/automations/:id/runs', 'POST /api/automations/hooks/:id'],
      files: ['backend/src/services/finscript.ts', 'backend/src/routes/automations.ts', 'frontend/src/pages/FinScriptManualPage.tsx', 'frontend/src/components/automations/FinScriptEditor.tsx'],
      notes: ['Header: #finScript is required on the first line. Comments start with //. Blocks end with end.', 'Values: paise(rupees) for money; text(x), number(x), round(x), len(list), formatINR(paise) convert and display.'],
    },
    keywords: ['automation', 'finscript', 'script', 'schedule', 'cron', 'webhook', 'trigger', 'template', 'recurring', 'round-up'],
  },
  {
    id: 'ai-assistant',
    title: 'The built-in AI assistant',
    group: 'Automate and AI',
    eyebrow: 'Ask your own books',
    intro: [
      'Fynd.Money includes an assistant that can answer questions about your money and help you enter transactions — for example "how much did I spend on food last month?" or "add my electricity bill of ₹1,450 dated 12 December".',
      'It is bring-your-own-key: you connect an AI provider (such as an OpenAI-compatible service, Anthropic, Google Gemini, or a local model like Ollama) and your key is stored encrypted on your server. If you never configure one, the assistant stays off and the rest of the app works normally.',
      'When it needs to change something, it proposes an action or a draft that you approve first. It cannot silently post entries unless you explicitly switch write mode to direct.',
    ],
    example:
      'Tara snaps a fuel receipt of ₹2,300. The assistant reads the date, vendor and amount, fills a draft expense with category Fuel and asks her to confirm. She changes the category to Transport and saves. She never had to type the amount.',
    requirement: 'An account with an AI provider and its API key (or a local model endpoint). Internet access from your server to that provider. Paid usage, if any, is billed by the provider you choose, not by Fynd.Money.',
    facts: [
      { label: 'What it can do', value: 'Answer questions about balances, spending and budgets; search your transactions; read receipt images into drafts; suggest accounts and categories.' },
      { label: 'Providers', value: 'Google Gemini (recommended default — gemini-3.8-flash / gemini-3.5-flash-lite), OpenRouter (openrouter/free), NVIDIA NIM, OpenAI, Anthropic Claude, and multiple named custom OpenAI-compatible providers (Groq, DeepSeek, Together, Ollama, LM Studio, and others).' },
      { label: 'Your key stays encrypted', value: 'Keys are encrypted at rest with the server’s ENCRYPTION_KEY and never displayed again after saving.' },
      { label: 'Write policy', value: 'Choose read-only, propose-and-approve (default), or direct writes. Proposals wait in the chat for your approval.' },
      { label: 'Chat history', value: 'Conversations are listed in the assistant and can be deleted.' },
      { label: 'No key means no assistant', value: 'Without a configured provider, the AI tab explains how to connect one and everything else continues to work.' },
    ],
    risks: [
      'Anything you send in chat, including amounts and notes, goes to the AI provider you configured and is subject to that provider’s privacy policy and price.',
      'AI answers are estimates and can be wrong. Always check a proposed draft or action before approving it.',
      'Receipt images may contain personal details. Use a provider you trust, or keep it local with Ollama.',
      'Keep the write policy on propose-and-approve unless you have a strong reason to change it. Read-only is safest if you only want answers.',
      'Never paste another person’s private data or your bank passwords into the chat.',
    ],
    platforms: {
      web: {
        available: true,
        steps: [
          { title: 'Open AI Agent and choose Configure', detail: 'Pick a provider preset or Custom, and paste the API key (or local base URL).' },
          { title: 'Choose a model and write policy', detail: 'Pick or type the model name; leave writes on propose-and-approve.' },
          { title: 'Ask a question', detail: 'Try "What did I spend by category last month?" The answer appears with the tool calls it used.' },
          { title: 'Approve proposals', detail: 'When it suggests a transaction, review the card and click Approve or Edit.' },
        ],
      },
      mobile: { available: true, steps: [{ title: 'Open the AI tab', detail: 'Chat with the assistant, including from a receipt photo. Configure a provider (including multiple named custom OpenAI-compatible endpoints) in Settings › AI first.' }, { title: 'Share receipts with live status', detail: 'On Android, Share to Fynd.Money drafts receipts in the background with a silent in-place progress notification (toggleable in Settings › Notifications). Failed turns include expandable Error details and Copy / Share error.' }] },
    },
    troubleshooting: [
      { problem: 'The assistant says no provider is configured', fix: 'Open the AI configuration and add a provider key or a local URL. On a production server, plain http:// addresses for local models are refused unless the server is in development mode.' },
      { problem: 'Requests fail with 401 or 429', fix: '401 usually means a wrong key; 429 means the provider’s rate or credit limit was reached. Check the provider dashboard.' },
      { problem: 'A receipt is not recognised', fix: 'Use a clearer, flatter photo with the total visible, or type the transaction yourself.' },
    ],
    developer: {
      endpoints: ['GET /api/ai/settings', 'GET /api/ai/providers', 'POST /api/ai/agent', 'POST /api/ai/agent/stream', 'POST /api/ai/parse-notifications'],
      files: ['backend/src/routes/ai.ts', 'frontend/src/components/AiAgentTab.tsx', 'frontend/src/hooks/useAiAgent.ts'],
    },
    keywords: ['ai', 'assistant', 'chat', 'receipt', 'provider', 'openai', 'gemini', 'ollama', 'key'],
  },
  {
    id: 'mcp',
    title: 'MCP server: connect Claude, Cursor, ChatGPT and others',
    group: 'Automate and AI',
    eyebrow: 'Use your books from an AI tool you already have',
    intro: [
      'MCP (Model Context Protocol) is a standard way for AI applications to use tools. Fynd.Money runs an MCP server at /mcp so an assistant you already use — Claude Desktop, Claude Code, Cursor, ChatGPT connectors, or Muse — can look up your accounts and transactions, and create drafts, through a safe, permissioned connection.',
      'You create a named access key in Settings › Connect AI. Fynd.Money then shows ready-made configuration for Claude Desktop and a command for Claude Code. Each key has its own scopes, write mode, which tool packs it can see, which accounts it may touch and an expiry date. You can revoke it at any time.',
      'The server speaks streamable HTTP. ChatGPT connectors use OAuth 2.1 sign-in; other clients normally use a Bearer token in the Authorization header.',
    ],
    example:
      'Ananya creates a key called "Claude desktop", read-only, for her salary account only, expiring in 90 days. She pastes the JSON into Claude Desktop’s config file, restarts it, and asks: "How much did I spend on food in November?" Claude calls Fynd.Money’s search and report tools and answers with her real numbers. If she later wants it to prepare entries, she switches a second key to Draft mode; Claude’s proposed entries appear in Fynd.Money as drafts for her to post.',
    requirement: 'A signed-in Fynd.Money account. Creating a key asks for a 6-digit verification code sent to your email (step-up), and the key is shown only once.',
    examples: [
      {
        label: 'Claude Desktop (settings file: claude_desktop_config.json)',
        code: `{
  "mcpServers": {
    "fynd": {
      "type": "http",
      "url": "https://fynd.money/mcp",
      "headers": {
        "Authorization": "Bearer PASTE_YOUR_TOKEN_HERE"
      }
    }
  }
}`,
      },
      {
        label: 'Claude Code (terminal)',
        code: `claude mcp add --transport http fynd https://fynd.money/mcp --header "Authorization: Bearer PASTE_YOUR_TOKEN_HERE"`,
      },
      {
        label: 'Any MCP client that takes a URL and header',
        code: `URL: https://fynd.money/mcp
Transport: streamable-http
Header: Authorization: Bearer PASTE_YOUR_TOKEN_HERE`,
      },
      {
        label: 'ChatGPT custom connector',
        code: `Connector URL: https://fynd.money/mcp
Authentication: OAuth 2.1 (sign in with your Fynd.Money account when prompted)
No manual token is needed; approve the connection in Fynd.Money.`,
      },
    ],
    risks: [
      'A key with write access lets an AI client act on your ledger. Start with read-only, or Draft mode so nothing posts without your approval. Direct mode is the most powerful and should be rare and short-lived.',
      'Treat the token like a password. Anyone who copies it can read (or write) whatever the key allows until you revoke it. Do not put it in a shared chat, screenshot, repository or support ticket.',
      'If a client reads untrusted text (an email, a web page, a receipt) that contains instructions, it could be tricked into calling tools. That is prompt injection: the server-side guardrails still apply, but you are the final check. Review drafts and keep an eye on the audit log.',
      'Limit the key to the account(s) you want the client to see, choose the narrowest scopes (read, optionally write:transactions) and a short expiry. Default expiry is 90 days; maximum is 365, or never.',
      'Revoke a key immediately if a device or app is lost. Revocation takes effect on the next tool call.',
      'Turn on the MCP audit log in Connect AI settings to keep a record of which tools were called. It is off unless you enable it.',
    ],
    facts: [
      { label: 'Endpoint', value: 'https://fynd.money/mcp (on your own server: https://your-domain/mcp). Both the MCP URL and the setup snippets are shown in Settings › Connect AI.' },
      { label: 'Authentication', value: 'OAuth 2.1 for connectors such as ChatGPT, or a personal Bearer token created in Settings › Connect AI.' },
      { label: '165 tools', value: 'The server exposes 165 tools across accounts, transactions, budgets, goals, recurring, splits, imports, investments, debts, tax, reports, analytics, automations and more.' },
      { label: 'Tool modes', value: 'Compact mode (recommended) exposes 16 core tools plus find_tools and call_tool (~2.5K tokens) so every feature stays reachable while saving ~90% of input tokens; Full mode lists every allowed tool up front.' },
      { label: 'Scopes', value: 'read and write:transactions. A key can be restricted to any of 14 feature packs (leave empty to allow all packs) and an account allow-list of up to 50 accounts.' },
      { label: 'Write modes', value: 'Draft lets the client create and update drafts that you post; Direct allows posting entries. Changing scopes, switching to Direct or widening the account list requires step-up verification again.' },
      { label: 'Token rules', value: 'Shown once at creation, stored only as a hash. Default expiry 90 days, up to 365 or never; last-used time is visible.' },
      { label: 'Audit log', value: 'Optional per-user record of MCP tool calls and their outcome.' },
    ],
    diagram: {
      title: 'How a request flows',
      caption: 'Your AI app never talks to a database; it asks MCP tools and Fynd.Money decides what is allowed.',
      nodes: [
        { label: 'AI client (Claude, Cursor, ChatGPT…)', detail: 'Sends a tool call with your key or OAuth sign-in' },
        { label: 'Fynd.Money MCP server', detail: 'Checks scopes, write mode, tool packs, account list and expiry' },
        { label: 'Guardrails', detail: 'Draft mode creates drafts · large amounts or overdrafts need confirmation' },
        { label: 'Result + audit', detail: 'Data or draft returned · optional audit log entry' },
      ],
    },
    platforms: {
      web: {
        available: true,
        headline: 'On the web',
        steps: [
          { title: 'Open Settings › Connect AI', detail: 'Choose Create access key.' },
          { title: 'Describe and limit it', detail: 'Give it a name (for example "Claude desktop"), pick scopes, write mode, Compact or Full, optional tool packs, account allow-list and expiry.' },
          { title: 'Verify with the email code', detail: 'Enter the 6-digit code sent to your inbox.' },
          { title: 'Copy the configuration', detail: 'Use the shown Claude Desktop JSON or Claude Code command. Copy the token now — it will not be displayed again.' },
          { title: 'Check access and audit', detail: 'The key list shows last used time; switch audit logging on or off and revoke keys with the Revoke button.' },
        ],
        after: 'For ChatGPT, add a custom connector with the URL from the setup box and approve the OAuth sign-in. For Muse AI, paste the JSON config and ask it to add Fynd.Money as a connector — because Muse runs 24/7, you can also ask it to watch transaction emails and draft entries. For clients behind a proxy, generate OAuth client credentials under Advanced OAuth if automatic registration fails.',
      },
      mobile: {
        available: true,
        headline: 'On the phone (cloud mode)',
        steps: [
          { title: 'Open Settings › Connect AI', detail: 'Manage existing keys, edit permissions, switch Compact/Full mode, pick feature packs, limit accounts, or set Never expires.' },
          { title: 'Create a key with step-up verification', detail: 'Verify with your password or 6-digit email code to issue a new token right on the phone, then share or copy the setup snippet.' },
        ],
        after: 'On-device local mode has no server MCP endpoint; switch to or sign in with a cloud/self-hosted account to connect external AI clients.',
      },
    },
    troubleshooting: [
      { problem: 'The client reports 401 Unauthorized', fix: 'The token is wrong, expired or revoked, or the header is missing the word Bearer. Create a new key and paste the full snippet again.' },
      { problem: 'A write tool is refused', fix: 'The key is read-only or in Draft mode while the call tried to post. Draft creations should be approved in Fynd.Money; switch mode only if you intend to.' },
      { problem: 'ChatGPT fails to register the connector', fix: 'Use the OAuth URL from the setup box and check that your PUBLIC_URL matches the address clients reach. Behind a reverse proxy, use the Advanced OAuth client credentials shown in Connect AI.' },
      { problem: 'Claude Desktop cannot connect', fix: 'Check the JSON has the "type": "http" field and is valid JSON, then fully quit and reopen the app. Test the same URL in Claude Code to narrow it down.' },
    ],
    faq: [
      { question: 'Is my token shown again if I lose it?', answer: 'No. Only a short prefix is kept for display. Revoke that key and create a new one.' },
      { question: 'What is a tool pack?', answer: 'A group of related tools (for example Budgets). Restricting a key to packs keeps the tool list small and limits what that client can reach.' },
      { question: 'Which MCP clients work?', answer: 'Any client that supports streamable HTTP MCP with a Bearer header, plus OAuth-capable connectors such as ChatGPT. The setup box gives Claude Desktop and Claude Code formats and a generic fallback.' },
    ],
    developer: {
      summary: 'The MCP server validates the token or OAuth access token on every call and enforces scopes, tool packs, account allow-list and write mode per tool.',
      endpoints: ['GET /api/mcp/setup', 'GET /api/mcp/tokens', 'POST /api/mcp/tokens', 'PATCH /api/mcp/tokens/:id', 'DELETE /api/mcp/tokens/:id', 'GET /api/mcp/settings', 'PATCH /api/mcp/settings', 'GET /api/mcp/audit', 'POST /api/mcp/oauth-clients', 'POST /mcp'],
      files: ['backend/src/routes/mcp.ts', 'backend/src/mcp/server.ts', 'backend/src/mcp/tool-packs.ts', 'frontend/src/components/ConnectAiTab.tsx'],
      notes: ['Write tools are audited through an intent row written before the change; if it cannot be written the write is denied (fail closed).', 'Idempotency keys prevent a retried tool call from duplicating a transaction.'],
    },
    keywords: ['mcp', 'claude', 'cursor', 'chatgpt', 'token', 'access key', 'connect ai', 'oauth', 'tool packs', 'audit'],
  },
  {
    id: 'notifications',
    title: 'Notifications, reminders and background jobs',
    group: 'Automate and AI',
    eyebrow: 'Nudges that help, not nag',
    intro: [
      'Fynd.Money tells you about things that need attention: a budget reaching its limit, a recurring bill due, a goal milestone, an automation’s notification, or a security change on your account. Notifications appear in the bell icon on the web and as push messages in the phone app when you allow them.',
      'If you run your own server with email settings, Fynd.Money can also send email for account verification, password resets, budget alerts and a daily digest of upcoming bills.',
      'A few small background jobs keep things fresh without you opening the app: daily price updates for investments, daily net worth snapshots, budget alert checks and recurring rule processing.',
    ],
    example:
      'On the 1st, Fynd.Money posts Kiran’s rent as recurring and sends a reminder. When his Food budget passes 80% on the 22nd, an in-app notification and a push message arrive. On the phone, a bank SMS about a debit is picked up by notification capture and offered as a draft expense.',
    facts: [
      { label: 'In-app inbox', value: 'Every alert appears in the bell with an unread count; mark read or open the related item.' },
      { label: 'Push (phone)', value: 'Budget alerts, bill reminders and automation notifications can arrive as Android/iPhone push messages. Permission is asked when you first enable them.' },
      { label: 'Email', value: 'Verification, password reset and (when SMTP is configured) budget alerts and digests.' },
      { label: 'Reminders', value: 'A daily reminder time can be set on the phone to record the day’s spending.' },
      { label: 'Background jobs', value: 'Price refresh, net worth snapshot, budget alerts and recurring rules run on the server’s schedule.' },
      { label: 'Quiet by design', value: 'Automation notify() is capped at 20 per run, and every notification type can be tuned off where it is noisy.' },
    ],
    platforms: {
      web: { available: true, steps: [{ title: 'Open the bell', detail: 'Top bar shows unread notifications; click one to go to the budget or transaction.' }, { title: 'Email alerts', detail: 'Budget alerts by email require SMTP settings on the server (SMTP_HOST, SMTP_USER, SMTP_PASS).' }] },
      mobile: { available: true, steps: [{ title: 'Allow notifications', detail: 'When the app asks, allow notifications so reminders and alerts can arrive.' }, { title: 'Set a daily reminder', detail: 'In Settings choose a time; the app reminds you to record the day’s spending.' }] },
    },
    developer: {
      files: ['backend/src/jobs/index.ts', 'backend/src/jobs/budget-alerts.ts', 'backend/src/jobs/prices.ts', 'backend/src/jobs/networth.ts', 'backend/src/services/notifications.ts'],
    },
    keywords: ['notification', 'reminder', 'push', 'email', 'bell', 'budget alert', 'job', 'digest'],
  },
  {
    id: 'mobile',
    title: 'The Fynd.Money phone app',
    group: 'On your phone',
    eyebrow: 'Android and iPhone, online or on-device',
    intro: [
      'The Fynd.Money app for Android and iPhone is built with React Native (Expo). The tabs are Home, Transactions, Plan, Accounts, Investments, Debts and Settings — the same books and data as the website when you sign in to the same account.',
      'It adds things a phone is good at: reading bank and payment notifications to suggest drafts, sharing a payment confirmation from another app into Fynd.Money, a Quick Entry action and home-screen widget, receipt photos, fingerprint or face lock, and a daily reminder.',
      'There is also an on-device mode. Choose it if you want your ledger to live only on the phone in an encrypted SQLCipher database, with no server account needed. You can import a CSV of accounts and later move the ledger into a server account if you decide to sync.',
    ],
    example:
      'After paying a cab, Rohan shares the payment confirmation from the ride app to Fynd.Money. It opens the add-transaction form pre-filled with the amount and the payee’s name. He picks Transport and saves — about five seconds, no typing.',
    facts: [
      { label: 'Cloud sync vs on-device', value: 'Cloud sync uses your Fynd.Money sign-in and keeps data on the server. On-device mode stores everything encrypted on the phone only.' },
      { label: 'Notification capture (Android)', value: 'Payment and bank notifications can be read locally to suggest a draft transaction. You choose which apps are read and each capture is a draft you confirm. iPhone does not allow this kind of capture.' },
      { label: 'Share to Fynd.Money (Android)', value: 'Share text or a screenshot from another app to draft an expense in the background, with an optional note, quick context tags, and a silent live progress notification (toggleable in Settings › Notifications).' },
      { label: 'Widget and Quick Entry', value: 'Android home-screen widgets and quick shortcuts open the add form or list immediately.' },
      { label: 'App lock', value: 'Turn on fingerprint or face unlock. If biometrics fail or are unavailable, the app stays locked and asks for your password.' },
      { label: 'Import and move', value: 'On-device mode can import accounts from a CSV (Name, Group, Type, Opening balance) and can be brought into a server account when you sign in.' },
      { label: 'Daily reminder', value: 'A notification at a time you choose reminds you to record the day’s transactions.' },
    ],
    diagram: {
      title: 'Two ways the app keeps your books',
      caption: 'Pick one when you first set up the app; cloud sync lets other devices see the same books.',
      nodes: [
        { label: 'Sign in (Cloud sync)', detail: 'Same account as the website · data on your server' },
        { label: 'Use on-device', detail: 'Encrypted database on this phone · no account needed' },
        { label: 'Extras work in both', detail: 'Quick add · receipt camera · reminders · biometric lock' },
        { label: 'Change later', detail: 'Offer to move an on-device ledger into a signed-in account' },
      ],
    },
    platforms: {
      web: { available: true, unavailable: 'Notification capture, widgets and sharing are features of the phone app. On the web you can sign in to the same account and see everything synced.' },
      mobile: {
        available: true,
        headline: 'On Android and iPhone',
        steps: [
          { title: 'Install and sign in', detail: 'Open the app and choose Create account, sign in, or Use on-device.' },
          { title: 'Allow notifications (optional)', detail: 'Choose whether to let Fynd.Money send reminders. On Android you can also let it read payment notifications.' },
          { title: 'Record by share or camera', detail: 'Share a payment screen to Fynd.Money, use Quick Entry, or attach a receipt photo.' },
          { title: 'Turn on app lock', detail: 'In Settings enable fingerprint or face unlock.' },
        ],
        after: 'Pull to refresh lists. Sign out from Settings if you change phones; for on-device mode, export a backup first because the data lives only on the old phone.',
      },
    },
    troubleshooting: [
      { problem: 'Bank notifications are not being read', fix: 'Notification access permission may not be granted, or the bank app is on the ignore list. Check the notification capture settings on the phone.' },
      { problem: 'I forgot the app lock and biometrics fail', fix: 'The app stays locked by design. Sign out and sign in with your password after verifying your identity.' },
      { problem: 'On-device data is missing after reinstalling', fix: 'On-device data lives only on that installation. Reinstall erases it; export a backup before removing the app.' },
    ],
    developer: {
      files: ['mobile/app/(tabs)/', 'mobile/app/connect-ai.tsx', 'mobile/src/services/notificationFilter.ts', 'mobile/src/services/shareStatusNotifications.ts', 'mobile/src/components/BiometricLock.tsx', 'mobile/src/services/local/store.ts', 'mobile/plugins/withAndroidNotificationListener.js'],
      notes: ['On-device mode uses SQLCipher for the local database. The app excludes its own package names from notification capture.'],
    },
    keywords: ['mobile', 'phone', 'android', 'iphone', 'expo', 'widget', 'share', 'notification capture', 'on-device', 'offline', 'sqlcipher', 'biometric'],
  },
];
