import type { CSSProperties } from 'react';

export const chartColors = {
  text: 'var(--theme-chart-text, var(--color-base-content))',
  muted: 'var(--theme-chart-muted, var(--theme-text-muted))',
  primary: 'var(--theme-chart-primary, var(--color-primary))',
  secondary: 'var(--theme-chart-secondary, var(--color-secondary))',
  accent: 'var(--theme-chart-accent, var(--color-accent))',
  info: 'var(--theme-chart-info, #4A739C)',
  copper: 'var(--theme-chart-copper, #9C6234)',
  success: 'var(--theme-chart-success, var(--color-success))',
  warning: 'var(--theme-chart-warning, var(--color-warning))',
  error: 'var(--theme-chart-error, var(--color-error))',
};

export const chartTooltipStyle: CSSProperties = {
  backgroundColor: 'var(--theme-chart-surface, var(--color-base-100))',
  borderColor: 'var(--theme-border, var(--color-primary))',
  color: chartColors.text,
  fontFamily: 'var(--theme-font-ui, system-ui, sans-serif)',
  fontVariantNumeric: 'tabular-nums lining-nums',
  borderRadius: '0px',
  boxShadow: 'var(--theme-shadow-raised)',
};

export const chartTooltipTextStyle: CSSProperties = {
  color: chartColors.text,
  fontFamily: 'var(--theme-font-ui, system-ui, sans-serif)',
  fontVariantNumeric: 'tabular-nums lining-nums',
};

export const chartGridColor = 'var(--theme-chart-grid, var(--theme-separator))';
