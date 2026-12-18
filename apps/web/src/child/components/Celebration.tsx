import type { CSSProperties } from 'react';

const COLOURS = ['#F87171', '#FBBF24', '#34D399', '#60A5FA', '#A78BFA', '#F472B6'];

/** Fixed, evenly spread pieces: they look random but need no state. */
const PIECES = Array.from({ length: 30 }, (_, index) => {
  const angle = index * 2.4;
  const reach = 90 + ((index * 53) % 150);
  return {
    '--ab-x': `${String(Math.round(Math.cos(angle) * reach))}px`,
    '--ab-y': `${String(Math.round(Math.sin(angle) * reach - 160))}px`,
    '--ab-delay': `${String((index % 6) * 60)}ms`,
    width: 8 + (index % 4) * 3,
    height: 8 + (index % 4) * 3,
    backgroundColor: COLOURS[index % COLOURS.length],
    borderRadius: index % 2 === 0 ? '50%' : 4,
  } as CSSProperties;
});

/** One burst of confetti. Hidden entirely when reduced motion is asked for. */
export function Celebration() {
  return (
    <div
      aria-hidden="true"
      data-testid="confetti"
      className="ab-confetti pointer-events-none absolute inset-0 z-10 items-center justify-center overflow-hidden"
    >
      {PIECES.map((style, index) => (
        <span key={index} className="ab-confetti-piece absolute" style={style} />
      ))}
    </div>
  );
}
