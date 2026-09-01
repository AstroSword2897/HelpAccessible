import { isProductionRuntime } from "../storage";

export function assertObjectStorePolicy(): void {
  if (!isProductionRuntime()) return;
  if (!process.env.OBJECT_STORE_BUCKET?.trim()) {
    throw new Error(
      "OBJECT_STORE_BUCKET is required in production. Local filesystem object store is not allowed.",
    );
  }
}
