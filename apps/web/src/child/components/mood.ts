import type { Interaction } from '@adventure-buddy/contracts';

export const CHARACTER_MOODS = [
  'idle',
  'speaking',
  'happy',
  'excited',
  'curious',
  'celebrating',
] as const;
export type CharacterMood = (typeof CHARACTER_MOODS)[number];

/**
 * The companion's mood for a step: celebrating a success, talking while sound plays, otherwise
 * the expression the content asks for, or one that suits the step.
 */
export function moodFor(interaction: Interaction, speaking: boolean): CharacterMood {
  if (interaction.type === 'completion' || interaction.type === 'reward') return 'celebrating';
  if (speaking) return 'speaking';
  const wanted = CHARACTER_MOODS.find((mood) => mood === interaction.character?.expression);
  if (wanted) return wanted;
  switch (interaction.type) {
    case 'physical_activity':
      return 'excited';
    case 'observation':
    case 'choice':
    case 'question':
      return 'curious';
    default:
      return 'happy';
  }
}
