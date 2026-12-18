import { DragonArt } from './DragonArt.tsx';
import type { CharacterMood } from './mood.ts';

const SIZES = {
  sm: 'h-28 w-28 sm:h-36 sm:w-36 short:h-20 short:w-20',
  md: 'h-40 w-40 sm:h-56 sm:w-56 short:h-28 short:w-28',
  lg: 'h-56 w-56 sm:h-72 sm:w-72 short:h-36 short:w-36',
} as const;

/**
 * The animated companion. Decorative for screen readers: everything it expresses is also in the
 * step's text. Motion is CSS only and stops when reduced motion is asked for.
 */
export function CharacterCompanion({
  mood,
  size = 'md',
}: {
  mood: CharacterMood;
  size?: keyof typeof SIZES;
}) {
  return (
    <div
      aria-hidden="true"
      data-testid="companion"
      data-mood={mood}
      className={`ab-companion ab-beside shrink-0 drop-shadow-xl ${SIZES[size]}`}
    >
      <DragonArt mood={mood} />
    </div>
  );
}
