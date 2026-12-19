import { ShieldMark } from './ShieldMark';

// The mark at the top of the check screen: a shield floating inside rings, with
// the light of the field behind it. It is decoration, so it says nothing to a
// screen reader, and it stops moving when the phone is set to reduce motion.
export function ShieldHero() {
  return (
    <div className="scan-halo scan-float h-[220px] w-[220px] shrink-0" aria-hidden="true">
      <span className="scan-halo-ring inset-0" />
      <span className="scan-halo-ring scan-halo-ring-2 inset-[26px]" />
      <span className="scan-halo-glow inset-[46px]" />
      <ShieldMark className="relative h-[104px] w-auto drop-shadow-[0_0_28px_rgba(var(--scan-accent),0.65)]" />
    </div>
  );
}
