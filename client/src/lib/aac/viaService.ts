export function isAacViaService(): boolean {
  const raw = import.meta.env.VITE_AAC_VIA_SERVICE;
  return raw === "1" || raw === "true" || raw === "yes" || raw === "on";
}

export function aacTabletEventsIngestPath(): string {
  return isAacViaService() ? "/api/aac/v1/tablet-events" : "/api/tablet/events";
}

export function aacBoardsPath(childId: number): string {
  return `/api/aac/v1/boards?childId=${childId}`;
}
