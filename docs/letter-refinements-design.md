# Cover letter refinements: design note

**Status:** confirmed by Vijay and built, 27 December 2026.
**Source:** Vijay's edits to one direct-employer letter (portal copy). The aim is for new letters to start closer to that version.

## Proposed changes

| # | Now | Proposed | Where |
|---|---|---|---|
| 1 | Strong-fit paragraph opens "I am a strong fit for the <role> role, bringing …"; "I would" is not allowed | It opens "I am a strong fit for the <role> role and would be a valued asset to the organisation, bringing …". For an agency or unknown employer: "to the team". This is the only "would" allowed in the paragraph | `structured-letter-policy.js` |
| 2 | The opening sentence shows "(LinkedIn job 4242, Leeds, England, United Kingdom)" everywhere | Portal copy only: the brackets become ", advertised on LinkedIn" for a LinkedIn advert. A vacancy reference from another site stays. Emails keep the job number, because it identifies the vacancy if the link is stripped | `portal-letter.js` |
| 3 | The opportunity-interest paragraph can list the advert's priorities back to the employer | It links the role's main demands to work Vijay has led, in one or two sentences | `structured-letter-policy.js` |
| 4 | The same percentage can appear in two bullets and look like a copying error | The prompt asks for it once, keeping the better-supported use. A local warning appears if it still repeats. No figure is removed automatically | `structured-letter-policy.js`, `evidence-bullet-policy.js` |
| 5 | A bullet such as "At Sky, PI planning I facilitated made …" passes the checks | A local warning appears when a bullet does not read "At <Organisation>, I …" | `evidence-bullet-policy.js` |
| 6 | Bullets run newest employment first | The best match for the advert comes first; the rest stay newest first | `evidence-bullet-policy.js` |

## Limits

- Change 6 uses the existing relevance score, which is based on advert wording, recency and metrics. It does not know that two employers share a sector, so it may not always choose the employer Vijay would.
- Change 1 puts a similar phrase in every letter. That is Vijay's choice of wording.

## Unchanged

- Approved scenario wording, saved letters, closings, word limits and the evidence rules.
- No new AI call, extra cost, database or schema change.

## Tests

- Node tests for each prompt rule, portal opening (plain and HTML), both warnings and the bullet order.
- `letter-formatting-rules.md` sections 2, 3, 4 and 11 are updated in the same change.

## Answers from Vijay (27 December 2026): yes to both

1. Should the "valued asset" phrase go in every letter? Recommended: yes, as you asked for it.
2. Should the best match come first in the bullets (change 6)? Recommended: yes. This replaces the agreed newest-first rule for the first bullet only.
