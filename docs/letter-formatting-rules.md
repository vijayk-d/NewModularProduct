# Letter and email formatting rules

**Status:** current rules on master `90d84e9`, 11 December 2026. They were agreed with Vijay across sessions from November to December 2026, and are written down here so they survive once those sessions are archived.
**Source of truth:** the code named in each section. If this document and the code differ, the code is what runs. Fix the difference in the same change, and never silently change agreed wording: Vijay owns it.

## 1. Principles (apply to every letter, reply and email)

- **Evidence-led.** Every fact (employer, metric, tool, scale, sector, certification, clearance, years) comes from the selected CV, the approved evidence library or the owner certifications. Never invent or inflate anything, and never move a claim from one employer to another. Missing measures stay missing.
- **First person, British English, professional and restrained.** No generic enthusiasm, superlatives, keyword lists, dense acronym strings, or "the CV records…"-style commentary.
- **The advertiser may be an agency.** Never infer the client. Never present an agency's values as the client's.
- **Excluded:** Micro1 AI/LLM training-programme work never appears as a claim.
- **Scenario wording is owner data.** It is not rewritten silently.
- **No URLs, citations, Markdown, HTML, headings or warnings in generated prose.** Warnings go in the separate warnings field.

Code: `src/application/senior-cover-letter-instructions.js`, `src/application/cover-letter-quality-v2.js` (used when the Cover-letter quality V2 toggle is on), `src/application/role-focused-letter-policy.js`.

## 2. Structure of an outreach (Gmail) letter

In order, without section headings:

1. **Greeting:** `Dear {{firstname}},`, personalised per recipient.
2. **Application line:** "I am applying for the … opportunity …" with the advert link (`Role details:`). It is composed locally.
3. **Proactive line** (agreed 7 December), composed locally:
   - normal: "Alongside the online application, I am taking the proactive step of reaching out directly, as I find a personal introduction the best way to start a conversation."
   - public sector: "Alongside my application through the formal process, I am writing separately as a courtesy introduction; I fully respect that the selection will follow the published criteria."
4. **Opportunity interest:** a specific reason this role interests Vijay, linking its main demands to work he has led, in one or two sentences. It does not list the advert back to the employer or repeat "I am applying".
5. **Evidence bullets:** see section 3.
6. **Employer alignment:** one selected, source-backed priority or value of the direct employer, or the advert's explicit priorities. For an agency or an unknown employer, Vijay's approved professional values.
7. **Early-weeks paragraph:** only when asked for on that application. It names three role-specific focus areas to understand, discuss and agree with the team, with no targets or guarantees.
8. **Strong-fit paragraph:** always included. See section 4.
9. **Clearance line:** only when the advert asks for clearance or vetting. It comes after the strong-fit paragraph, uses the wording from Vijay's recorded clearance, and never presents a past or eligible status as current clearance.
10. **Audience closing:** see section 5. Composed locally.
11. **Sign-off:** `Warm regards,` then the candidate name. The Gmail signature is added by the existing signature step; the AI never writes a signature or contact block.

Code: `src/application/structured-letter-policy.js` (`letterStructurePolicy`, `STRUCTURED_LETTER_INSTRUCTIONS`), `src/domain/cover-letter/outreach-closing.js`, `src/application/compose-outreach-letter.js`.

## 3. Evidence bullets

- Each bullet starts with the literal `•` and a space, and takes the form "At <Organisation>, I …".
- There are two to four bullets: **at most four organisations**, one bullet per organisation, with the most relevant organisations for the advert first. The best match for the advert comes first; the rest are newest employment first (27 December 2026).
- **At most two scenarios per employer.** Two scenarios for the same organisation are joined into one sentence.
- **Each bullet is about 40 words, and at most 45.** A longer bullet is flagged live in the editor and after polishing.
- **The same percentage is not used in two bullets.** A repeat is flagged after polishing, never removed automatically.
- A bullet that does not read "At <Organisation>, I …" is flagged after polishing.
- Evidence with no employer is left out, with a warning (it cannot be placed).
- The picker suggests up to four employers from the advert, role and sector, and pre-ticks them only when nothing is ticked yet.
- Bullets show achievements. The strong-fit paragraph must not repeat them.

Code: `src/application/evidence-bullet-policy.js` (`MAX_EVIDENCE_BULLETS = 4`), `src/domain/cover-letter/letter-quality-policy.js` (`MAX_BULLET_WORDS = 45`).

## 4. Strong-fit paragraph

- One plain paragraph of **at most 110 words**. It comes after the bullets (and after the early-weeks paragraph if there is one), and before the clearance line (if any) and the closing.
- It opens with the wording agreed on 27 December 2026: "I am a strong fit for the <confirmed role> role and would be a valued asset to the organisation, bringing …". For an agency or unknown employer it says "to the team".
- At least **two concrete evidenced specifics**: a named tool, method or framework together with the result, scale or sector it served.
- It **adds evidence the bullets do not use**. It never restates or paraphrases a bullet's achievement, figure or result.
- Present and past tense only, with no "I would" or "I will" plans. "Would be a valued asset" in the opening is the only exception.
- It ends with **up to three of the most relevant certifications**, named exactly as recorded.
- If Vijay holds SAFe SPC, the practice is called "SAFe", never "SAFe-inspired".

Code: `STRONG_FIT_INSTRUCTION`, `STRONG_FIT_SHAPE` and `STRONG_FIT_MAXIMUM_WORDS` in `structured-letter-policy.js`; local repeat check in the review flow.

## 5. Closings by audience (wording agreed 1 and 7 December)

| Audience | Closing |
|---|---|
| Direct employer | "I would value twenty minutes to talk through your delivery priorities and where I could add most. If someone else is leading this hire, I would be grateful if you could point me their way." It is followed by one of two thank-you lines, chosen per role and organisation so a re-polished letter keeps the same one. |
| Recruitment agency | "Even if this role is not the right match, I would welcome a conversation about similar delivery roles you are working on. …" followed by thanks and an invitation to connect on LinkedIn. |
| Public sector | "I look forward to the next stage of the process and would welcome the opportunity to expand on these examples at interview." It never asks to go round fair and open competition. |

The public sector is recognised narrowly: a public-body name (for example NHS, HMRC, the Home Office or a council), or recruitment signals such as Civil Service Jobs or Success Profiles. A private firm that only mentions clearance or the NHS as a client is not public sector.

Code: `src/domain/cover-letter/outreach-closing.js`.

## 6. Names and capitals

- **Write every organisation name in normal case, as the organisation writes it** (for example Rolls-Royce, LexisNexis Risk Solutions, Sky, Vanquis Bank), even when the evidence shows it in capitals. Capitals are kept only for real acronyms (NHS, BP).
- An all-capitals copy of the application's organisation name in the AI's text is put back to the correct spelling (`restoreOrganisationCase`).
- Outdated rule, still in `senior-cover-letter-instructions.js` (used only when Quality V2 is off): "employers in UPPER-CASE". The normal-case rule replaced it on 30 November. Align that file the next time it is touched.

## 7. Length

| Mode | Target | Maximum |
|---|---|---|
| Standard | 300–400 words | 400 |
| Extended (chosen explicitly) | 450–500 words | 500 |
| Custom | 150–700 words, in steps of 25 | the chosen figure |

- The count covers the whole visible letter: greeting, opening, body, closing and name. It does not count the subject, the Gmail signature or hidden link addresses.
- Under the target is a note only. Never pad.
- Over the maximum blocks automatic acceptance and sending, unless "Allow over the word limit" is ticked. The box is ticked on every page load; untick it before polishing to refuse a letter over the limit. A letter kept this way is never applied without Vijay: automation stops and asks for a length check first. Nothing is ever truncated or retried.
- Aim for three or four narrative paragraphs, and for one page under the export template. Page fit shows "not checked" unless it has really been checked. Never shrink the font to make a letter fit.

Code: `src/domain/cover-letter/letter-quality-policy.js`.

## 8. Keywords and highlights

- The Keywords panel highlights **at most five phrases, one per paragraph, never the job title or employer names**, stopping at commas. It highlights the first use of each requirement.
- Polishing may work in essential missing requirements once each, only where the evidence supports them, without stuffing.
- The AI returns at most eight highlight phrases that occur word for word in the letter.

## 9. Tone

- Selected tone, defaulting to professional, restrained and evidence-led.
- The tone advisor suggests a tone with its reasons. It only sets the tone inside **Automate**, and only when Vijay has not picked one for that application. Everywhere else it is advice.
- The tone check of polished letters raises separate flags, never quality warnings.

## 10. Subject and email presentation

- A newly generated subject is one editable line **beginning with an underscore**. Subjects Vijay saved by hand are never overwritten.
- A reply to a recruiter's emailed advert uses that thread's subject and is drafted in their own Gmail thread.
- Outgoing HTML has a pale sky-blue backdrop (`#f3f9ff`) around the approved body. Highlights, signature, plain text and attachments are unchanged. Styling happens before the message is frozen and hashed.
- LinkedIn links in emails are signed tracker links when link tracking is on, with the footnote wording set in `.env`.

## 11. Career-portal copy (Export pack)

- The greeting becomes "Dear Hiring Manager/Talent Recruiter,".
- For a LinkedIn advert, the job number and location in the opening become "advertised on LinkedIn". Emails keep them.
- The proactive line and the redirection closings (direct employer, agency and the older "I appreciate the convenience of ATS-based applications…") are removed. The public-sector closing stays.
- Each top-level bullet list has one empty line before and after it. Bold, italic, underline, highlights and links are kept.
- The letterhead is the template's first two body paragraphs. The template has no Word page header or footer, fields, text boxes, pictures or lists.
- Only the exported copy changes. The saved letter and the Gmail letter are not changed.

Code: `src/domain/cover-letter/portal-letter.js`; [cover-letter-template.md](cover-letter-template.md).

## 12. Lists in the editor

- Literal `• ` lines become native lists in the editor. Adjacent items are grouped, and no list is inferred from plain prose.
- Stacked automatic blank lines around new lists are removed. Blank lines Vijay added himself stay.

## 13. Reply assistant emails

- Evidence-led answers to what the recruiter actually asked, by topic. The greeting uses the recruiter's first name.
- "I have now applied online" wording is used when Vijay has applied after their message.
- Follow-ups after an interview, an application or a rejection follow the same evidence rules, and are only ever drafted, never sent automatically.
