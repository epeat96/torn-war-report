import type { CSSProperties } from 'react';

export const chartColors = {
  text: 'var(--theme-chart-text, var(--color-base-content))',
  muted: 'var(--theme-chart-muted, var(--theme-text-muted))',
  gold: 'var(--theme-chart-gold, var(--color-primary))',
  teal: 'var(--theme-chart-teal, var(--color-secondary))',
  accent: 'var(--theme-chart-accent, var(--color-accent))',
  success: 'var(--theme-chart-success, var(--color-success))',
  error: 'var(--theme-chart-error, var(--color-error))',
};

export const chartTooltipStyle: CSSProperties = {
  backgroundColor: 'var(--theme-chart-surface, var(--color-base-100))',
  borderColor: 'var(--theme-border, var(--color-primary))',
  color: chartColors.text,
  fontFamily: 'var(--theme-font-ui, system-ui, sans-serif)',
  fontVariantNumeric: 'tabular-nums lining-nums',
  borderRadius: 'var(--radius-box, 0.25rem)',
  boxShadow: 'var(--theme-shadow-raised)',
};

export const chartTooltipTextStyle: CSSProperties = {
  color: chartColors.text,
  fontFamily: 'var(--theme-font-ui, system-ui, sans-serif)',
  fontVariantNumeric: 'tabular-nums lining-nums',
};

export const chartGridColor = 'var(--theme-chart-grid, var(--theme-separator))';
