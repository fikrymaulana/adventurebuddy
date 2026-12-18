/**
 * Missions so far: a star for each one behind the child and a big dot for this one. There is no
 * total, because adventures branch and the server does not send one.
 */
export function MissionTrail({ number }: { number: number }) {
  return (
    <div
      role="img"
      aria-label={`Mission ${String(number)}`}
      className="ab-trail flex min-h-8 flex-wrap items-center justify-center gap-2"
    >
      {Array.from({ length: number - 1 }, (_, index) => (
        <span key={index} data-testid="mission-star" className="text-2xl leading-none">
          ⭐
        </span>
      ))}
      <span className="ab-pop h-5 w-5 rounded-full border-2 border-white bg-[#e8430a]" />
    </div>
  );
}
