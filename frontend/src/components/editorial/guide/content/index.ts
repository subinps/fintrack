import type { GuideFeature } from '../types';
import { START_FEATURES } from './start';
import { MONEY_FEATURES } from './money';
import { BOOKS_FEATURES } from './books';
import { AUTOMATE_FEATURES } from './automate';
import { FINSCRIPT_FEATURES } from './finscript';
import { TRUST_FEATURES } from './trust';

export const GUIDE_GROUPS = [
  'Start here',
  'Everyday money',
  'Wealth and debt',
  'Books and tax',
  'Automate and AI',
  'On your phone',
  'Trust and setup',
] as const;

export const GUIDE_FEATURES: GuideFeature[] = [
  ...START_FEATURES.slice(0, 3),
  ...MONEY_FEATURES.slice(0, 1),
  ...START_FEATURES.slice(3),
  ...MONEY_FEATURES.slice(1),
  ...BOOKS_FEATURES,
  ...AUTOMATE_FEATURES.filter((feature) => feature.group === 'Automate and AI'),
  ...FINSCRIPT_FEATURES,
  ...AUTOMATE_FEATURES.filter((feature) => feature.group === 'On your phone'),
  ...TRUST_FEATURES,
];
