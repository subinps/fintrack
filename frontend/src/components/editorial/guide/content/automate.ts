import type { GuideFeature } from '../types';

export const AUTOMATE_FEATURES: GuideFeature[] = [
  {
    id: 'automations',
    title: 'Automations with FinScript',
    group: 'Automate and AI',
    eyebrow: 'Your ledger, on autopilot',
    intro: [
      'An automation is a small script in Fynd.Money’s own language, FinScript, plus a trigger that decides when it runs. The trigger can be a schedule (for example every Monday at 9 am), a ledger event (after a transaction is created) or a webhook called from outside.',
      'You do not need to be a programmer to use one: Fynd.Money includes ready-made templates such as Pay yourself first, Budget watch, Month-end sweep and Round-up savings. Pick a template, fill in the few numbers it asks for, test it in the safe sandbox, then switch it on. The full language reference lives on the FinScript manual page in the app (open it from the automation editor or the address /finscript).',
      'FinScript only touches your ledger through a small set of commands: post an entry, spend from an account, transfer between accounts, contribute to a goal, send a notification and write to the run log. It cannot read files or reach the internet. If you have never written code, start with FinScript for beginners farther down this page; the FinScript reference after it explains every object, command, argument and limit. The same manual also lives in the app at the address /finscript.',
    ],
    example:
      'Dev turns on "Pay yourself first": every Monday at 9 am, ₹5,000 moves from his salary account to his savings account if the balance allows, and a notification confirms it. Each run is listed under Automations with its log, duration and any error, so he can see exactly what happened.',
    requirement: 'A Fynd.Money account with at least the accounts your script mentions. Start with the templates and the Rehearse button; rehearse shows what would happen without writing anything.',
    illustration: 'finscript-flow',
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
      {
        label: 'Call a webhook automation with curl (replace ID and secret)',
        code: `curl -X POST "https://fynd.money/api/automations/hooks/AUTOMATION_ID" \\
  -H "x-automation-key: WEBHOOK_SECRET"`,
      },
      {
        label: 'Cron cheat sheet for the Schedule trigger (5 fields: minute hour day-of-month month day-of-week)',
        code: `0 9 * * 1        every Monday at 09:00
0 8 1 * *        the 1st of every month at 08:00
30 22 * * *      every day at 22:30
0 10 1 4 *       every 1 April at 10:00
*/15 * * * *     every 15 minutes (minute field steps)`,
      },
    ],
    risks: [
      'A script can move real money in your ledger. Keep a backup export, and set up or edit an automation carefully, a wrong amount or account name will post what you wrote.',
      'Use Rehearse (sandbox) before enabling any new or edited script. It runs the same code and reports what it would post without writing anything.',
      'Schedules run in the timezone saved in your profile (Profile › Timezone), not the server’s clock. Changing that setting shifts when existing rules fire.',
      'A webhook trigger is a public URL. Anyone who gets the URL and secret can run that script; treat the secret like a [hidden: stored credential] and disable webhooks you no longer use.',
      'Automations can only do what the script says, with your own accounts. There is no way for a script to send money to an outside person or read your files.',
      'Every run is recorded with its log and errors. Check the history for repeated failures, which often mean an account was renamed or a balance ran low.',
    ],
    facts: [
      { label: 'Triggers', value: 'Manual, Schedule with a 5-field cron expression (for example 0 9 * * 1 = Mondays at 09:00), Ledger event (transaction created, updated, voided, restored or completed), or Webhook.' },
      { label: 'Webhook security', value: 'The endpoint is /api/automations/hooks/:id and requires the header x-automation-key with the automation’s secret. The secret is shown once when the trigger is created and can be rotated.' },
      { label: 'Variables', value: 'Each automation can store values such as an amount or account name, ready as vars.name inside the script, so you can change them without editing code.' },
      { label: 'Safety limits', value: 'A script stops after its step budget (100,000 steps), a wall-clock time limit, and limits on list size and log lines; loops cannot run forever.' },
      { label: 'Notifications', value: 'At most 20 notify() calls per run; the 21st stops the run with an error. log keeps at most 200 lines of 500 characters.' },
      { label: 'Templates', value: 'Pay yourself first, Month-end sweep, Budget watch, Payday split, Goal top-up, Weekly spending digest, Card due watch and Round-up spare change to goal, each is a working starting point.' },
      { label: 'A script must start with #finScript', value: 'A missing header or a syntax error stops saving before any money can move.' },
      { label: 'Dry run then live', value: 'Rehearse shows the log and the entries it would create. Run now on a saved automation performs a real run immediately.' },
      { label: 'Overdraft handling in scripts', value: 'Because automations are standing user-authored instructions, runs proceed and record any negative-balance notice inside the run log instead of halting.' },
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
          {
            title: 'Step 1, Open Automations and pick a starting point',
            detail: 'Open Automations. Choose a template that already does something close to what you want, for example Pay yourself first or Round-up spare change to goal, or choose New automation to start from a blank script. Each template explains what it does and which variables it asks for.',
          },
          {
            title: 'Step 2, Fill in the variables',
            detail: 'For example the rupee amount, the source account and the destination account. Variables are saved separately from the script, so you can change an amount later without editing code; inside the script they appear as vars.name.',
            see: 'The script preview updates to show the values you entered.',
          },
          {
            title: 'Step 3, Edit the script if needed',
            detail: 'The editor shows the FinScript with the template’s comments. Money values use paise(rupees): paise(5000) means ₹5,000. Blocks end with end, comments start with //. Use the FinScript manual page (/finscript) for every command and example.',
            links: [{ label: 'What accounts a script sees', id: 'accounts-categories' }],
          },
          {
            title: 'Step 4, Rehearse it',
            detail: 'Press Rehearse. The sandbox runs the same script against your real account and budget names and prints the log plus the entries it would create, but writes nothing to your ledger. Fix anything unexpected and rehearse again.',
            see: 'A rehearsal result shows “would post” lines and any error message. Nothing in your balances changes.',
          },
          {
            title: 'Step 5, Pick the trigger',
            detail: 'Choose Manual (run from the button), Schedule (enter a 5-field cron expression such as 0 9 * * 1 for Mondays 9:00), Ledger event (choose which event, transaction created, updated, voided, restored or completed), or Webhook. For a webhook, the URL and secret are shown once when you save; copy the secret immediately.',
          },
          {
            title: 'Step 6, Enable it and test once',
            detail: 'Switch the automation on. Use Run now to do one real run and watch the result, then check that the entries appear in Transactions and the notification in the bell.',
            see: 'The automation card shows the last run time and result.',
          },
          {
            title: 'Step 7, Watch the run history',
            detail: 'Open an automation to see every run: when it ran, how long it took, the log output and any error. A repeated failure usually means an account was renamed or the balance was too low.',
          },
          {
            title: 'Step 8, Pause, edit or delete',
            detail: 'Pause stops triggers from running without deleting the script. Editing a script keeps the history. Delete removes the automation and, for a webhook, its URL stops working.',
          },
        ],
        after:
          'Start with one small automation and one notification, and check the run history for a week before adding more.',
      },
      mobile: {
        available: true,
        headline: 'On the phone',
        steps: [
          { title: 'Open Settings › Automations', detail: 'Review existing automations, their last run and errors.' },
          { title: 'Edit variables', detail: 'Change amounts such as a weekly savings figure; use the web app to author new scripts and see the full manual.' },
          { title: 'Run now or pause', detail: 'Open an automation on the phone to trigger a run or pause it; the run history is visible there too.' },
        ],
      },
    },
    troubleshooting: [
      { problem: 'The run fails with “Script exceeded its step budget”', fix: 'A loop never ends. Check that a for loop advances or finish with break; if you wrote a while loop, add a counter guard.' },
      { problem: '“Account not found” or similar', fix: 'The script uses an exact account or category name. Rename the account back or update the name in the script.' },
      { problem: 'A webhook run returns 401 or 404', fix: 'The webhook secret or automation id is wrong, or the automation is paused. The secret is shown only once and cannot be copied again; rotate it to get a new one.' },
      { problem: 'A webhook run returns 409', fix: 'The automation is paused. Switch it on, or wait until you are ready for it to run.' },
      { problem: 'The schedule fires at the wrong hour', fix: 'Cron fields are minute hour day-of-month month day-of-week, read in the timezone saved in your profile (Profile › Timezone). Set your timezone there, or write the expression for that zone, not for UTC.' },
      { problem: 'A transfer script says it needs a second liquid account', fix: 'It looks for two asset accounts of type Bank, Cash or Savings. Add a second bank or wallet ledger, or change the script to name your accounts directly.' },
    ],
    faq: [
      { question: 'Can FinScript call the internet or read my files?', answer: 'No. It has a fixed set of ledger and utility functions only. Accounts, budgets, goals, transactions, spending and netWorth are its data.' },
      { question: 'What is the difference between post and spend?', answer: 'post writes a full balanced entry that you describe, with positive amounts on the debit side and negative on credit. spend is a shortcut for money leaving an account into an expense category. transfer moves money between two accounts.' },
      { question: 'Can I see the full command reference?', answer: 'Yes, the FinScript manual in the app (/finscript) lists every function with examples, plus a live sandbox where you can try code against sample data.' },
      { question: 'What happens if a script partly fails?', answer: 'Entries queued by a run are written together at the end; if the run fails before that, nothing is posted and the error is kept in the run history.' },
    ],
    related: [
      { label: 'FinScript for beginners: read and write your first script', id: 'finscript-learn' },
      { label: 'FinScript reference: every object, command and field', id: 'finscript-reference' },
      { label: 'Recurring bills and salary', id: 'recurring' },
      { label: 'Savings goals', id: 'goals' },
      { label: 'Connect AI tools with MCP', id: 'mcp' },
      { label: 'Backups, export and restore', id: 'backup' },
    ],
    developer: {
      summary: 'Scripts are parsed to a tree and interpreted with step and time budgets. post queues balanced entries that are written sequentially at the end of a successful run; a failure while writing can leave earlier entries posted.',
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
      'Fynd.Money includes an assistant that can answer questions about your money and help you enter transactions, for example "how much did I spend on food last month?" or "add my electricity bill of ₹1,450 dated 12 December".',
      'It is bring-your-own-key: you connect an AI provider (such as an OpenAI-compatible service, Anthropic, Google Gemini, or a local model like Ollama) and your key is stored encrypted on your server. If you never configure one, the assistant stays off and the rest of the app works normally.',
      'When it needs to change something, it proposes an action or a draft that you approve first. It cannot silently post entries unless you explicitly switch write mode to direct.',
    ],
    example:
      'Tara snaps a fuel receipt of ₹2,300. The assistant reads the date, vendor and amount, fills a draft expense with category Fuel and asks her to confirm. She changes the category to Transport and saves. She never had to type the amount.',
    requirement: 'An account with an AI provider and its API key (or a local model endpoint). Keys you save sync AES-256-GCM encrypted across your web and mobile sessions.',
    illustration: 'ai-providers',
    facts: [
      { label: 'What it can do', value: 'Answer questions about balances, spending and budgets; search your transactions; read receipt images into drafts; suggest accounts and categories.' },
      { label: 'Providers', value: 'Google Gemini first (recommended default, gemini-3.8-flash / gemini-3.5-flash-lite), OpenRouter second (openrouter/free), NVIDIA NIM, OpenAI, Anthropic Claude, and multiple named custom OpenAI-compatible providers (Groq, DeepSeek, Together, Ollama, LM Studio, and others).' },
      { label: 'Cross-device encrypted key sync', value: 'API keys are encrypted at rest with the server’s ENCRYPTION_KEY and sync cleanly across your signed-in web and mobile devices.' },
      { label: 'Write policy & overdraft confirm', value: 'Choose read-only, propose-and-approve (default), or direct writes. If posting takes a bank/cash account below ₹0, chat pauses and lets you Confirm & Proceed.' },
      { label: 'Smart chat history & fresh context', value: 'History updates with each thread’s final state (Drafted, Posted, Needs details), offers Clear History, and opens a fresh chat automatically after a posted/drafted turn to save tokens.' },
      { label: 'Error diagnostics', value: 'Failed AI requests or image scans expose an expandable "Error details" panel with HTTP status, host, and one-tap Copy / Share error.' },
      { label: 'Local models', value: 'Ollama or LM Studio on your own computer keeps text and images on your machine; a production server refuses plain http:// local URLs unless it runs in development mode.' },
    ],
    risks: [
      'Anything you send in chat, including amounts and notes, goes to the AI provider you configured and is subject to that provider’s privacy policy and price.',
      'AI answers are estimates and can be wrong. Always check a proposed draft or action before approving it.',
      'Receipt images may contain personal details. Use a provider you trust, or keep it local with Ollama.',
      'Keep the write policy on propose-and-approve unless you have a strong reason to change it. Read-only is safest if you only want answers.',
      'Never paste another person’s private data or your bank [hidden: stored credential]s into the chat.',
    ],
    examples: [
      {
        label: 'Google Gemini key (recommended), where to get it',
        code: `1. Open https://aistudio.google.com/apikey and sign in with a Google account.
2. Choose "Create API key" (create or pick a Google Cloud project if asked).
3. Copy the key that starts with AIza... and paste it into Fynd.Money:
   AI Agent -> Configure -> Provider: Google Gemini -> API key.
4. Keep the suggested model gemini-3.8-flash (or pick gemini-3.5-flash-lite for lower cost).
   Keys have a free tier with daily limits; check Google AI Studio for your quota.`,
      },
      {
        label: 'OpenRouter, one key, free and paid models',
        code: `1. Open https://openrouter.ai/keys and sign in.
2. Choose "Create key", give it a name like "Fynd.Money", copy the key (starts with sk-or-...).
3. In Fynd.Money: AI Agent -> Configure -> Provider: OpenRouter -> paste the key.
4. Leave the model as openrouter/free or pick any listed model (free ones end in :free).`,
      },
      {
        label: 'NVIDIA NIM',
        code: `1. Open https://build.nvidia.com/settings/api-keys and sign in.
2. Choose "Generate API Key", name it and copy the key (nvapi-...).
3. In Fynd.Money: AI Agent -> Configure -> Provider: NVIDIA NIM -> paste the key.
4. Default model: nvidia/nemotron-3.5-super-vl-120b-a12b (vision-capable).`,
      },
      {
        label: 'OpenAI and Anthropic Claude',
        code: `OpenAI:    https://platform.openai.com/api-keys -> Create new secret key -> copy (sk-...) -> Provider: OpenAI.
Anthropic: https://console.anthropic.com/settings/keys -> Create Key -> copy (sk-ant-...) -> Provider: Anthropic Claude.
Add credit/billing on the provider's dashboard first; both are paid per use.`,
      },
      {
        label: 'Ollama on your own computer (fully local)',
        code: `1. Install Ollama from https://ollama.com and start it.
2. In a terminal, download a small model:  ollama pull llama3.2
3. Ollama serves an OpenAI-compatible API at http://localhost:11434/v1 (no key needed).
4. In Fynd.Money: AI Agent -> Configure -> Provider: Custom (OpenAI-compatible).
   Base URL: http://localhost:11434/v1   Model: llama3.2   API key: leave blank or "ollama".
   Note: a production server refuses plain http:// local model URLs unless backend/.env sets
   ALLOW_LOCAL_LLM=true; otherwise use a development server or put the model behind HTTPS.`,
      },
      {
        label: 'Try these questions once connected',
        code: `"How much did I spend by category last month?"
"What is my balance in HDFC Salary?"
"Show my 5 biggest expenses this year."
"Add a draft expense of 649 for Netflix dated yesterday from HDFC Salary, category Subscriptions."
"Which budget is closest to its limit?"`,
      },
    ],
    platforms: {
      web: {
        available: true,
        steps: [
          {
            title: 'Step 1, Get a provider key',
            detail: 'Create an account and key with a provider, Google Gemini (recommended, free tier), OpenRouter, NVIDIA NIM, OpenAI or Anthropic. Copy the key now; some are shown only once. The example boxes above list the exact pages and how the key looks.',
            links: [{ label: 'What a key is and where it is stored', id: 'security' }],
          },
          {
            title: 'Step 2, Open AI Agent and choose Configure',
            detail: 'Open the AI Agent page and choose Configure. Pick the provider preset from the list, or Custom (OpenAI-compatible) for Ollama, LM Studio, Groq, DeepSeek, Together and similar, and paste the API key (and base URL for a custom provider).',
          },
          {
            title: 'Step 3, Choose a model and write policy',
            detail: 'Pick a suggested model or type a model name. Keep writes on propose-and-approve (default) so every change needs your click. Read-only is best if you only want answers; direct writes post without approval and should be rare.',
            see: 'Save. The AI Agent tab now opens a chat box instead of the setup page.',
          },
          {
            title: 'Step 4, Ask a question',
            detail: 'Try "What did I spend by category last month?" The answer appears with the tool calls it used (which data it read). Follow-up questions keep the context of the conversation.',
          },
          {
            title: 'Step 5, Read a receipt into a draft',
            detail: 'Upload or drag a receipt photo into the chat and ask it to read the receipt. It proposes a draft expense with amount, date, vendor and a suggested category.',
          },
          {
            title: 'Step 6, Approve proposals',
            detail: 'When the assistant suggests a transaction or change, a card appears in the chat. Check the amount, ledger, category and date, then click Approve, or Edit to change it first. Nothing is posted until you approve.',
            links: [{ label: 'Where drafts wait and how to post them', id: 'drafts-trash' }],
          },
          {
            title: 'Step 7, Manage conversations and keys',
            detail: 'Chat history is listed at the side; open or delete a conversation. Return to Configure to change model, write policy, or replace the key. If you use local Ollama, see the note in the examples about http:// on a production server.',
          },
        ],
        after:
          'Without an AI provider the rest of Fynd.Money works exactly the same. The assistant is optional at every step.',
      },
      mobile: {
        available: true,
        steps: [
          { title: 'Configure a provider', detail: 'Open Settings › AI in the phone app and add a provider just as on the web (including multiple named custom OpenAI-compatible endpoints).' },
          { title: 'Open the AI tab', detail: 'Chat with the assistant, including from a receipt photo. Use the camera icon to capture a bill.' },
          { title: 'Share receipts with live status', detail: 'On Android, Share to Fynd.Money drafts receipts in the background with a silent in-place progress notification (toggleable in Settings › Notifications). Failed turns include expandable Error details and Copy / Share error.' },
        ],
      },
    },
    troubleshooting: [
      { problem: 'The assistant says no provider is configured', fix: 'Open the AI configuration and add a provider key or a local URL. On a production server, plain http:// addresses for local models are refused unless backend/.env sets ALLOW_LOCAL_LLM=true.' },
      { problem: 'Requests fail with 401 or 429', fix: '401 usually means a wrong key; 429 means the provider’s rate or credit limit was reached. Check the provider dashboard.' },
      { problem: 'The model is not found (404)', fix: 'The model name is not available with your key or provider. Pick one from the suggested list, or copy the exact model id from the provider’s page.' },
      { problem: 'Ollama connection refused', fix: 'Make sure Ollama is running and listening on the base URL you entered (default http://localhost:11434/v1). On a hosted server localhost is the server itself, not your laptop.' },
      { problem: 'A receipt is not recognised', fix: 'Use a clearer, flatter photo with the total visible, or type the transaction yourself.' },
    ],
    faq: [
      { question: 'Is the assistant free?', answer: 'Fynd.Money charges nothing for it. Providers may charge per request; Gemini has a free tier, OpenRouter has :free models, and Ollama runs locally at no cost. Check your provider’s limits.' },
      { question: 'Which provider should I pick first?', answer: 'Google Gemini with a free AI Studio key is the recommended default: fast and able to read receipt images. OpenRouter is a good second if you want one key for many models.' },
      { question: 'Does the assistant see my whole ledger?', answer: 'It only reads what a question needs, through the same tool functions the app uses, and only for your account. It never sees other users’ data. Chat contents do go to the provider you chose.' },
      { question: 'Can I use it without internet?', answer: 'Yes, with a local model (Ollama or LM Studio) on a computer that can reach the model server. A phone or a hosted server needs the model to be reachable at a URL.' },
    ],
    related: [
      { label: 'Connect AI tools with MCP', id: 'mcp' },
      { label: 'Drafts, Trash and undo', id: 'drafts-trash' },
      { label: 'Receipts and attachments', id: 'receipts' },
      { label: 'Security and privacy', id: 'security' },
    ],
    developer: {
      endpoints: ['GET /api/ai/settings', 'GET /api/ai/providers', 'POST /api/ai/agent', 'POST /api/ai/agent/stream', 'POST /api/ai/parse-notifications'],
      files: ['backend/src/routes/ai.ts', 'backend/src/services/llm-providers.ts', 'frontend/src/components/AiAgentTab.tsx', 'frontend/src/hooks/useAiAgent.ts'],
    },
    keywords: ['ai', 'assistant', 'chat', 'receipt', 'provider', 'openai', 'gemini', 'ollama', 'key', 'openrouter', 'nvidia', 'anthropic'],
  },
  {
    id: 'mcp',
    title: 'MCP server: connect Claude, Cursor, ChatGPT, Muse and others',
    group: 'Automate and AI',
    eyebrow: 'Use your books from an AI tool you already have',
    intro: [
      'MCP (Model Context Protocol) is a standard way for AI applications to use tools. Fynd.Money runs an MCP server at /mcp so an assistant you already use, Claude Desktop, Claude Code, Cursor, ChatGPT connectors, or Muse, can look up your accounts and transactions, and create drafts, through a safe, permissioned connection.',
      'You create a named access key in Settings › Connect AI. Fynd.Money then shows ready-made configuration for Claude Desktop and a command for Claude Code. Each key has its own scopes, write mode, which tool packs it can see, which accounts it may touch and an expiry date. You can revoke it at any time.',
      'The server speaks streamable HTTP. ChatGPT connectors use OAuth 2.1 sign-in; other clients normally use a Bearer token in the Authorization header.',
      'Before connecting any client, know the one rule: give each client its own key, start with read-only or Draft mode, and never share a token between people or apps. The risks section below explains why.',
    ],
    example:
      'Ananya creates a key called "Claude desktop", read-only, for her salary account only, expiring in 90 days. She pastes the JSON into Claude Desktop’s config file, restarts it, and asks: "How much did I spend on food in November?" Claude calls Fynd.Money’s search and report tools and answers with her real numbers. If she later wants it to prepare entries, she switches a second key to Draft mode; Claude’s proposed entries appear in Fynd.Money as drafts for her to post.',
    requirement: 'A signed-in Fynd.Money account. Creating or widening a key verifies with your password (with Show Password toggle) or a 6-digit email code (step-up), and the key is shown only once.',
    illustration: 'mcp-compact',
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
        label: 'Claude Desktop: where the settings file lives',
        code: `macOS:   ~/Library/Application Support/Claude/claude_desktop_config.json
Windows: %APPDATA%\\Claude\\claude_desktop_config.json
Linux:   ~/.config/Claude/claude_desktop_config.json
Edit the file in any text editor, paste the JSON above (merge "fynd" into an existing
"mcpServers" object if you already have one), save, then fully quit Claude Desktop
(not just close the window) and reopen it.`,
      },
      {
        label: 'Claude Code (terminal)',
        code: `claude mcp add --transport http fynd https://fynd.money/mcp --header "Authorization: Bearer PASTE_YOUR_TOKEN_HERE"`,
      },
      {
        label: 'Cursor (.cursor/mcp.json in the project, or Settings › MCP)',
        code: `{
  "mcpServers": {
    "fynd": {
      "url": "https://fynd.money/mcp",
      "headers": {
        "Authorization": "Bearer PASTE_YOUR_TOKEN_HERE"
      }
    }
  }
}`,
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
      {
        label: 'Muse AI (Meta), connector details',
        code: `Server URL: https://fynd.money/mcp   (on your own server: https://YOUR-DOMAIN/mcp)
Transport: streamable HTTP with OAuth 2.1
Where: in a Muse chat, ask Muse to add a custom connector (Settings -> Connectors
       lists built-in connectors; custom ones are added from chat, not a form).
Note: OAuth sign-in creates its own token from the consent scopes and write mode. It does not use a manually created key, so that key's packs, account limits and expiry do not govern the Muse connection.`,
      },
      {
        label: 'Prompts to try after connecting',
        code: `"How much did I spend on food in November, by account?"
"List the 5 largest transactions this month."
"Draft an expense of ₹1,200 for electricity on 12 December from HDFC Salary, category Utilities. Do not post it."
"Muse: every evening at 8 pm, summarise today's spending from Fynd.Money and flag anything unusual."
"Muse: when I forward a payment email, create a draft expense in Fynd.Money and ask me before posting."`,
      },
    ],
    risks: [
      'A key with write access lets an AI client act on your ledger. Start with read-only, or Draft mode so nothing posts without your approval. Direct mode is the most powerful and should be rare and short-lived.',
      'Treat the token like a [hidden: stored credential]. Anyone who copies it can read (or write) whatever the key allows until you revoke it. Do not put it in a shared chat, screenshot, repository or support ticket.',
      'If a client reads untrusted text (an email, a web page, a receipt) that contains instructions, it could be tricked into calling tools. That is prompt injection: the server-side guardrails still apply, but you are the final check. Review drafts and keep an eye on the audit log.',
      'Limit the key to the account(s) you want the client to see, choose the narrowest scopes (read, optionally write:transactions) and a short expiry. Default expiry is 90 days; maximum is 365, or never.',
      'Revoke a key immediately if a device or app is lost. Revocation takes effect on the next tool call.',
      'The MCP audit log is on by default in Connect AI settings. Turning it off stops read-tool audit rows; write-tool intent auditing always stays on.',
      '24/7 cloud assistants (such as Muse) keep running when your phone is off: give them a Draft-mode key, never Direct, so a mistake or a bad email cannot complete transactions without your approval, though some non-posting writes are still possible.',
      'For a cloud assistant to reach Fynd.Money, the URL must be public HTTPS. On a self-hosted server that means a real domain and certificate (PUBLIC_URL), not a local address or a temporary tunnel.',
    ],
    facts: [
      { label: 'Endpoint', value: 'https://fynd.money/mcp (on your own server: https://your-domain/mcp). Both the MCP URL and the setup snippets are shown in Settings › Connect AI.' },
      { label: 'Authentication', value: 'OAuth 2.1 for connectors such as ChatGPT and Muse, or a personal Bearer token created in Settings › Connect AI.' },
      { label: '165 tools', value: 'The server exposes 165 tools across accounts, transactions, budgets, goals, recurring, splits, imports, investments, debts, tax, reports, analytics, automations and more.' },
      { label: 'Tool modes', value: 'Compact mode (recommended) exposes 16 core tools plus find_tools and call_tool (~2.5K tokens) so every feature stays reachable while saving ~90% of input tokens; Full mode lists every allowed tool up front.' },
      { label: 'Scopes', value: 'read and write:transactions. A key can be restricted to any of 14 feature packs (leave empty to allow all packs) and an account allow-list of up to 50 accounts.' },
      { label: 'Write modes', value: 'Draft prevents completing transactions and denies many direct-change tools, but some non-posting writes are still allowed, such as creating accounts or categories. Direct allows posting entries. Changing scopes, switching to Direct or widening the account list requires step-up verification again.' },
      { label: 'Token rules', value: 'Shown once at creation, stored only as a hash. Default expiry 90 days, up to 365 or never; last-used time is visible.' },
      { label: 'Audit log', value: 'On by default. Turning it off stops read-tool rows; write-tool intent auditing always stays on.' },
      { label: 'Clients', value: 'Setup snippets are provided for Claude Desktop and Claude Code, OAuth connectors such as ChatGPT and Muse, and any client that speaks streamable HTTP MCP with a Bearer token.' },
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
        headline: 'Step 1, create the key (same for every client)',
        steps: [
          {
            title: 'Open Settings › Connect AI',
            detail: 'Sign in on the web and open Settings, then the Connect AI tab. This is where every access key and the MCP setup snippets live. Choose Create access key.',
          },
          {
            title: 'Describe and limit it',
            detail: 'Give it a name you will recognise for that client (for example "Claude desktop", "Cursor work laptop", "Muse 24/7"). Pick scopes: read for questions only, add write:transactions only if the client should create drafts. Pick write mode Draft (nothing posts without your approval) or Direct. Keep Compact mode unless a client has trouble finding a tool. Optionally tick the feature packs it may use, limit it to chosen accounts (up to 50) and set expiry (default 90 days, up to 365 or never).',
            links: [{ label: 'What accounts the key can see', id: 'accounts-categories' }],
          },
          {
            title: 'Verify with the email code',
            detail: 'Enter the 6-digit code sent to your inbox (step-up verification). Widening scopes, switching to Direct or changing the account list later asks for a fresh code.',
          },
          {
            title: 'Copy the configuration',
            detail: 'The setup box shows the Claude Desktop JSON, the Claude Code command and a generic URL + header for any client. Copy the token right now, it will not be displayed again; only a short prefix is kept for you to recognise it.',
          },
          {
            title: 'Connect the client',
            detail: 'Use the client-specific steps below for Claude Desktop, Claude Code, Cursor, ChatGPT or Muse. Start with a read-only question to prove it works, then add drafts if you want.',
          },
          {
            title: 'Check access and audit',
            detail: 'The key list shows last used time; switch audit logging on or off and revoke keys with the Revoke button. Revocation takes effect on the next tool call. Rotate a webhook or token if you suspect it leaked.',
          },
        ],
      },
      mobile: {
        available: true,
        headline: 'On the phone (cloud mode)',
        steps: [
          { title: 'Open Settings › Connect AI', detail: 'Manage existing keys, edit permissions, switch Compact/Full mode, pick feature packs, limit accounts, or set Never expires.' },
          { title: 'Create a key with step-up verification', detail: 'Verify with your [hidden: stored credential] or 6-digit email code to issue a new token right on the phone, then share or copy the setup snippet.' },
        ],
        after: 'On-device local mode has no server MCP endpoint; switch to or sign in with a cloud/self-hosted account to connect external AI clients.',
      },
    },
    setupHeading: 'Step 1, create the key in Connect AI',
    setupSections: [
      {
        title: 'Claude Desktop (macOS, Windows, Linux)',
        steps: [
          'Copy the JSON from Settings › Connect AI (it already contains your URL and token).',
          'Open the settings file in a text editor: macOS ~/Library/Application Support/Claude/claude_desktop_config.json, Windows %APPDATA%\\Claude\\claude_desktop_config.json, Linux ~/.config/Claude/claude_desktop_config.json. If the folder is missing, create the file.',
          'Paste the JSON. If the file already has other servers, add the "fynd" entry inside the existing "mcpServers" object, do not create a second "mcpServers" key.',
          'Save the file, then fully quit Claude Desktop (from the menu: Quit, not only closing the window) and open it again.',
          'In a new chat, the tools appear under the tools/connectors icon. Ask "How much did I spend on food last month?" to test.',
          'If it fails, check the JSON is valid (no trailing commas, straight quotes) and has "type": "http".',
        ],
      },
      {
        title: 'Claude Code (terminal)',
        steps: [
          'Open a terminal on the computer where Claude Code is installed.',
          'Run the command shown in the setup box (the one-line claude mcp add --transport http …). It saves the server for your projects.',
          'Start Claude Code and run /mcp to confirm "fynd" is connected and shows its tools.',
          'Ask a question about your spending to test it, for example "Use fynd to show my top 5 expenses this month."',
          'To remove it later: claude mcp remove fynd (or revoke the key in Fynd.Money).',
        ],
      },
      {
        title: 'Cursor (editor)',
        steps: [
          'Open Cursor, go to Settings › MCP (or open the file .cursor/mcp.json in your project folder).',
          'Add the "fynd" server with the URL https://fynd.money/mcp and the header Authorization: Bearer YOUR_TOKEN, the block in the examples above is ready to paste.',
          'Save the file. Cursor restarts the MCP servers and shows "fynd" in the list (green when connected).',
          'In Cursor chat (Agent mode), ask it to use the fynd tools: "Use fynd to show my budget progress this month."',
          'If your team shares the project file, keep the token out of it, put the config in your user-level MCP settings instead, since a committed file is visible to others.',
        ],
      },
      {
        title: 'ChatGPT (custom connector with OAuth)',
        steps: [
          'In ChatGPT, open Settings › Apps & Connectors (or Connectors) and turn on Developer mode if your plan requires it.',
          'Choose Create connector (or Add custom connector), name it "Fynd.Money" and paste the connector URL from the setup box, https://fynd.money/mcp, or your own server’s HTTPS URL.',
          'Choose OAuth authentication when asked. ChatGPT opens a Fynd.Money sign-in window: sign in and approve the connection.',
          'Back in a chat, enable the connector for that conversation and ask "How much did I spend on food last month?"',
          'If registration fails, check that the domain you gave is the one clients reach (PUBLIC_URL on your server) and that it is HTTPS. Behind a reverse proxy, create Advanced OAuth client credentials in Connect AI and use those.',
        ],
      },
      {
        title: 'Muse AI (Meta), always-on assistant, step by step',
        intro: 'Muse is Meta’s always-on cloud assistant. Because it runs in Meta’s cloud around the clock, it connects over the public internet and keeps working while your phone is off. That makes Fynd.Money’s Draft mode and key limits especially important.',
        steps: [
          'Make sure your Fynd.Money address is public and HTTPS, https://fynd.money/mcp for the hosted service, or your own domain on a self-hosted server (set PUBLIC_URL and a valid certificate).',
          'Connect Muse by OAuth and choose read-only scopes, or add write:transactions with Draft write mode if you want Muse to prepare drafts. OAuth creates its own token from those consent choices; the feature packs, account limits and expiry of a manually created key do not apply to the OAuth connection.',
          'Verify with the email code and copy the server URL. Do not paste the token into a chat message, if Muse asks for a credential, use its secure credential/connector prompt so it is stored as a secret.',
          'Open a new chat in Muse and ask it to add a custom connector. Custom connectors are added from chat, not from the Settings › Connectors list (that list holds built-in connectors such as Gmail or Calendar). Send: "Add a custom connector named Fynd.Money. URL: https://fynd.money/mcp (Streamable HTTP). Sign-in: OAuth 2.1, no API key. Use your built-in connector feature if you have one, so the sign-in runs on your servers; otherwise add it yourself as a custom connector."',
          'Follow the steps Muse shows you. Muse may ask for the server address again or check its API information; it stores any secret in its Secure Credentials Store. Meta does not review custom connectors, so read what it asks for before you approve.',
          'Complete the sign-in: open the link or button Muse shows and approve OAuth 2.1 by signing in to Fynd.Money, or provide the key in Muse’s secure credential prompt if it asks. Never paste the token into the chat message. If Fynd.Money shows a pending approval for the connection, approve it.',
          'Test with a read-only question first: "Using Fynd.Money, how much did I spend on food last month?" Confirm the answer and check the audit log in Connect AI.',
          'Once read access works, ask Muse to create a draft: "Draft an expense of ₹1,200 for electricity on 12 December from HDFC Salary, category Utilities. Do not post it." Confirm the draft appears in Fynd.Money → Transactions → Drafts and post it yourself.',
          'Set up any routines inside Muse, for example: "Every evening at 8 pm, summarise today’s Fynd.Money spending and flag anything unusual" or "When a bank payment email arrives, create a draft expense in Fynd.Money and ask me before posting." Muse does the scheduling; Fynd.Money only accepts the tool calls the key allows.',
          'Review weekly: open the audit log in Connect AI to see which tools Muse called, check drafts it created, and revoke the connection if anything looks wrong or you stop using Muse.',
        ],
        after: 'Muse’s menus and connector names change between app versions and rollout regions, and its sign-in can fail partway through. If a step differs or the sign-in gets stuck, the URL and key rules are the same: public HTTPS /mcp, OAuth with read-only or Draft-mode consent, and audit on.',
      },
      {
        title: 'Other clients (generic MCP over HTTP)',
        steps: [
          'Choose "custom MCP server" or equivalent in the client.',
          'Transport: streamable HTTP. URL: https://fynd.money/mcp (or your server).',
          'Add the header Authorization: Bearer YOUR_TOKEN. Some clients ask for it as an API key header instead.',
          'If the client supports OAuth only, create Advanced OAuth client credentials in Connect AI and use those.',
          'Any 401 means the token, expiry or header is wrong, create a new key and paste the full snippet again.',
        ],
      },
    ],
    troubleshooting: [
      { problem: 'The client reports 401 Unauthorized', fix: 'The token is wrong, expired or revoked, or the header is missing the word Bearer. Create a new key and paste the full snippet again.' },
      { problem: 'A write tool is refused', fix: 'The key is read-only or in Draft mode while the call tried to post. Draft creations should be approved in Fynd.Money; switch mode only if you intend to.' },
      { problem: 'ChatGPT fails to register the connector', fix: 'Use the OAuth URL from the setup box and check that your PUBLIC_URL matches the address clients reach. Behind a reverse proxy, use the Advanced OAuth client credentials shown in Connect AI.' },
      { problem: 'Claude Desktop cannot connect', fix: 'Check the JSON has the "type": "http" field and is valid JSON, then fully quit and reopen the app. Test the same URL in Claude Code to narrow it down.' },
      { problem: 'Muse cannot reach the server', fix: 'Muse connects from the internet, so the URL must be public HTTPS, localhost, 192.168.x.x or a temporary tunnel will not work reliably. Check PUBLIC_URL and the certificate, then test the same URL in Claude Code.' },
      { problem: 'Muse created something I did not want', fix: 'If the key is in Draft mode it cannot have completed a transaction, but check Drafts and the audit log, since some non-posting writes are allowed. If it is Direct, switch it back to Draft and check the audit log for what was called.' },
      { problem: 'A client sees fewer tools than another', fix: 'Check Compact vs Full mode and the feature packs ticked on that key. Compact mode exposes 16 core tools plus find_tools and call_tool, which can still reach the rest.' },
    ],
    faq: [
      { question: 'Is my token shown again if I lose it?', answer: 'No. Only a short prefix is kept for display. Revoke that key and create a new one.' },
      { question: 'What is a tool pack?', answer: 'A group of related tools (for example Budgets). Restricting a key to packs keeps the tool list small and limits what that client can reach.' },
      { question: 'Which MCP clients work?', answer: 'Any client that supports streamable HTTP MCP with a Bearer header, plus OAuth-capable connectors such as ChatGPT and Muse. The setup box gives Claude Desktop and Claude Code formats and a generic fallback.' },
      { question: 'Should I give one key to Claude and Muse?', answer: 'No. One key per app or device, so you can revoke one without breaking the other and the audit log shows which app did what.' },
      { question: 'Can an AI client post transactions without me?', answer: 'Only if that key is in Direct mode with write:transactions. In Draft mode it cannot complete transactions, so nothing reaches your balances until you post drafts; some non-posting writes such as new accounts or categories are still allowed. Read-only keys can never change anything.' },
    ],
    related: [
      { label: 'The built-in AI assistant', id: 'ai-assistant' },
      { label: 'Drafts, Trash and undo', id: 'drafts-trash' },
      { label: 'Security and privacy', id: 'security' },
      { label: 'Run Fynd.Money yourself', id: 'self-hosting' },
    ],
    developer: {
      summary: 'The MCP server validates the token or OAuth access token on every call and enforces scopes, tool packs, account allow-list and write mode per tool.',
      endpoints: ['GET /api/mcp/setup', 'GET /api/mcp/tokens', 'POST /api/mcp/tokens', 'PATCH /api/mcp/tokens/:id', 'DELETE /api/mcp/tokens/:id', 'GET /api/mcp/settings', 'PATCH /api/mcp/settings', 'GET /api/mcp/audit', 'POST /api/mcp/oauth-clients', 'POST /mcp'],
      files: ['backend/src/routes/mcp.ts', 'backend/src/mcp/server.ts', 'backend/src/mcp/tool-packs.ts', 'frontend/src/components/ConnectAiTab.tsx'],
      notes: ['Write tools are audited through an intent row written before the change; if it cannot be written the write is denied (fail closed).', 'Idempotency keys prevent a retried tool call from duplicating a transaction.'],
    },
    keywords: ['mcp', 'claude', 'cursor', 'chatgpt', 'muse', 'token', 'access key', 'connect ai', 'oauth', 'tool packs', 'audit'],
  },
  {
    id: 'notifications',
    title: 'Notifications, reminders and background jobs',
    group: 'Automate and AI',
    eyebrow: 'Nudges that help, not nag',
    intro: [
      'Fynd.Money tells you about things that need attention: a budget reaching its limit, a recurring bill due, a goal milestone, an automation’s notification, or a security change on your account. Notifications appear in the bell icon on the web and as push messages in the phone app when you allow them.',
      'If you run your own server with email settings, Fynd.Money can also send email for account verification, [hidden: stored credential] resets, budget alerts and a daily digest of upcoming bills.',
      'A few small background jobs keep things fresh without you opening the app: daily price updates for investments, daily net worth snapshots, budget alert checks and recurring rule processing.',
    ],
    example:
      'On the 1st, Fynd.Money posts Kiran’s rent as recurring and sends a reminder. When his Food budget passes 80% on the 22nd, an in-app notification and a push message arrive. On the phone, a bank SMS about a debit is picked up by notification capture and offered as a draft expense.',
    facts: [
      { label: 'In-app inbox', value: 'Every alert appears in the bell with an unread count; mark read or open the related item.' },
      { label: 'Push (phone)', value: 'Budget alerts, bill reminders and automation notifications can arrive as Android/iPhone push messages. Permission is asked when you first enable them.' },
      { label: 'Email', value: 'Verification, [hidden: stored credential] reset and (when SMTP is configured) budget alerts and digests.' },
      { label: 'Reminders', value: 'A daily reminder time can be set on the phone to record the day’s spending.' },
      { label: 'Background jobs', value: 'Price refresh, net worth snapshot, budget alerts and recurring rules run on the server’s schedule.' },
      { label: 'Quiet by design', value: 'Automation notify() is capped at 20 per run, and every notification type can be tuned off where it is noisy.' },
    ],
    platforms: {
      web: {
        available: true,
        steps: [
          { title: 'Step 1, Open the bell', detail: 'The top bar shows unread notifications. Click one to go to the budget, bill or transaction it is about; mark all read to clear the count.' },
          { title: 'Step 2, Set budget alerts', detail: 'Each budget has its own alert percentage (default 80%). The in-app notification and (on the phone) push arrive when it is crossed.' },
          { title: 'Step 3, Email alerts', detail: 'Budget alerts by email require SMTP settings on the server (SMTP_HOST, SMTP_USER, SMTP_PASS), see Run Fynd.Money yourself. On the hosted service, verification and reset emails already work.' },
          { title: 'Step 4, Review background jobs', detail: 'Price refresh for investments, the daily net worth snapshot, budget alert checks and recurring processing run on the server’s schedule. Nothing needs to be opened for them to run.' },
        ],
      },
      mobile: {
        available: true,
        steps: [
          { title: 'Step 1, Allow notifications', detail: 'When the app asks, allow notifications so reminders, budget alerts and automation messages can arrive. On Android you can also allow notification access for reading payment messages (separate permission, in the next section).' },
          { title: 'Step 2, Set a daily reminder', detail: 'In Settings › Notifications choose a time; the app reminds you to record the day’s spending. Turn the toggle off to stop it.' },
          { title: 'Step 3, Share progress notifications (Android)', detail: 'Settings › Notifications has a toggle for the silent live progress notification shown while a shared receipt or payment is being drafted. Turn it off if you do not want it.' },
        ],
      },
    },
    troubleshooting: [
      { problem: 'No push notification arrived', fix: 'Check notification permission for Fynd.Money in the phone’s system settings, and that battery-saving mode is not blocking background delivery.' },
      { problem: 'Budget alert emails are not sent', fix: 'Email budget alerts need SMTP settings on the server. On the hosted website they also depend on your account email being verified.' },
      { problem: 'A recurring bill reminder is missing', fix: 'Check the rule is active and its next date is set. Paused rules do not alert.' },
    ],
    faq: [
      { question: 'Can I turn off an alert type I do not want?', answer: 'Yes, each reminder/notification type has a toggle in Settings › Notifications (phone) and budget alerts can be tuned per budget by its percentage.' },
      { question: 'Do background jobs run when the app is closed?', answer: 'On a hosted or self-hosted server yes: the server runs them on schedule. In on-device mode only manual actions happen while the app is closed.' },
    ],
    related: [
      { label: 'Budgets', id: 'budgets' },
      { label: 'Recurring rules', id: 'recurring' },
      { label: 'Run Fynd.Money yourself', id: 'self-hosting' },
      { label: 'The Fynd.Money phone app', id: 'mobile' },
    ],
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
      'The Fynd.Money app for Android and iPhone is built with React Native (Expo). The default bottom tabs are Home, Activity, Plan, Wealth and Hub (and you can also show Invest or Debts in the bottom bar or open every tool from the Hub sidebar) backed by the same books and data as the website when you sign in.',
      'It adds things a phone is good at: reading bank and payment notifications to suggest drafts, sharing a payment confirmation from another app into Fynd.Money, a Quick Entry action and home-screen widget, receipt photos, fingerprint or face lock, and a daily reminder.',
      'There is also an on-device mode. Choose it if you want your ledger to live only on the phone in an encrypted SQLCipher database, with no server account needed. You can import a CSV of accounts and later move the ledger into a server account if you decide to sync.',
    ],
    example:
      'After paying a cab, Rohan shares the payment confirmation from the ride app to Fynd.Money. It opens the add-transaction form pre-filled with the amount and the payee’s name. He picks Transport and saves, about five seconds, no typing.',
    illustration: 'mobile-hub',
    facts: [
      { label: 'Get the app (Google Play & APK)', value: 'Download on Google Play (https://play.google.com/store/apps/details?id=money.fynd.app) or grab direct APK builds from GitHub Releases for optional Notification Capture.' },
      { label: 'Hub sidebar & SVG profile avatars', value: 'The Hub tab features a curved 4-corner gradient Profile Card (pick from 8 custom SVG avatars), a collapsible left sidebar rail (Daily, Wealth, Reports, AI, More, Settings), and zero duplicate Wealth tiles.' },
      { label: 'Cloud sync vs on-device', value: 'Cloud sync keeps your data on the server with multi-device push tokens. On-device mode stores everything in an encrypted SQLCipher database with inline ledger creation on empty pickers.' },
      { label: 'Notification capture (Android APK)', value: 'Payment and bank notifications can be read locally (with a "Show system apps" live filter and OTP/PIN/promo filtering) to suggest draft transactions. iPhone and Play-safe builds omit this listener.' },
      { label: 'Share to Fynd.Money (Android)', value: 'Share text or a screenshot from another app to draft in the background, with optional notes, quick tags, and a silent live progress notification that disappears automatically once drafted.' },
      { label: 'Widget and Quick Entry', value: 'Android home-screen widgets and quick shortcuts open the add form or list immediately.' },
      { label: 'App lock', value: 'Turn on fingerprint or face unlock. If biometrics fail or are unavailable, the app stays locked and asks for your [hidden: stored credential].' },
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
          {
            title: 'Step 1, Install and choose how to store your books',
            detail: 'Open the app. Choose Create account or Sign in for cloud sync (the same account as the website), or Use on-device to keep a private ledger only on this phone. You can move an on-device ledger into a server account later.',
          },
          {
            title: 'Step 2, Allow notifications (optional)',
            detail: 'Allow notifications so reminders and alerts arrive. On Android, Settings › Notification capture lets you choose which bank and payment apps may be read to suggest draft transactions. Each capture is a draft you confirm; the reading happens on the phone.',
          },
          {
            title: 'Step 3, Turn on Share to Fynd.Money (Android)',
            detail: 'When you share a payment screen or text from another app, choose Fynd.Money in the share sheet. It opens or drafts the expense with the amount and payee filled in. Optional quick tags and notes can be added before saving.',
          },
          {
            title: 'Step 4, Add the widget or Quick Entry',
            detail: 'Long-press the home screen to add the Fynd.Money widget (recent spending + add button), or use the app shortcut for Quick Entry to open the add form directly.',
          },
          {
            title: 'Step 5, Record by camera or share',
            detail: 'Use the + button, Quick Entry, share from another app, or attach a receipt photo to a transaction. With an AI provider configured you can also have a receipt read into a draft.',
            links: [
              { label: 'Recording transactions', id: 'transactions' },
              { label: 'Receipts and attachments', id: 'receipts' },
            ],
          },
          {
            title: 'Step 6, Turn on app lock and a daily reminder',
            detail: 'In Settings enable fingerprint or face unlock, and choose a daily reminder time in Settings › Notifications.',
          },
        ],
        after: 'Pull to refresh lists. Sign out from Settings if you change phones; for on-device mode, export a backup first because the data lives only on the old phone.',
      },
    },
    troubleshooting: [
      { problem: 'Bank notifications are not being read', fix: 'Notification access permission may not be granted, or the bank app is on the ignore list. Check the notification capture settings on the phone.' },
      { problem: 'I forgot the app lock and biometrics fail', fix: 'The app stays locked by design. Sign out and sign in with your [hidden: stored credential] after verifying your identity.' },
      { problem: 'On-device data is missing after reinstalling', fix: 'On-device data lives only on that installation. Reinstall erases it; export a backup before removing the app.' },
      { problem: 'Shared payment does not open Fynd.Money', fix: 'On Android, make sure Fynd.Money appears in the share sheet (it registers the share target after first launch). iPhone apps cannot receive arbitrary share targets the same way; use the + button or the receipt camera.' },
    ],
    faq: [
      { question: 'Does the phone app need internet?', answer: 'Cloud sync needs a connection to read and save; recent data is cached for viewing. On-device mode works fully offline.' },
      { question: 'If I record on the phone, does it show on the website?', answer: 'Yes in cloud mode, both read the same server account. On-device ledgers stay on the phone until you move them to an account.' },
      { question: 'Can I use both on-device and cloud at once?', answer: 'Yes, you can use on-device while signed out and sign in to a cloud account separately; the app offers to move an on-device ledger into a signed-in account when you want them together.' },
    ],
    related: [
      { label: 'Notifications and reminders', id: 'notifications' },
      { label: 'Receipts and attachments', id: 'receipts' },
      { label: 'Backups, export and restore', id: 'backup' },
      { label: 'Security and privacy', id: 'security' },
    ],
    developer: {
      files: ['mobile/app/(tabs)/', 'mobile/app/connect-ai.tsx', 'mobile/src/services/notificationFilter.ts', 'mobile/src/services/shareStatusNotifications.ts', 'mobile/src/components/BiometricLock.tsx', 'mobile/src/services/local/store.ts', 'mobile/plugins/withAndroidNotificationListener.js'],
      notes: ['On-device mode uses SQLCipher for the local database. The app excludes its own package names from notification capture.'],
    },
    keywords: ['mobile', 'phone', 'android', 'iphone', 'expo', 'widget', 'share', 'notification capture', 'on-device', 'offline', 'sqlcipher', 'biometric'],
  },
];
