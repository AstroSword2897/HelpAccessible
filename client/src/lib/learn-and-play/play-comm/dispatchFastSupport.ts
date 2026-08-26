import type { DefaultSupportTrayItem } from "@shared/learn-and-play/play-comm";
import type { LearnerSupportAction } from "@shared/instructional-safety/learnerSupportActions";
import { postFunctionalSupportEvent } from "./postFunctionalSupportEvent";

export async function dispatchFastSupport(args: {
  item: DefaultSupportTrayItem;
  childId: string;
  sessionId: string;
  onLearnerSupport?: (action: LearnerSupportAction) => void;
}): Promise<"learner_support" | "functional_support"> {
  if (args.item.learnerSupportAction) {
    args.onLearnerSupport?.(args.item.learnerSupportAction);
    return "learner_support";
  }
  await postFunctionalSupportEvent({
    eventType: "functional_support_requested",
    childId: args.childId,
    sessionId: args.sessionId,
    responseId: args.item.id,
    modality: "direct_touch",
    initiatedBy: "child",
    timestamp: new Date().toISOString(),
  });
  return "functional_support";
}
