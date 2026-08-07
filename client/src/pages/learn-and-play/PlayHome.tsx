import { Redirect } from "wouter";

/**
 * Canonical Play UX lives on the child tablet Play tab.
 * Keep `/play` as a stable entry that lands there.
 */
export default function PlayHome() {
  return <Redirect to="/child?mode=games" />;
}
