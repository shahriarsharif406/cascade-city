/** UI palette tokens (mirror of CSS vars and design-style.md). Never navy. */
export const TOKENS = {
  cyan: '#00C2D1', turquoise: '#1DE9B6', gold: '#FFC94A', orange: '#FF8A3D', coral: '#FF5E62',
  skyTop: '#4FC3F7', skyHorizon: '#FFD59E', ink: '#12343B', glass: 'rgba(255,250,240,0.72)',
} as const;
export const STATE_CSS: Record<string, string> = {
  operational: TOKENS.turquoise, on_backup: TOKENS.gold, backup_low: TOKENS.orange, down_dependency: '#E6808A', failed: TOKENS.coral, repairing: TOKENS.cyan,
};
export const STATE_LABEL: Record<string, string> = {
  operational: 'Operational', on_backup: 'On backup', backup_low: 'Backup low', down_dependency: 'Down (dependency)', failed: 'Failed', repairing: 'Being repaired',
};
export const AGENT_COLOR: Record<string, string> = {
  analyst: TOKENS.cyan, planner: TOKENS.gold, verifier: TOKENS.turquoise, reviewer: TOKENS.coral, system: '#7aa7ad', user: TOKENS.orange,
};
