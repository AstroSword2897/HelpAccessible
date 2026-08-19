import { z } from "zod";

export const learnerSupportActionSchema = z.enum([
  "break_requested",
  "stop_requested",
  "simpler_activity_requested",
  "different_activity_requested",
  "repeat_requested",
  "more_time_requested",
  "help_requested",
]);
export type LearnerSupportAction = z.infer<typeof learnerSupportActionSchema>;

export const learnerSupportSourceSchema = z.enum(["talk", "learn", "play", "routine"]);
export type LearnerSupportSource = z.infer<typeof learnerSupportSourceSchema>;
