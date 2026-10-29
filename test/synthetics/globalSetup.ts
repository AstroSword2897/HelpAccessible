import { loadSyntheticsRunnerEnv } from "../../shared/synthetics/env";
import { provisionPool, resetNewCaregiverAccounts, sweepAccounts } from "./runner/lease";

export default async function globalSetup(): Promise<void> {
  const env = loadSyntheticsRunnerEnv();
  await provisionPool(env);
  await resetNewCaregiverAccounts(env);
  // SYN-2: accounts an earlier run left behind (disposable, or signup accounts over an hour old).
  await sweepAccounts(env);
}
