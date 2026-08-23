import { loadSyntheticsRunnerEnv } from "../../shared/synthetics/env";
import { provisionPool, resetNewCaregiverAccounts } from "./runner/lease";

export default async function globalSetup(): Promise<void> {
  const env = loadSyntheticsRunnerEnv();
  await provisionPool(env);
  await resetNewCaregiverAccounts(env);
}
