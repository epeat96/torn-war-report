import { accoladeIconMarkup, uiIconMarkup, type IconName, type IconWeight } from './icon-registry';

/** Ink-on-paper action glyph (Phosphor, light weight by default). Labels belong to the enclosing action. */
export function Icon({
  name,
  weight = 'light',
  className = '',
}: {
  name: IconName;
  weight?: IconWeight;
  className?: string;
}) {
  const { viewBox, body } = uiIconMarkup(name, weight);
  return (
    <svg
      aria-hidden="true"
      focusable="false"
      className={`theme-icon ${className}`.trim()}
      viewBox={viewBox}
      fill="currentColor"
      dangerouslySetInnerHTML={{ __html: body }}
    />
  );
}

/**
 * Square "stamp" holding an accolade glyph: hairline ink frame, bold glyph, no color of its own
 * so it prints in whatever ink the surrounding edition uses.
 */
export function AccoladeMark({ accoladeId, className = '' }: { accoladeId: string; className?: string }) {
  const { viewBox, body } = accoladeIconMarkup(accoladeId, 'bold');
  return (
    <span className={`accolade-mark ${className}`.trim()} aria-hidden="true">
      <svg
        focusable="false"
        className="accolade-mark-glyph"
        viewBox={viewBox}
        fill="currentColor"
        dangerouslySetInnerHTML={{ __html: body }}
      />
    </span>
  );
}
