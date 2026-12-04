/**
 * The single source of truth for who Chandan is on this site. Edit profile.json, not the
 * components. Merged-PR and library counts are derived from the openSource array in app.ts.
 */
import data from './profile.json';
import derived from './derived.json';
import { buildContext, checkClaims, fill, isConfirmed, numberWord, resolveClaims } from './profile-context.mjs';

export const PROFILE = data;
export { numberWord };
export type Profile = typeof data;

/**
 * Every product number the site quotes (tests, agents, languages, latency, cost).
 * Derived values are computed here so they cannot drift: the test total is the sum of the
 * per-project counts, and the seconds are also available as a word for prose.
 */
const f = data.facts;
export const FACTS = {
  ...f,
  tests: { ...f.tests, total: f.tests.aura + f.tests.bench, secondsWord: numberWord(f.tests.seconds) },
  latency: { ...f.latency, cutPercent: Math.round((1 - f.latency.afterSeconds / f.latency.beforeSeconds) * 100) },
};

/** The public claims ("360+", "29+"): from profile.json, or derived from the openSource array when set to "auto". */
export const CLAIMS = resolveClaims(data, derived);

export interface OssCounts { prs: number; libs: number }

/** Everything the templates need that depends on the live openSource count. */
export function makeProfile(openSource: readonly { repo: string }[]) {
  const oss: OssCounts = { prs: openSource.length, libs: new Set(openSource.map(o => o.repo)).size };
  const ctx = buildContext(PROFILE, oss);
  const problems = checkClaims(PROFILE, oss);
  if (problems.length) console.warn('[profile] ' + problems.join('; '));
  return {
    oss,
    ctx,
    /** Replace {{tokens}} (e.g. {{claimPRs}}, {{liveProducts}}, {{academicStatus}}) in a copy string. */
    t: (s: string) => fill(s, ctx),
    confirmed: isConfirmed(PROFILE.education.graduate),
  };
}
