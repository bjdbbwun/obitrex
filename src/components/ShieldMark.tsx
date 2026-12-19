// The mark for the check screen: a shield, a dotted sweep across it, and a tick
// inside. It is drawn here rather than downloaded, so it takes the screen's
// colour and weighs nothing.
//
// It is our own drawing: the shield is a common shape and belongs to no one,
// but the sweep with the tick inside it is what this product means, and it is
// not any other product's mark.
//
// It is drawn in the colour of whatever is on the screen, which the check
// screen sets to the verdict: green while nothing is decided, and the verdict's
// own colour once there is one, so a green mark never sits above a red answer.
export function ShieldMark({ className = '' }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 48 56"
      fill="none"
      aria-hidden="true"
      focusable="false"
      className={className}
      style={{ color: 'rgb(var(--scan-accent, 168, 217, 108))' }}
    >
      <path
        d="M24 2.5 43 9.6v18.1c0 11.6-7.6 20.9-19 25.8C12.6 48.6 5 39.3 5 27.7V9.6L24 2.5Z"
        stroke="currentColor"
        strokeWidth="2.6"
        strokeLinejoin="round"
      />
      <path
        d="M13.5 21.5h21"
        stroke="currentColor"
        strokeOpacity="0.5"
        strokeWidth="1.7"
        strokeLinecap="round"
        strokeDasharray="0.1 5"
      />
      <path
        d="m16 29.5 6 6.2L32.5 23"
        stroke="currentColor"
        strokeWidth="2.8"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}
