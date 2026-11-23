/** Package 5 (F-05): the source, time window and counting rule beside a number, from the shared metric definitions. */
import { METRIC_DEFINITIONS, metricSourceLine, type MetricId } from "@shared/metrics/metricDefinitions";

export function MetricSource({ metric, window, showMissingNote = false }: { metric: MetricId; window: string; showMissingNote?: boolean }) {
  return (
    <p className="mt-1 text-xs text-muted-foreground">
      {metricSourceLine(metric, window)}
      {showMissingNote ? <span className="block">{METRIC_DEFINITIONS[metric].missingData}</span> : null}
    </p>
  );
}
