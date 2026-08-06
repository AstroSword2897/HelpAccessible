/** Client/localStorage key prefix — always include childId for shared-device isolation. */
export function storageKeyForChild(childId: number, suffix: string): string {
  return `auxel_lap_v1:${childId}:${suffix}`;
}
