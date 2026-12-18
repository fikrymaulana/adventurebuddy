import type { AdventureSummary } from '@adventure-buddy/contracts';
import { ChoiceScreen } from './screens/ChoiceScreen.tsx';
import { FinishScreen } from './screens/FinishScreen.tsx';
import { MissionScreen } from './screens/MissionScreen.tsx';
import { StoryScreen, type StepProps } from './screens/StoryScreen.tsx';

interface Props extends StepProps {
  /** The adventure being introduced; only set on its first step. */
  introducing: AdventureSummary | undefined;
  missionNumber: number;
  onAgain: () => void;
}

/** Renders one step. Every action is a large button: touch alone completes an adventure. */
export function InteractionView({
  interaction,
  introducing,
  missionNumber,
  onAgain,
  ...step
}: Props) {
  switch (interaction.type) {
    case 'dialogue':
    case 'reward':
      return <StoryScreen {...step} interaction={interaction} adventure={introducing} />;
    case 'choice':
    case 'question':
      return <ChoiceScreen {...step} interaction={interaction} />;
    case 'physical_activity':
    case 'observation':
      return <MissionScreen {...step} interaction={interaction} missionNumber={missionNumber} />;
    case 'completion':
      return (
        <FinishScreen
          interaction={interaction}
          audio={step.audio}
          muted={step.muted}
          headingRef={step.headingRef}
          onAgain={onAgain}
        />
      );
  }
}
