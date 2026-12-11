import { useId } from 'react';

/**
 * App logo: a globe with a magnifying glass.
 * Drawn on a 32-unit grid with bold, simple shapes so it stays crisp at small sizes.
 * Replace this component (or public/favicon.svg) with your own artwork if you like.
 */
export function Logo({ size = 32 }: { size?: number }) {
  const clip = `logo-globe-${useId().replace(/:/g, '')}`;
  return (
    <svg width={size} height={size} viewBox="0 0 32 32" role="img" aria-label="App logo" shapeRendering="geometricPrecision">
      <defs>
        <clipPath id={clip}>
          <circle cx="13.5" cy="13.5" r="10.5" />
        </clipPath>
      </defs>
      {/* globe */}
      <circle cx="13.5" cy="13.5" r="10.5" fill="#2a8bb7" />
      <g clipPath={`url(#${clip})`}>
        <path fill="#7cc576" d="M4 8.5c2.5-2.5 6-3 8-1.5 1.5 1.2.5 3.2-1.5 3.7-2 .5-2.6 2.6-4.6 3C4 14.2 2.6 11 4 8.5z" />
        <path fill="#7cc576" d="M15.5 4.5c3 0 6 2 7 4.5-1.5.5-3-.5-4 .5-1.5 1 0 3-1.5 4-1.5 1-3.5-.5-3.5-2.5s-2-3-1-5c.5-1 1.5-1.5 3-1.5z" />
        <path fill="#7cc576" d="M11 16.5c2-.5 4 .5 4.5 2.5s-1 3-.5 5c-2 .5-4-1-4.5-3s-1.5-4 .5-4.5z" />
        <g fill="none" stroke="#fff" strokeOpacity=".6" strokeWidth="1">
          <ellipse cx="13.5" cy="13.5" rx="4.5" ry="10.5" />
          <path d="M3 13.5h21" />
        </g>
      </g>
      <circle cx="13.5" cy="13.5" r="10.5" fill="none" stroke="#13242e" strokeWidth="1.5" />
      {/* magnifying glass */}
      <path d="M24 24l5 5" stroke="#13242e" strokeWidth="5" strokeLinecap="round" />
      <path d="M24 24l5 5" stroke="#d6127e" strokeWidth="2.6" strokeLinecap="round" />
      <circle cx="20" cy="20" r="5.5" fill="#fff" fillOpacity=".4" stroke="#13242e" strokeWidth="2" />
      <path d="M17.2 18.4a3.2 3.2 0 0 1 2.4-1.6" stroke="#fff" strokeWidth="1.3" strokeLinecap="round" fill="none" />
    </svg>
  );
}

/** Small line icons for buttons, drawn crisply at 18px. */
export function FolderIcon({ size = 18 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M3 7a2 2 0 0 1 2-2h4l2 2.5h8a2 2 0 0 1 2 2V17a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" />
    </svg>
  );
}

export function InfoIcon({ size = 18 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
      <circle cx="12" cy="12" r="9" />
      <path d="M12 11v6" />
      <circle cx="12" cy="7.5" r="1.2" fill="currentColor" stroke="none" />
    </svg>
  );
}

export function PlusIcon({ size = 18 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" aria-hidden="true">
      <path d="M12 5v14M5 12h14" />
    </svg>
  );
}

export function LinkIcon({ size = 18 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M10 14a4.5 4.5 0 0 0 6.4 0l3-3a4.5 4.5 0 0 0-6.4-6.4l-1.2 1.2" />
      <path d="M14 10a4.5 4.5 0 0 0-6.4 0l-3 3a4.5 4.5 0 0 0 6.4 6.4l1.2-1.2" />
    </svg>
  );
}

/** Side panels shown: "expand the map" (hide them). */
export function ExpandIcon({ size = 18 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M14 4h6v6M10 20H4v-6M20 4l-6.5 6.5M4 20l6.5-6.5" />
    </svg>
  );
}

/** Side panels hidden: "show the panels". */
export function PanelsIcon({ size = 18 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinejoin="round" aria-hidden="true">
      <rect x="3" y="4" width="18" height="16" rx="2" />
      <path d="M8.5 4v16M15.5 4v16" />
    </svg>
  );
}
