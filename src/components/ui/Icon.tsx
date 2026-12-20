import { iconPaths, type IconName } from './icon-paths';
export function Icon({ name, className = '' }: { name: IconName; className?: string }) {
  return <svg aria-hidden="true" focusable="false" className={`theme-icon ${className}`} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">{iconPaths[name].map((d, i) => <path key={i} d={d} />)}</svg>;
}
