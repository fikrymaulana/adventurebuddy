import type { Interaction } from '@adventure-buddy/contracts';
import type { ScreenTheme } from './components/ChildScreen.tsx';

const THEME: Record<Interaction['type'], ScreenTheme> = {
  dialogue: 'story',
  reward: 'finish',
  choice: 'choice',
  question: 'choice',
  physical_activity: 'mission',
  observation: 'mission',
  completion: 'finish',
};
export const themeFor = (interaction: Interaction): ScreenTheme => THEME[interaction.type];

/** What the device voice says for a step without a recording, answers included. */
export function spokenText(interaction: Interaction): string {
  switch (interaction.type) {
    case 'dialogue':
    case 'reward':
    case 'completion':
      return interaction.text;
    case 'physical_activity':
      return interaction.instructions;
    case 'observation':
      return interaction.prompt;
    case 'choice':
      return `${interaction.prompt} ${listed(interaction.options)}`;
    case 'question':
      return `${interaction.retryMessage ?? interaction.prompt} ${listed(interaction.answers)}`;
  }
}

const listed = (options: { label: string }[]) =>
  `${options.map((option) => option.label).join(', or ')}?`;

/** The mission a step asks for, if it is one. */
export function missionKey(interaction: Interaction | undefined): string | undefined {
  return interaction && 'activityKey' in interaction ? interaction.activityKey : undefined;
}
