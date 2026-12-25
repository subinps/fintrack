import { Fragment, type ReactNode } from 'react';

type TermRule = {
  pattern: RegExp;
  id: string;
};

const RULES: TermRule[] = [
  { pattern: /\bdouble[- ]entr(?:y|ies)\b/i, id: 'what-is-fynd-money' },
  { pattern: /\bjournal entr(?:y|ies)\b/i, id: 'what-is-fynd-money' },
  { pattern: /\bchart of accounts\b/i, id: 'accounts-categories' },
  { pattern: /\bledger accounts?\b/i, id: 'accounts-categories' },
  { pattern: /\bopening balances?\b/i, id: 'accounts-categories' },
  { pattern: /\bbank accounts?\b/i, id: 'accounts-categories' },
  { pattern: /\bcash wallets?\b/i, id: 'accounts-categories' },
  { pattern: /\b(?:expense|income|asset|liability|savings) (?:accounts?|ledgers?)\b/i, id: 'accounts-categories' },
  { pattern: /\bsub-?categor(?:y|ies)\b/i, id: 'accounts-categories' },
  { pattern: /\bcategor(?:y|ies)\b/i, id: 'accounts-categories' },
  { pattern: /\bledgers?\b/i, id: 'accounts-categories' },
  { pattern: /\btrial balances?\b/i, id: 'reports' },
  { pattern: /\bbalance sheets?\b/i, id: 'reports' },
  { pattern: /\bcash flows?\b/i, id: 'reports' },
  { pattern: /\bnet worth\b/i, id: 'networth' },
  { pattern: /\bstatement imports?\b/i, id: 'imports' },
  { pattern: /\breconcil(?:e|ed|es|ing|iation)\b/i, id: 'reconciliation' },
  { pattern: /\bbudget plans?\b/i, id: 'budget-plans' },
  { pattern: /\bsafe to spend\b/i, id: 'budgets' },
  { pattern: /\brollovers?\b/i, id: 'budgets' },
  { pattern: /\bbudgets?\b/i, id: 'budgets' },
  { pattern: /\bgoals?\b/i, id: 'goals' },
  { pattern: /\brecurring\b/i, id: 'recurring' },
  { pattern: /\bforecasts?\b/i, id: 'recurring' },
  { pattern: /\bsplit groups?\b/i, id: 'splits' },
  { pattern: /\bbill splits?\b/i, id: 'splits' },
  { pattern: /\bsplit (?:a )?bills?\b/i, id: 'splits' },
  { pattern: /\bsettlements?\b/i, id: 'splits' },
  { pattern: /\bholdings?\b/i, id: 'investments' },
  { pattern: /\bportfolios?\b/i, id: 'investments' },
  { pattern: /\btrades?\b/i, id: 'investments' },
  { pattern: /\binvestments?\b/i, id: 'investments' },
  { pattern: /\bstock splits?\b/i, id: 'investments' },
  { pattern: /\bcredit cards?\b/i, id: 'debts' },
  { pattern: /\bEMIs?\b/i, id: 'debts' },
  { pattern: /\bloans?\b/i, id: 'debts' },
  { pattern: /\bdebts?\b/i, id: 'debts' },
  { pattern: /\btax regimes?\b/i, id: 'tax' },
  { pattern: /\bcapital gains?\b/i, id: 'tax' },
  { pattern: /\bTDS\b/i, id: 'tax' },
  { pattern: /\btax(?:es)?\b/i, id: 'tax' },
  { pattern: /\bFinScript\b/i, id: 'automations' },
  { pattern: /\bautomation(?:s)?\b/i, id: 'automations' },
  { pattern: /\bAI assistants?\b/i, id: 'ai-assistant' },
  { pattern: /\bAI providers?\b/i, id: 'ai-assistant' },
  { pattern: /\bAI chats?\b/i, id: 'ai-assistant' },
  { pattern: /\bMCP\b/i, id: 'mcp' },
  { pattern: /\bcompact mode\b/i, id: 'mcp' },
  { pattern: /\bfeature packs?\b/i, id: 'mcp' },
  { pattern: /\btool packs?\b/i, id: 'mcp' },
  { pattern: /\baccess keys?\b/i, id: 'mcp' },
  { pattern: /\bself[- ]host(?:ed|ing)?\b/i, id: 'self-hosting' },
  { pattern: /\bDocker\b/i, id: 'self-hosting' },
  { pattern: /\bSMTP\b/i, id: 'self-hosting' },
  { pattern: /\bpush notifications?\b/i, id: 'notifications' },
  { pattern: /\bnotifications?\b/i, id: 'notifications' },
  { pattern: /\bon-device\b/i, id: 'mobile' },
  { pattern: /\breceipts?\b/i, id: 'receipts' },
  { pattern: /\bdrafts?\b/i, id: 'drafts-trash' },
  { pattern: /\bTrash\b/i, id: 'drafts-trash' },
  { pattern: /\bcommand palette\b/i, id: 'shortcuts-privacy' },
  { pattern: /\bprivacy mask\b/i, id: 'shortcuts-privacy' },
  { pattern: /\btransactions?\b/i, id: 'transactions' },
];

const EXPLICIT_LINK = /\[([^\]]+)\]\(#([a-z0-9-]+)\)/g;

const LINK_CLASS =
  'guide-inline-link font-medium text-[hsl(var(--ed-accent))] underline decoration-[hsl(var(--ed-accent)/0.45)] underline-offset-[3px] hover:decoration-[hsl(var(--ed-accent))]';

function autoLink(text: string, linkedRules: Set<number>, keyPrefix: string): ReactNode[] {
  const out: ReactNode[] = [];
  let rest = text;
  let offset = 0;

  while (rest.length > 0) {
    let best: { index: number; value: string; ruleIndex: number; id: string } | null = null;
    RULES.forEach((rule, ruleIndex) => {
      if (linkedRules.has(ruleIndex)) return;
      const match = rule.pattern.exec(rest);
      if (!match) return;
      if (
        !best ||
        match.index < best.index ||
        (match.index === best.index && match[0].length > best.value.length)
      ) {
        best = { index: match.index, value: match[0], ruleIndex, id: rule.id };
      }
    });

    if (!best) {
      out.push(rest);
      break;
    }

    const hit = best as { index: number; value: string; ruleIndex: number; id: string };
    if (hit.index > 0) out.push(rest.slice(0, hit.index));
    linkedRules.add(hit.ruleIndex);
    out.push(
      <a key={`${keyPrefix}-${offset + hit.index}`} href={`#${hit.id}`} className={LINK_CLASS}>
        {hit.value}
      </a>,
    );
    const consumed = hit.index + hit.value.length;
    offset += consumed;
    rest = rest.slice(consumed);
  }

  return out;
}

export function renderGuideText(text: string): ReactNode[] {
  const nodes: ReactNode[] = [];
  const linkedRules = new Set<number>();
  let lastIndex = 0;
  let linkIndex = 0;
  let match: RegExpExecArray | null;

  EXPLICIT_LINK.lastIndex = 0;
  while ((match = EXPLICIT_LINK.exec(text)) !== null) {
    if (match.index > lastIndex) {
      nodes.push(<Fragment key={`t-${lastIndex}`}>{autoLink(text.slice(lastIndex, match.index), linkedRules, `t-${lastIndex}`)}</Fragment>);
    }
    nodes.push(
      <a key={`l-${linkIndex}`} href={`#${match[2]}`} className={LINK_CLASS}>
        {match[1]}
      </a>,
    );
    linkIndex += 1;
    lastIndex = match.index + match[0].length;
  }

  if (lastIndex < text.length) {
    nodes.push(<Fragment key={`t-${lastIndex}`}>{autoLink(text.slice(lastIndex), linkedRules, `t-${lastIndex}`)}</Fragment>);
  }

  return nodes;
}

export function GuideText({ text }: { text: string }) {
  return <>{renderGuideText(text)}</>;
}
