import {
  ACCOLADE_ICONS,
  PHOSPHOR_BODIES,
  PHOSPHOR_VIEWBOX,
  UI_ICONS,
  type IconWeight,
} from './phosphor-icons';

export type IconName = keyof typeof UI_ICONS;
export type AccoladeIconId = keyof typeof ACCOLADE_ICONS;
export type { IconWeight };

/**
 * Resolve a glyph to Phosphor SVG markup. Unknown weights fall back to the nearest bundled
 * weight so a missing variant never renders an empty box.
 */
function bodyFor(phosphorName: string, weight: IconWeight): string {
  return (
    PHOSPHOR_BODIES[`${phosphorName}:${weight}`] ??
    PHOSPHOR_BODIES[`${phosphorName}:bold`] ??
    PHOSPHOR_BODIES[`${phosphorName}:light`] ??
    PHOSPHOR_BODIES[`${phosphorName}:fill`] ??
    ''
  );
}

export function uiIconMarkup(name: IconName, weight: IconWeight = 'light') {
  return { viewBox: PHOSPHOR_VIEWBOX, body: bodyFor(UI_ICONS[name], weight) };
}

export function accoladeIconMarkup(id: string, weight: IconWeight = 'bold') {
  const glyph = (ACCOLADE_ICONS as Record<string, string>)[id] ?? ACCOLADE_ICONS.fallback;
  return { viewBox: PHOSPHOR_VIEWBOX, body: bodyFor(glyph, weight) };
}
