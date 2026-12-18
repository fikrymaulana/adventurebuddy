/*
 * Dragon artwork and character design © Adventure Buddy. All rights reserved.
 * Included by permission of its owner; NOT covered by this repository's Apache-2.0 licence.
 * See CONTENT-NOTICE.md.
 */
import type { CharacterMood } from './mood.ts';

const TEAL = '#2DD4BF';
const INK = '#0F172A';

/** Where the dragon looks, as an offset from looking straight ahead. */
const GAZE: Record<CharacterMood, { x: number; y: number }> = {
  idle: { x: 3, y: 2 },
  speaking: { x: 0, y: 0 },
  happy: { x: 3, y: 2 },
  excited: { x: 0, y: -2 },
  curious: { x: 4, y: -4 },
  celebrating: { x: 0, y: -2 },
};

/**
 * The original dragon, drawn in parts so that its face and arms can move. The `ab-dragon-*`
 * classes are animated in index.css; without motion each mood is still a distinct pose.
 */
export function DragonArt({ mood }: { mood: CharacterMood }) {
  const gaze = GAZE[mood];
  return (
    <svg viewBox="0 0 200 200" fill="none" className="h-full w-full overflow-visible">
      {/* Drawn in the original order: belly over head, then face, then arms. */}
      <g className="ab-dragon-body">
        <circle cx="100" cy="110" r="60" fill={TEAL} />
        <circle className="ab-dragon-head" cx="100" cy="70" r="45" fill={TEAL} />
        <circle cx="100" cy="120" r="40" fill="#99F6E4" />
        <path className="ab-dragon-head" d="M 55 60 Q 40 40 50 20 Q 65 30 65 45 Z" fill="#FDE047" />
        <path d="M 45 90 Q 25 70 30 50 Q 50 65 55 80 Z" fill="#FDE047" />
        <path d="M 45 120 Q 20 110 25 90 Q 45 105 55 115 Z" fill="#FDE047" />

        <g className="ab-dragon-head">
          <g className="ab-dragon-eyes">
            <circle cx="85" cy="65" r="12" fill="white" />
            <circle cx="115" cy="65" r="12" fill="white" />
            <circle cx={85 + gaze.x} cy={65 + gaze.y} r="5" fill={INK} />
            <circle cx={115 + gaze.x} cy={65 + gaze.y} r="5" fill={INK} />
          </g>
          <circle cx="70" cy="75" r="6" fill="#FCA5A5" opacity="0.6" />
          <circle cx="130" cy="75" r="6" fill="#FCA5A5" opacity="0.6" />
          <ellipse cx="100" cy="85" rx="20" ry="12" fill="#14B8A6" />
          <Mouth mood={mood} />
          <circle cx="95" cy="82" r="2" fill={INK} />
          <circle cx="105" cy="82" r="2" fill={INK} />
        </g>

        <Arms mood={mood} />
        <path d="M 70 160 L 70 175 A 10 10 0 0 0 90 175 L 90 160" fill={TEAL} />
        <path d="M 110 160 L 110 175 A 10 10 0 0 0 130 175 L 130 160" fill={TEAL} />
      </g>
    </svg>
  );
}

function Mouth({ mood }: { mood: CharacterMood }) {
  const line = { stroke: INK, strokeWidth: 3, strokeLinecap: 'round' } as const;
  switch (mood) {
    case 'speaking':
      return <ellipse className="ab-dragon-mouth" cx="100" cy="91" rx="7" ry="4.5" fill={INK} />;
    case 'curious':
      return <circle cx="100" cy="91" r="3.5" fill={INK} />;
    case 'excited':
    case 'celebrating':
      return <path d="M 89 87 Q 100 102 111 87 Z" fill={INK} strokeLinejoin="round" {...line} />;
    case 'happy':
      return <path d="M 90 85 Q 100 100 110 85" {...line} />;
    case 'idle':
      return <path d="M 92 88 Q 100 95 108 88" {...line} />;
  }
}

function Arms({ mood }: { mood: CharacterMood }) {
  const arm = { stroke: TEAL, strokeWidth: 16, strokeLinecap: 'round' } as const;
  const leftDown = <path d="M 60 100 Q 40 110 50 130" {...arm} />;
  const rightDown = <path d="M 140 100 Q 160 110 150 130" {...arm} />;
  const leftUp = <path className="ab-dragon-arm-left" d="M 60 100 Q 40 80 50 60" {...arm} />;
  const rightUp = <path className="ab-dragon-arm-right" d="M 140 100 Q 160 80 150 60" {...arm} />;
  switch (mood) {
    case 'excited':
    case 'celebrating':
      return (
        <>
          {leftUp}
          {rightUp}
        </>
      );
    // One arm up: waving hello, or pointing while it talks.
    case 'happy':
    case 'speaking':
      return (
        <>
          {leftDown}
          {rightUp}
        </>
      );
    default:
      return (
        <>
          {leftDown}
          {rightDown}
        </>
      );
  }
}
