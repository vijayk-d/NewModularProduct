import { createRecruiterContact } from "./recruiter-contact.js";
import { normaliseRecruiterContact } from "./normalise-recruiter-contact.js";
import { peopleSearchOrganisation, roleNamesOrganisation } from "../domain/outreach/people-search-scope.js";

export function createRecruiterContactImportService({ contactStore }) {
  return {
    async import({ sourceUrl, emailDomain, recruiters }) {
      if (!Array.isArray(recruiters) || recruiters.length === 0) {
        throw new Error("No recruiter contacts were supplied.");
      }

      const organisationId = deriveOrganisationId({
        emailDomain,
        sourceUrl
      });

      // A global people search also returns people who only mention the organisation: keep those whose role names it.
      const organisation = peopleSearchOrganisation(sourceUrl);
      const inScope = organisation
        ? recruiters.filter((recruiter) => roleNamesOrganisation(recruiter?.role, organisation))
        : recruiters;
      const notAtOrganisation = recruiters.length - inScope.length;

      if (!inScope.length) {
        return {
          ok: true,
          organisationId,
          imported: 0,
          duplicates: 0,
          total: 0,
          notAtOrganisation
        };
      }

      const incomingContacts = inScope.map((recruiter) =>
        createRecruiterContact(
          normaliseRecruiterContact(recruiter, { organisationId })
        )
      );

      const result = await contactStore.upsertMany({
        organisationId,
        incomingContacts
      });

      return {
        ok: true,
        organisationId,
        imported: result.imported,
        duplicates: result.duplicates,
        total: result.imported + result.duplicates,
        notAtOrganisation
      };
    }
  };
}

function deriveOrganisationId({ emailDomain, sourceUrl }) {
  if (emailDomain) {
    return `domain:${String(emailDomain)
      .toLowerCase()
      .replace(/^https?:\/\//, "")
      .replace(/^www\./, "")
      .split("/")[0]
      .trim()}`;
  }

  try {
    const hostname = new URL(sourceUrl).hostname
      .toLowerCase()
      .replace(/^www\./, "");

    if (hostname === "linkedin.com") {
      return "domain:linkedin.com";
    }

    if (hostname) {
      return `domain:${hostname}`;
    }
  } catch {
    // Fall through to the unknown organisation identifier.
  }

  return "unknown:linkedin-import";
}
