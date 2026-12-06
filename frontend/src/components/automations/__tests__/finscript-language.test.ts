import { describe, expect, it } from 'vitest';
import {
  getCompletionsAtPosition,
  getHoverInfo,
  validateFinScriptDraft,
} from '../FinScriptLanguage';

describe('FinScript typehinting and validation', () => {
  it('suggests Account attributes and list methods right after typing accounts.', () => {
    const script = '#finScript\naccounts.';
    const items = getCompletionsAtPosition(script, 2, 'accounts.');
    const labels = items.map((i) => i.label);

    expect(labels).toContain('[0].name');
    expect(labels).toContain('[0].type');
    expect(labels).toContain('[0].subType');
    expect(labels).toContain('[0].balancePaise');
    expect(labels).toContain('where()');
    expect(labels).toContain('map()');
    expect(labels).toContain('sumBy()');

    const balanceAttr = items.find((i) => i.label === '[0].balancePaise');
    expect(balanceAttr?.replaceDotPrefix).toBe(true);
  });

  it('infers loop element type inside for-in blocks and completes attributes', () => {
    const script = '#finScript\nfor a in accounts\n  log(a.';
    const items = getCompletionsAtPosition(script, 3, '  log(a.');
    const fields = items.filter((i) => i.kind === 'field').map((i) => i.label);
    expect(fields).toEqual(['name', 'type', 'subType', 'balancePaise']);

    const budgetScript = '#finScript\nfor b in budgets\n  if b.';
    const budgetFields = getCompletionsAtPosition(budgetScript, 3, '  if b.')
      .filter((i) => i.kind === 'field')
      .map((i) => i.label);
    expect(budgetFields).toContain('percentUsed');
    expect(budgetFields).toContain('pace');
    expect(budgetFields).toContain('remainingPaise');
  });

  it('infers fields from indexed access, function returns, and netWorth()', () => {
    const script = '#finScript\nlet nw = netWorth()\nlog(nw.';
    const nwFields = getCompletionsAtPosition(script, 3, 'log(nw.').map((i) => i.label);
    expect(nwFields).toContain('netWorthPaise');
    expect(nwFields).toContain('assetsPaise');
    expect(nwFields).toContain('liabilitiesPaise');

    const idxScript = '#finScript\naccounts[0].';
    const idxFields = getCompletionsAtPosition(idxScript, 2, 'accounts[0].').map((i) => i.label);
    expect(idxFields).toContain('balancePaise');
    expect(idxFields).toContain('name');
  });

  it('completes attribute names inside list filter/map helpers and live account names inside balance()', () => {
    const whereScript = '#finScript\ncards.where("';
    const whereFields = getCompletionsAtPosition(whereScript, 2, 'cards.where("').map((i) => i.label);
    expect(whereFields).toContain('utilisationPercent');
    expect(whereFields).toContain('minimumDuePaise');
    expect(whereFields).toContain('daysToDue');

    const balScript = '#finScript\nbalance("';
    const acctCompletions = getCompletionsAtPosition(balScript, 2, 'balance("', {
      accountNames: ['HDFC Savings', 'Piggy Bank'],
    }).map((i) => i.label);
    expect(acctCompletions).toEqual(['HDFC Savings', 'Piggy Bank']);
  });

  it('completes vars and secrets from runtime context and provides hover docs', () => {
    const varsItems = getCompletionsAtPosition('#finScript\nvars.', 2, 'vars.', {
      variableNames: ['keepPaise', 'targetGoal'],
    }).map((i) => i.label);
    expect(varsItems).toEqual(['keepPaise', 'targetGoal']);

    const hover = getHoverInfo('#finScript\nfor a in accounts\n  log(a.balancePaise)\nend', 3, '  log(a.balancePaise)', 12);
    expect(hover?.title).toContain('Account.balancePaise: number');

    const eventFields = getCompletionsAtPosition('#finScript\nevent.', 2, 'event.').map((i) => i.label);
    expect(eventFields).toContain('transaction');
    expect(eventFields).toContain('transactionId');

    const txFields = getCompletionsAtPosition('#finScript\nevent.transaction.', 2, 'event.transaction.').map((i) => i.label);
    expect(txFields).toContain('lines');
    expect(txFields).toContain('description');
    expect(txFields).toContain('id');
  });

  it('detects missing #finScript header, unclosed blocks, and invalid attributes', () => {
    const missingHeader = validateFinScriptDraft('log("hi")');
    expect(missingHeader.some((d) => d.message.includes('#finScript'))).toBe(true);

    const unclosedBlock = validateFinScriptDraft('#finScript\nfor a in accounts\n  log(a.name)');
    expect(unclosedBlock.some((d) => d.message.includes('closing "end"'))).toBe(true);

    const badAttr = validateFinScriptDraft('#finScript\nfor a in accounts\n  log(a.unknownAttr)\nend');
    expect(badAttr.some((d) => d.message.includes('no attribute "unknownAttr"'))).toBe(true);

    const valid = validateFinScriptDraft('#finScript\nfor a in accounts\n  log(a.name)\nend');
    expect(valid).toEqual([]);
  });
});
