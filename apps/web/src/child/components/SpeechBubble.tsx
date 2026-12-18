import type { Interaction } from '@adventure-buddy/contracts';
import type { ReactNode } from 'react';

/** What the companion says, with a tail pointing down at it. */
export function SpeechBubble({
  character,
  children,
}: {
  character?: Interaction['character'];
  children: ReactNode;
}) {
  return (
    <div className="ab-bubble relative mb-4 w-full rounded-3xl border-4 border-violet-200 bg-white p-5 shadow-xl sm:p-7">
      {character && <NameTag character={character} />}
      {children}
      <span
        aria-hidden="true"
        className="absolute -bottom-4 left-1/2 h-7 w-7 -translate-x-1/2 rotate-45 rounded-br-md border-r-4 border-b-4 border-violet-200 bg-white"
      />
    </div>
  );
}

/** Who is talking, with the content's own portrait when it has one. */
export function NameTag({ character }: { character: NonNullable<Interaction['character']> }) {
  return (
    <p className="mb-2 inline-flex items-center gap-2 rounded-full bg-violet-100 px-4 py-1 text-base font-bold text-violet-950">
      {character.portrait && (
        <img
          src={character.portrait.url}
          alt={character.portrait.alt}
          className="h-10 w-10 rounded-full object-cover"
        />
      )}
      {character.displayName}
    </p>
  );
}
