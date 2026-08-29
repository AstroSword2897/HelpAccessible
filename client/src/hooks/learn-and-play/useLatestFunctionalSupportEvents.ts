import { useQuery } from "@tanstack/react-query";
import { fetchLatestFunctionalSupportEvents } from "@/lib/learn-and-play/play-comm/fetchFunctionalSupportEvents";

export function useLatestFunctionalSupportEvents(childId: number | null) {
  return useQuery({
    queryKey: ["playCommFunctionalSupportEvents", childId],
    enabled: childId != null,
    queryFn: () => fetchLatestFunctionalSupportEvents(childId!),
    refetchInterval: 4_000,
    staleTime: 2_000,
  });
}
