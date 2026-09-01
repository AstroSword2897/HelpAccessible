import { useQuery } from "@tanstack/react-query";

type StarsResponse = { childId: number; balance: number };

async function fetchStarBalance(childId: number): Promise<number> {
  const res = await fetch(`/api/learn-and-play/stars?childId=${childId}`, { credentials: "include" });
  if (!res.ok) return 0;
  const data = (await res.json()) as StarsResponse;
  return data.balance ?? 0;
}

export function useLapStarBalance(childId: number, localFallback: number) {
  const query = useQuery({
    queryKey: ["lap-stars", childId],
    queryFn: () => fetchStarBalance(childId),
    enabled: childId > 0,
    staleTime: 30_000,
  });
  return query.data ?? localFallback;
}
