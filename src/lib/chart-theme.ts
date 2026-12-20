import type { CSSProperties } from 'react';

export const chartColors = {
  text: 'var(--theme-chart-text, var(--color-base-content))',
  gold: 'var(--theme-chart-gold, var(--color-primary))',
  teal: 'var(--theme-chart-teal, var(--color-info))',
  success: 'var(--theme-chart-success, var(--color-success))',
  error: 'var(--theme-chart-error, var(--color-error))',
};

export const chartTooltipStyle: CSSProperties = {
  backgroundColor: 'var(--theme-chart-surface, var(--color-base-100))',
  borderColor: 'var(--theme-border, var(--color-primary))',
  color: chartColors.text,
  fontFamily: 'var(--theme-font-ui, "EB Garamond", serif)',
  borderRadius: '0.5rem',
};

export const chartTooltipTextStyle: CSSProperties = { color: chartColors.text };
export const chartGridColor = 'var(--theme-chart-grid, color-mix(in srgb, var(--color-base-content) 20%, transparent))';
