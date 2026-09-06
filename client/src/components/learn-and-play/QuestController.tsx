import type { ReactNode } from "react";
import type {
  ActivityDefinition,
  QuestMetadata,
  GrowthEvent,
} from "@shared/learn-and-play";
import { QuestHeader } from "./QuestHeader";
import { HelpEnergyMeter } from "./HelpEnergyMeter";
import { TrialCanvas } from "./TrialCanvas";
import { RewardToast } from "./RewardToast";
import { LevelUpModal } from "./LevelUpModal";
import type { HelpLevel } from "@shared/learn-and-play";

interface QuestControllerProps {
  quest: QuestMetadata;
  activity: ActivityDefinition;
  helpLevel: HelpLevel;
  busy: boolean;
  error: string | null;
  lastGrowth: GrowthEvent | null;
  childId?: number | null;
  onNeedHint: () => void;
  onTrialComplete: (result: {
    selectedOptionId: string;
    correct: boolean;
    firstResponseLatencyMs: number;
  }) => void;
  onDismissReward: () => void;
  onCollectLevelUp: () => void;
  children?: ReactNode;
}

/**
 * Thin quest shell: header → help → activity render → rewards / level-up.
 * ActivityPlay owns session state; this owns presentation order.
 */
export function QuestController({
  quest,
  activity,
  helpLevel,
  busy,
  error,
  lastGrowth,
  childId,
  onNeedHint,
  onTrialComplete,
  onDismissReward,
  onCollectLevelUp,
  children,
}: QuestControllerProps) {
  const showReward = lastGrowth && !lastGrowth.levelUp;
  const levelUp = lastGrowth?.levelUp ?? null;
  const capability = lastGrowth?.capabilityUpdate;

  return (
    <div className="lap-quest-controller">
      <QuestHeader quest={quest} />
      {error ? <p className="text-rose-300">{error}</p> : null}
      <div className="my-3">
        <HelpEnergyMeter currentLevel={helpLevel} />
      </div>
      {children}
      <p className="mb-3 text-sm">{activity.interaction.prompt}</p>
      <TrialCanvas
        choices={activity.interaction.options}
        disabled={busy || !!lastGrowth}
        childId={childId}
        onComplete={onTrialComplete}
      />
      <div className="mt-3 flex gap-2">
        <button
          type="button"
          className="rounded border px-2 py-1 text-xs"
          disabled={busy || !!lastGrowth}
          onClick={onNeedHint}
        >
          Need a hint
        </button>
      </div>
      {showReward ? (
        <RewardToast
          reward={lastGrowth.rewardEvent}
          achievementTitle={lastGrowth.achievement?.title}
          onDismiss={onDismissReward}
        />
      ) : null}
      {levelUp && capability ? (
        <LevelUpModal
          fromLevel={levelUp.fromLevel}
          toLevel={levelUp.toLevel}
          domainLabel={quest.domainLabel}
          powerName={capability.unlockedAbility}
          starsBonus={levelUp.starsToAward}
          onCollect={onCollectLevelUp}
        />
      ) : null}
    </div>
  );
}
