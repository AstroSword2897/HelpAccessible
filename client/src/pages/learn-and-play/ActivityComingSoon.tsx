import { Link, useParams } from "wouter";
import { DOMAINS, SUBDOMAINS, isDomainId, isSubdomainId } from "@shared/learn-and-play";
import { PlayLayout } from "@/components/learn-and-play/PlayLayout";
import "@/components/learn-and-play/learn-and-play.css";

/**
 * PR3 placeholder so skill-tree → activity links resolve without a hard 404.
 * Full trial loop lands in PR4 (ActivityPlay).
 */
export default function ActivityComingSoon() {
  const params = useParams<{ domainId: string; subdomainId: string }>();
  const domainId = params.domainId;
  const subdomainId = params.subdomainId;
  const domainOk = !!domainId && isDomainId(domainId);
  const subOk = !!subdomainId && isSubdomainId(subdomainId);

  return (
    <PlayLayout currentStars={0} nextMilestone={150}>
      <Link
        href={domainOk ? `/play/domain/${domainId}` : "/play"}
        className="text-sm underline"
      >
        ← Back to skill tree
      </Link>
      <h1 className="mt-4 text-2xl font-semibold">Activity coming next</h1>
      <p className="mt-2 text-sm text-slate-300">
        Quest routes resolve here. The trial loop ships in Learn &amp; Play PR4.
      </p>
      {domainOk && subOk ? (
        <p className="mt-4 text-sm text-slate-400">
          Planned path: {DOMAINS[domainId].label} → {SUBDOMAINS[subdomainId].label}
        </p>
      ) : null}
    </PlayLayout>
  );
}
