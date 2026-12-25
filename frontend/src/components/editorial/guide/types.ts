export type GuidePlatform = 'web' | 'mobile';

export type GuideLink = {
  label: string;
  id: string;
};

export type GuideSetupSection = {
  title: string;
  intro?: string;
  steps: string[];
  after?: string;
};

export type GuideStep = {
  title: string;
  detail?: string;
  see?: string;
  links?: GuideLink[];
};

export type GuidePlatformGuide = {
  available: boolean;
  unavailable?: string;
  headline?: string;
  steps?: GuideStep[];
  after?: string;
};

export type GuideIssue = {
  problem: string;
  fix: string;
};

export type GuideFaq = {
  question: string;
  answer: string;
};

export type GuideFact = {
  label: string;
  value: string;
};

export type GuideSnippet = {
  label: string;
  code: string;
};

export type GuideDiagramNode = {
  label: string;
  detail?: string;
};

export type GuideDiagram = {
  title: string;
  caption?: string;
  nodes: GuideDiagramNode[];
};

export type GuideFigure = {
  label: string;
  caption?: string;
  src?: string;
  alt?: string;
};

export type GuideReferenceField = {
  name: string;
  text: string;
};

export type GuideReferenceItem = {
  name: string;
  signature?: string;
  description: string;
  returns?: string;
  fields?: GuideReferenceField[];
  example?: string;
};

export type GuideReferenceSection = {
  title: string;
  intro?: string;
  items: GuideReferenceItem[];
};

export type GuideDeveloper = {
  summary?: string;
  endpoints?: string[];
  files?: string[];
  notes?: string[];
  code?: GuideSnippet[];
};

export type GuideIllustrationId =
  | 'getting-started'
  | 'double-entry'
  | 'accounts-hierarchy'
  | 'transaction-entry'
  | 'drafts-trash'
  | 'receipt-storage'
  | 'budgets-pace'
  | 'budget-plans-tree'
  | 'goals-linked'
  | 'recurring-forecast'
  | 'splits-crossnet'
  | 'investments-fifo'
  | 'debts-emi'
  | 'networth-drilldown'
  | 'import-reconcile'
  | 'reports-tax'
  | 'finscript-flow'
  | 'ai-providers'
  | 'mcp-compact'
  | 'mobile-hub'
  | 'selfhost-stack';

export type GuideFeature = {
  id: string;
  title: string;
  group: string;
  eyebrow?: string;
  intro: string[];
  example?: string;
  requirement?: string;
  illustration?: GuideIllustrationId;
  examples?: GuideSnippet[];
  risks?: string[];
  facts?: GuideFact[];
  platforms?: Partial<Record<GuidePlatform, GuidePlatformGuide>>;
  setupHeading?: string;
  setupSections?: GuideSetupSection[];
  referenceHeading?: string;
  reference?: GuideReferenceSection[];
  diagram?: GuideDiagram;
  figure?: GuideFigure;
  troubleshooting?: GuideIssue[];
  faq?: GuideFaq[];
  related?: GuideLink[];
  developer?: GuideDeveloper;
  keywords?: string[];
};
