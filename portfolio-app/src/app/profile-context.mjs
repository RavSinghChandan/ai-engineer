// Shared by the Angular app (via profile.ts) and by scripts/build-profile.mjs, so the
// website, the SEO tags and both CVs are all worded from the same function.

const WORDS = ['Zero', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten'];

/** A small whole number as a lowercase word for prose ("four"), or the digits when it is large. */
export function numberWord(n) {
  return (WORDS[n] ?? String(n)).toLowerCase();
}

/**
 * The public claims. A number is used as written; "auto" follows the evidence so nothing is
 * bumped by hand: PRs are rounded DOWN to the nearest ten, libraries are the exact count.
 */
export function resolveClaims(profile, oss) {
  const pick = (v, evidence, round) => (v === 'auto' ? Math.floor(evidence / round) * round : v);
  return { mergedPRs: pick(profile.claims.mergedPRs, oss.prs, 10), libraries: pick(profile.claims.libraries, oss.libs, 1) };
}

/** Replace {{token}} placeholders. An unknown token is a bug, so it throws. */
export function fill(template, ctx) {
  return template.replace(/\{\{(\w+)\}\}/g, (_, key) => {
    if (!(key in ctx)) throw new Error(`profile: unknown token {{${key}}} in "${template.slice(0, 60)}"`);
    return String(ctx[key]);
  });
}

/** True once a status is anything other than an applicant (admission officially confirmed). */
export function isConfirmed(grad) {
  return !/applicant/i.test(grad.status);
}

/** True only once classes have begun (Candidate / Pursuing): the point where affiliation is accurate. */
export function isEnrolled(grad) {
  return /candidate|pursuing/i.test(grad.status);
}

/**
 * @param profile the parsed profile.json
 * @param oss     { prs, libs }: the real counts, derived from the openSource array
 */
export function buildContext(profile, oss) {
  const g = profile.education.graduate;
  const live = profile.products.length;
  const dates = g.startDate && g.expectedCompletion ? `${g.startDate} – ${g.expectedCompletion}` : g.startDate ? `From ${g.startDate}` : '';
  const from = g.startDate ? `, from ${g.startDate}` : '';
  const academicShort = `${g.status}, ${g.fieldShort}, ${g.institutionShort}`;
  return {
    name: profile.person.name,
    roleTitle: profile.role.title,
    employer: profile.role.employer,
    team: profile.role.team,
    focus: profile.role.focus,
    years: profile.role.yearsExperience.replace('+', ''),
    yearsPlus: profile.role.yearsExperience,
    liveProducts: live,
    liveProductsWord: WORDS[live] ?? String(live),
    productNames: profile.products.map(p => p.name).join(', '),
    prs: oss.prs,
    libs: oss.libs,
    claimPRs: `${resolveClaims(profile, oss).mergedPRs}+`,
    claimLibs: `${resolveClaims(profile, oss).libraries}+`,
    academicStatus: g.status,
    academicShort,
    academicDates: dates,
    academicSentence: `${g.institutionShort}: ${g.degreeShort} in ${g.field}. ${g.status}${from}.`,
    iitpLine: `${g.degreeShort} in ${g.field}, ${g.institutionShort}`,
    iitpStatusLine: `${g.status}${from}`,
    institutionShort: g.institutionShort,
  };
}

/** The public claims ("350+", "28+") must never exceed what the repo evidences. */
export function checkClaims(profile, oss) {
  const problems = [];
  const c = resolveClaims(profile, oss);
  if (oss.prs < c.mergedPRs) problems.push(`claims.mergedPRs=${c.mergedPRs} but only ${oss.prs} PRs are listed in openSource`);
  if (oss.libs < c.libraries) problems.push(`claims.libraries=${c.libraries} but only ${oss.libs} libraries are listed in openSource`);
  const g = profile.education.graduate;
  if (!isConfirmed(g) && (g.startDate || g.expectedCompletion)) problems.push('education.graduate has dates while status is still an applicant: dates must be verified first');
  return problems;
}
