/*
 * Dragon artwork and character design © Adventure Buddy. All rights reserved.
 * Included by permission of its owner; NOT covered by this repository's Apache-2.0 licence.
 * See CONTENT-NOTICE.md.
 */
import { useId } from 'react';
import type { CharacterMood } from './mood.ts';

const INK = '#153352';

/** Where the dragon looks, as an offset from looking straight ahead. */
const GAZE: Record<CharacterMood, { x: number; y: number }> = {
  idle: { x: 3, y: 2 },
  speaking: { x: 0, y: 2 },
  happy: { x: 0, y: 0 },
  excited: { x: 0, y: -2 },
  curious: { x: 4, y: -4 },
  celebrating: { x: 0, y: -2 },
};

export function DragonArt({ mood }: { mood: CharacterMood }) {
  const id = useId();
  const skin = `url(#${id})`;
  const gaze = GAZE[mood];
  const cheering = mood === 'excited' || mood === 'celebrating';
  return (
    <svg viewBox="0 0 200 200" fill="none" className="h-full w-full overflow-visible">
      <defs>
        <radialGradient id={id} cx=".42" cy=".25" r=".8">
          <stop stopColor="#80ffe0" />
          <stop offset=".68" stopColor="#26d6bb" />
          <stop offset="1" stopColor="#0aa6a3" />
        </radialGradient>
      </defs>
      <ellipse cx="100" cy="187" rx="54" ry="7" fill="#206590" opacity=".16" />
      <g className="ab-dragon-body" strokeLinejoin="round" strokeLinecap="round">
        <path d="M88 166Q37 195 11 144Q36 156 56 133Z" fill={skin} />
        <path d="M10 145L12 130L24 147L32 135L39 147" fill="#ffbb39" />
        {[false, true].map((right) => (
          <g key={String(right)} transform={right ? 'translate(200) scale(-1 1)' : undefined}>
            <path
              d="M70 128Q40 95 15 106Q26 115 20 133Q42 123 47 146L70 147Z"
              fill="#ffd968"
              stroke="#f49836"
              strokeWidth="4"
            />
            <path d="M23 108Q41 114 52 134" stroke="#f49836" strokeWidth="3" />
          </g>
        ))}
        <ellipse cx="100" cy="138" rx="46" ry="46" fill={skin} />
        <ellipse cx="100" cy="149" rx="30" ry="32" fill="#fff2bd" />
        <path d="M75 149Q100 160 125 149M81 166Q100 173 119 166" stroke="#f6d690" strokeWidth="3" />
        {[false, true].map((right) => (
          <g key={String(right)} transform={right ? 'translate(200) scale(-1 1)' : undefined}>
            <ellipse cx="66" cy="172" rx="21" ry="17" fill={skin} transform="rotate(-18 66 172)" />
            <path d="M51 178q0-8 6-8l2 6M61 176q0-8 6-8l2 7" fill="#fff7d7" />
          </g>
        ))}
        <g className="ab-dragon-arm-left">
          <path
            d={
              cheering
                ? 'M64 125Q23 75 24 103Q29 135 60 143'
                : 'M62 119C36 121 32 163 54 153Q67 146 70 130'
            }
            fill={skin}
          />
        </g>
        <g className="ab-dragon-arm-right">
          <path
            d={
              mood === 'idle'
                ? 'M137 122Q174 146 149 155Q136 155 130 131'
                : 'M131 128Q150 119 158 98C161 90 169 93 169 99C178 89 186 101 179 107C192 106 187 120 177 124Q166 144 140 147Z'
            }
            fill={skin}
          />
        </g>
        <path d="M72 110Q45 110 31 126L45 128L42 141Q69 138 78 119" fill="#ed5146" />
        <path d="M60 103Q100 120 140 103L137 120L100 139L63 120Z" fill="#ff7048" />
        <path
          d="M100 114L104 121L112 122L106 128L107 136L100 132L93 136L94 128L88 122L96 121Z"
          fill="#ffe453"
        />
        <g className="ab-dragon-head">
          {[false, true].map((right) => (
            <g key={String(right)} transform={right ? 'translate(200) scale(-1 1)' : undefined}>
              <path d="M54 62Q22 70 17 35Q51 33 63 51" fill={skin} />
              <path d="M49 57Q31 57 25 42Q43 44 49 57" fill="#128c91" />
              <path
                d="M55 45Q37 23 50 8Q55 24 75 28Z"
                fill="#ffce49"
                stroke="#f7a535"
                strokeWidth="3"
              />
            </g>
          ))}
          <path d="M79 32Q81 14 103 6L101 20L117 15L115 34Z" fill="#12b299" />
          <path
            d="M100 21C59 21 44 43 41 65C21 104 61 117 100 117C139 117 179 104 159 65C156 43 141 21 100 21"
            fill={skin}
          />
          <path d="M65 39Q73 32 82 32" stroke="#cefff4" strokeWidth="5" />
          <ellipse cx="100" cy="94" rx="42" ry="22" fill="#d3ffdc" />
          {[68, 132].map((x) => (
            <g key={x}>
              <ellipse cx={x === 68 ? 51 : 149} cy="86" rx="10" ry="6" fill="#ff9991" />
              <path d={`M${String(x - 7)} 46q7 -6 14 -2`} stroke="#137a79" strokeWidth="3.5" />
              <g className="ab-dragon-eyes">
                {mood === 'celebrating' ? (
                  <path d={`M${String(x - 12)} 69q12 -19 24 0`} stroke={INK} strokeWidth="6" />
                ) : (
                  <>
                    <ellipse cx={x} cy="66" rx="17" ry="19" fill="white" />
                    <g
                      transform={`translate(${String(x + gaze.x + (x === 68 ? 2 : -2))} ${String(66 + gaze.y)})`}
                    >
                      <ellipse rx="13" ry="16" fill={INK} />
                      <path d="M-9 8Q0 13 9 8Q0 20 -9 8" fill="#278ba4" />
                      <circle cx="-4" cy="-6" r="5" fill="white" />
                      <circle cx="6" cy="2" r="2.4" fill="white" />
                    </g>
                  </>
                )}
              </g>
            </g>
          ))}
          <path d="M92 82l1 2M108 82l-1 2" stroke="#348e80" strokeWidth="4" />
          <g className={mood === 'speaking' ? 'ab-dragon-mouth' : undefined}>
            {mood === 'curious' ? (
              <ellipse cx="100" cy="98" rx="7" ry="8" fill={INK} />
            ) : (
              <>
                <path d="M79 91Q100 96 121 91C115 117 85 117 79 91" fill={INK} />
                <path d="M89 104Q100 95 111 104Q100 113 89 104" fill="#ff8090" />
                <path d="M84 93L91 94L87 99ZM116 93L109 94L113 99Z" fill="white" />
              </>
            )}
          </g>
        </g>
      </g>
    </svg>
  );
}
