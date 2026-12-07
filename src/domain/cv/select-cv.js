import { scoreCvAgainstJd } from './score-cv-against-jd.js';

function candidatesFrom(inventory = {}) {
  return inventory.cv_inventory?.cvs || inventory.cvs || [];
}

const PRIORITY_ORDER = { 'very-high': 0, high: 1, medium: 2, low: 3 };
const priorityRank = cv => PRIORITY_ORDER[cv?.priority] ?? 4;

// Ticked role codes are a shortlist: those CVs rank first (best match first) and the best of them is recommended.
// The other CVs follow, still in score order, so the review page can switch to one. No ticks means every CV competes.
// Inventory priority only breaks exact score ties; it never outweighs how well a CV fits the advert.
export function rankCvCandidates(
  jobDescription,
  inventory,
  preferredRoleCodes = []
) {
  const cvs = candidatesFrom(inventory);

  if (!cvs.length) {
    throw new Error('CV inventory contains no CV entries.');
  }

  const shortlist = new Set((preferredRoleCodes || []).map(code => String(code || '').trim()).filter(Boolean));
  const useShortlist = cvs.some(cv => shortlist.has(cv.role_code));

  return cvs
    .map((cv, originalIndex) => ({
      cv,
      ats: scoreCvAgainstJd(jobDescription, cv),
      shortlisted: useShortlist && shortlist.has(cv.role_code),
      originalIndex
    }))
    .sort((left, right) =>
      Number(right.shortlisted) - Number(left.shortlisted) ||
      right.ats.score - left.ats.score ||
      priorityRank(left.cv) - priorityRank(right.cv) ||
      left.originalIndex - right.originalIndex)
    .map(({ originalIndex, ...candidate }) => candidate);
}

export function selectCv(
  jobDescription,
  inventory,
  preferredRoleCodes = []
) {
  const ranked = rankCvCandidates(
    jobDescription,
    inventory,
    preferredRoleCodes
  );

  return {
    bestCv: ranked[0].cv,
    alternativeCv: ranked[1]?.cv ?? null,
    ats: ranked[0].ats
  };
}
