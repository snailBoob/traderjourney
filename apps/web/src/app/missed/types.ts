export type RuleCheck = { rule: string; followed: boolean | null };

export interface Missed {
  id: string;
  symbol: string;
  observedAt: string;
  createdAt: string;
  playbookId: string | null;
  outcome: string | null;
  outcomeTag?: string | null;
  tradingViewUrl: string | null;
  notes: string;
  tags: string[];
  snapshotId: string | null;
  ruleReview: { followed: number; assessed: number; total: number };
  ruleChecks: RuleCheck[];
}

export interface Playbook {
  id: string;
  name: string;
  description: string;
  rules: string[];
}
