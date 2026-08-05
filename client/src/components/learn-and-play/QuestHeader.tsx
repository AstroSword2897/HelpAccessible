import type { QuestMetadata } from "@shared/learn-and-play";

interface QuestHeaderProps {
  quest: QuestMetadata;
}

/**
 * Learner-facing quest framing: title, mission, power, reward preview.
 */
export function QuestHeader({ quest }: QuestHeaderProps) {
  return (
    <header className="lap-quest-header" aria-labelledby="lap-quest-title">
      <h1 id="lap-quest-title" className="lap-quest-header__title">
        <span aria-hidden="true">{quest.themeEmoji} </span>
        {quest.title}
      </h1>
      <dl className="lap-quest-header__meta">
        <div>
          <dt>Mission</dt>
          <dd>{quest.objective}</dd>
        </div>
        <div>
          <dt>Power</dt>
          <dd>
            {quest.ability} Level {quest.difficulty}
          </dd>
        </div>
        <div>
          <dt>Reward</dt>
          <dd>+{quest.reward} Stars</dd>
        </div>
      </dl>
    </header>
  );
}
