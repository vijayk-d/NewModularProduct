import { test as base, expect } from "@playwright/test";
import { once } from "node:events";
import { mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { createLocalServer } from "../../src/interfaces/http/create-local-server.js";
import { createRecruiterContactStore } from "../../src/application/recruiter-contact-store.js";
import {createOutreachRepository} from "../../src/infrastructure/outreach/sqlite-outreach-repository.js";
import {createDurableReviewStore,createMemoryReviewRepository} from "../../src/application/durable-review-store.js";

// The polish gate blocks queueing an unpolished letter; these specs tick the per-application override in the banner.
async function allowUnpolished(page) {
  await expect(page.locator('#letter-gate')).toContainText('Draft and Send are blocked');
  const saved = page.waitForResponse(r => /\/letter-gate$/.test(r.url()) && r.request().method() === 'POST');
  await page.locator('#send-without-polish').check();
  expect((await saved).status()).toBe(200);
  await expect(page.locator('#letter-gate')).toContainText('Sending without polishing');
}

// Targeted contact ticks are off unless a test switches them on (the server runs in this process).
let targetingOn = false;
const test = base.extend({
  app: async ({}, use) => {
    const directory = await mkdtemp(path.join(os.tmpdir(), "contact-browser-"));
    const store = createRecruiterContactStore({
      filePath: path.join(directory, "contacts.json")
    });

    const makeContact = (id, organisationId = "domain:twinstream.com", overrides = {}) => ({
      id,
      organisationId,
      firstName: "Test",
      lastName: id,
      fullName: `Test ${id}`,
      role: "Delivery Consultant", // not a suggested role, so nothing is ticked for you in these selection tests
      linkedinUrl: `https://www.linkedin.com/in/browser-${id}`,
      source: "linkedin-visible",
      emailDomain: "twinstream.com",
      selectedEmail: `test.${id}@twinstream.com`,
      emailCandidates: [
        `test.${id}@twinstream.com`,
        `${id}.test@twinstream.com`
      ],
      linkedApplicationReviewIds: [],
      ...overrides
    });

    await store.upsertMany({
      organisationId: "domain:twinstream.com",
      incomingContacts: [
        makeContact("selected"),
        makeContact("unselected"),
        makeContact("other", "domain:other-company.test"),
        makeContact("linked", "domain:twinstream.com", {
          emailSource: "inferred"
        })
      ]
    });

    const cv = { role_code: "PM", role_name: "Project Manager", local_path: "PM/fixture.pdf" };
    const outreachRepository=createOutreachRepository({filePath:":memory:"});
    const reviews=createDurableReviewStore(createMemoryReviewRepository());
    const proposal={draft:"Proposed browser regression draft."};
    const server = createLocalServer({
      targetingEnabled: () => targetingOn,
      recruiterContactStore: store,
      outreachRepository,
      applicationReviewStore:reviews,
      prepareApplication: async () => ({
        jobDescription: { role: "Project Manager", location: "London" },
        recommendation: {
          bestCv: cv,
          alternativeCv: null,
          ats: { score: 75 }
        },
        rankedCvs: [{ cv, ats: { score: 75 } }],
        coverLetter: {
          subject: "Browser regression application",
          plainText: "Dear {{firstname}},\n\nOriginal browser regression draft.\n\nWarm regards,\nTest Candidate"
        }
      }),
      researchOrganization: async () => ({
        status: "found",
        summary: "Synthetic research summary.",
        companyValues: ["Collaboration"],
        sources: [],
        provider: "fake",
        researchedAt: "2026-10-09T12:00:00Z",
        emailDomainResearch: {
          emailDomain: "twinstream.com",
          confidence: "high",
          reasoning: "Synthetic browser fixture.",
          evidence: []
        }
      }),
      coverLetterRefinementPort: {
        refine: async () => ({
          proposedDraft: proposal.draft,
          warnings: []
        })
      }
    });

    server.listen(0, "127.0.0.1");
    await once(server, "listening");
    const baseUrl = `http://127.0.0.1:${server.address().port}`;

    try {
      await use({ baseUrl, store, reviews, proposal });
    } finally {
      server.closeAllConnections();
      await new Promise((resolve, reject) =>
        server.close((error) => error ? reject(error) : resolve())
      );
      outreachRepository.close();
      await rm(directory, { recursive: true, force: true });
    }
  }
});

async function prepare(page, app) {
  await page.goto(app.baseUrl);
  await page.locator('[name="jobTitle"]').fill("Project Manager");
  await page.locator('[name="organisationName"]').fill("TwinStream");
  await page.locator('[name="organisationUrl"]').fill(
    "https://www.linkedin.com/company/twinstream/"
  );
  await page.locator('[name="jobDescriptionText"]').fill(
    "Synthetic project management vacancy for browser regression."
  );

  await Promise.all([
    page.waitForNavigation(),
    page.getByRole("button", { name: "Generate application", exact: true }).click()
  ]);

  const reviewId = await page.locator('input[name="reviewId"]').first().inputValue();
  // This fixture explicitly reimports its synthetic contacts for the new review.
  const refreshed = await app.store.upsertMany({
    organisationId: "domain:twinstream.com",
    incomingContacts: await app.store.listAll()
  });
  expect(refreshed.imported).toBe(0);
  expect(refreshed.duplicates).toBe(4);
  await expect(page.locator('.simple-contact-status')).toBeAttached();
  await page.evaluate(async id => {
    const {refreshImportedContacts} = await import('/review-page.js');
    await refreshImportedContacts(id);
  }, reviewId);
  await expect(page.locator(".available-imported-contacts-body")).toBeVisible();
  return reviewId;
}

function availableRow(page, id) {
  return page.locator(".available-imported-contacts-body tr").filter({
    has: page.locator(`input.contact-link-checkbox[value="${id}"]`)
  }).first();
}

async function clickDeleteAndWait(page, buttonName) {
  const completed = page.waitForResponse((response) =>
    response.url().endsWith("/api/recruiter-contacts/delete") &&
    response.request().method() === "POST"
  );
  await page.getByRole("button", { name: buttonName, exact: true }).click();
  const response = await completed;
  expect(response.status()).toBe(200);
  const payload = await response.json();
  expect(payload.ok).toBe(true);
  return payload;
}

test("delete selected then clear displayed works without researching or saving a domain", async ({ page, app }) => {
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));

  const reviewId = await prepare(page, app);
  await app.store.linkToReview({ reviewId, contactIds: ["linked"] });

  await page.getByRole("button", { name: "Refresh contacts", exact: true }).click();
  await expect(availableRow(page, "linked")).toHaveCount(0);

  await availableRow(page, "selected").locator("input[type=checkbox]").check();
  const deleted = await clickDeleteAndWait(page, "Delete selected");

  expect(deleted.deleted).toBe(1);
  await expect(availableRow(page, "selected")).toHaveCount(0);
  await expect(availableRow(page, "unselected")).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Delete selected", exact: true })
  ).toBeEnabled();

  page.once("dialog", (dialog) => dialog.accept());
  const cleared = await clickDeleteAndWait(page, "Clear imported contacts");

  expect(cleared.deleted).toBe(2);
  await expect(page.locator(".available-imported-contacts-body tr")).toHaveCount(0);
  await expect(
    page.getByRole("button", { name: "Clear imported contacts", exact: true })
  ).toBeEnabled();

  expect((await app.store.listAll()).map((contact) => contact.id)).toEqual(["linked"]);
  expect(errors).toEqual([]);
});

test("cancelling clear sends no deletion request and preserves contacts", async ({ page, app }) => {
  await prepare(page, app);
  let deleteRequests = 0;
  page.on("request", (request) => {
    if (request.url().endsWith("/api/recruiter-contacts/delete")) {
      deleteRequests += 1;
    }
  });

  const dismissed = new Promise((resolve) => {
    page.once("dialog", async (dialog) => {
      await dialog.dismiss();
      resolve();
    });
  });

  await page.getByRole("button", {
    name: "Clear imported contacts",
    exact: true
  }).click();
  await dismissed;

  await expect(page.locator(".available-imported-contacts-body tr")).toHaveCount(8);
  expect(deleteRequests).toBe(0);
  expect((await app.store.listAll()).length).toBe(4);
});

test("research polish and apply preserve contacts, email layout and saved domain", async ({ page, app }) => {
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));

  const reviewId = await prepare(page, app);
  await app.store.linkToReview({ reviewId, contactIds: ["linked"] });

  await Promise.all([
    page.waitForNavigation(),
    page.getByRole("button", { name: "Research organisation", exact: true }).click()
  ]);

  await expect(page.locator(".available-imported-contacts-body")).toBeVisible();
  await expect(page.locator(".linked-imported-contacts-body")).toBeVisible();
  await expect(page.locator("#email-domain-input")).toHaveValue("twinstream.com");

  await page.locator("#email-domain-input").fill("manual-company.test");
  await page.getByRole("button", { name: "Save domain", exact: true }).click();
  await expect(page.locator("#email-domain-status")).toHaveText(
    "Domain saved for this active review."
  );

  for (const buttonName of ["Polish cover letter", "Use proposal as current draft"]) {
    if(buttonName==="Polish cover letter")page.once("dialog",dialog=>dialog.accept());
    await Promise.all([
      page.waitForNavigation(),
      page.getByRole("button", { name: buttonName, exact: true }).click()
    ]);

    await expect(page.locator(".available-imported-contacts-body")).toBeVisible();
    await expect(page.locator(".linked-imported-contacts-body")).toBeVisible();
    await expect(page.locator("#email-domain-input")).toHaveValue("manual-company.test");
  }

  await page.getByRole("button", { name: "Refresh contacts", exact: true }).click();
  const row = availableRow(page, "selected");
  await expect(row.locator("td")).toHaveCount(5);
  await expect(row.locator(".contact-role-cell")).toHaveCount(1);
  await expect(row.locator(".contact-email-cell")).toHaveCount(1);
  await expect(page.locator('.available-imported-contacts-body tr[data-contact-id="selected"] .candidate-email')).toHaveCount(2);
  await expect(row.locator(".candidate-email")).toHaveValue("test.selected@twinstream.com");
  await expect(row).not.toContainText("(inferred)");
  expect(errors).toEqual([]);
});

test("an unpolished letter is refused with a message right under the Link and add button", async ({ page, app }) => {
  await prepare(page, app);
  await availableRow(page, "selected").locator("input[type=checkbox]").check();
  const queued = page.waitForResponse(r=>r.url().endsWith('/api/outreach-queue/link-and-add')&&r.request().method()==='POST');
  const button = page.getByRole('button',{name:/^Link and add selected to queue/});
  await button.click();
  expect((await queued).status()).toBe(409);
  const status = page.locator('.simple-contact-status');
  await expect(status).toContainText('This letter has not been polished');
  await expect(status).toBeInViewport();
  const [b, s] = [await button.boundingBox(), await status.boundingBox()];
  expect(s.y - (b.y + b.height)).toBeLessThan(80);
  await expect(availableRow(page, "selected")).toBeVisible();
});

test("link selected moves only the checked row and retains the page sections", async ({ page, app }) => {
  const reviewId = await prepare(page, app);
  await availableRow(page, "selected").locator("input[type=checkbox]").check();

  await allowUnpolished(page);
  const queued = page.waitForResponse(r=>r.url().endsWith('/api/outreach-queue/link-and-add')&&r.request().method()==='POST');
  await page.getByRole('button',{name:/^Link and add selected to queue/}).click();
  expect((await queued).status()).toBe(200);
  await expect(page.locator('.simple-contact-status')).toContainText('1 new;');
  // The row just added to the outreach queue arrives ticked, ready for Draft, Send or Schedule.
  await expect(page.locator('.outreach-queue-checkbox')).toHaveCount(1);
  await expect(page.locator('.outreach-queue-checkbox')).toBeChecked();

  await expect(availableRow(page, "selected")).toHaveCount(0);
  await expect(availableRow(page, "unselected")).toBeVisible();
  await expect(page.locator('.linked-imported-contacts-body tr[data-contact-id="selected"] .candidate-first').first()).toHaveValue("Test");
  await expect(page.locator('.linked-imported-contacts-body tr[data-contact-id="selected"] .candidate-last').first()).toHaveValue("selected");
  await expect(page.locator("#email-domain-input")).toBeVisible();

  const selected = (await app.store.listAll()).find((contact) => contact.id === "selected");
  expect(selected.linkedApplicationReviewIds).toEqual([reviewId]);
});


test("saving a domain refreshes linked emails without losing local draft edits", async ({ page, app }) => {
  const reviewId = await prepare(page, app);
  await app.store.linkToReview({ reviewId, contactIds: ["linked"] });

  await Promise.all([
    page.waitForNavigation(),
    page.getByRole("button", { name: "Research organisation", exact: true }).click()
  ]);

  const localDraft = "Local draft edit must survive saving the domain.";
  await page.locator("#cover-letter-draft").fill(localDraft);

  for (const domain of ["first-company.test", "second-company.test"]) {
    await page.locator("#email-domain-input").fill(domain);

    const saved = page.waitForResponse((response) =>
      response.url().endsWith("/api/reviews/email-domain/save") &&
      response.request().method() === "POST"
    );

    await page.getByRole("button", { name: "Save domain", exact: true }).click();
    expect((await saved).status()).toBe(200);

    await expect(page.locator("#email-domain-status")).toHaveText(
      "Domain saved for this active review."
    );

    const emailCell = page.locator(
      ".linked-imported-contacts-body .contact-email-cell"
    );
    await expect(emailCell.locator(".candidate-email")).toHaveCount(2);
    await expect(emailCell.locator(".candidate-email").nth(0)).toHaveValue(`test.linked@${domain}`);
    await expect(emailCell.locator(".candidate-email").nth(1)).toHaveValue(`linked.test@${domain}`);
    await expect(emailCell.locator(".candidate-email").nth(0)).not.toHaveValue(/@twinstream\.com$/);
    await expect(page.locator("#cover-letter-draft")).toHaveText(localDraft);

    await expect(
      availableRow(page, "selected").locator(".candidate-email")
    ).toHaveValue("test.selected@twinstream.com");
  }
});

test("linked selection unlink and clear preserve contact records and local edits", async ({ page, app }) => {
  const reviewId = await prepare(page, app);
  await app.store.linkToReview({
    reviewId,
    contactIds: ["linked", "selected"]
  });
  await app.store.linkToReview({
    reviewId: "another-review",
    contactIds: ["linked"]
  });

  await page.getByRole("button", { name: "Refresh contacts", exact: true }).click();
  await expect(page.locator(".linked-contact-checkbox")).toHaveCount(4);

  const draft = "Keep this local draft during contact actions.";
  await page.locator("#cover-letter-draft").fill(draft);

  await page.locator("#select-all-linked-contacts").check();
  await expect(page.locator(".linked-contact-checkbox:checked")).toHaveCount(4);
  await expect(page.locator(".contact-link-checkbox:checked")).toHaveCount(0);

  await page.locator("#select-all-contact-links").check();
  await page.locator("#select-all-linked-contacts").uncheck();
  await expect(page.locator(".linked-contact-checkbox:checked")).toHaveCount(0);
  await expect(page.locator(".contact-link-checkbox:checked")).toHaveCount(4);

  await page.locator('.linked-contact-checkbox[value="selected"]').first().check();

  const unlinkResponse = page.waitForResponse((response) =>
    response.url().endsWith("/api/recruiter-contacts/unlink") &&
    response.request().method() === "POST"
  );
  await page.getByRole("button", { name: "Unlink selected", exact: true }).click();
  expect((await unlinkResponse).status()).toBe(200);

  await expect(page.locator(".linked-contact-checkbox")).toHaveCount(2);
  await expect(availableRow(page, "selected")).toBeVisible();
  await expect(page.locator("#cover-letter-draft")).toHaveText(draft);
  expect((await app.store.listAll()).length).toBe(4);

  let requests = 0;
  page.on("request", (request) => {
    if (request.url().endsWith("/api/recruiter-contacts/unlink")) requests += 1;
  });

  const dismissed = new Promise((resolve) => {
    page.once("dialog", async (dialog) => {
      await dialog.dismiss();
      resolve();
    });
  });
  await page.getByRole("button", { name: "Clear linked contacts", exact: true }).click();
  await dismissed;
  expect(requests).toBe(0);
  await expect(page.locator(".linked-contact-checkbox")).toHaveCount(2);

  page.once("dialog", (dialog) => dialog.accept());
  const clearResponse = page.waitForResponse((response) =>
    response.url().endsWith("/api/recruiter-contacts/unlink") &&
    response.request().method() === "POST"
  );
  await page.getByRole("button", { name: "Clear linked contacts", exact: true }).click();
  expect((await clearResponse).status()).toBe(200);

  await expect(page.locator(".linked-contact-checkbox")).toHaveCount(0);
  await expect(availableRow(page, "linked")).toBeVisible();
  await expect(page.locator("#cover-letter-draft")).toHaveText(draft);
  await expect(
    page.getByRole("button", { name: "Clear linked contacts", exact: true })
  ).toBeEnabled();

  const contacts = await app.store.listAll();
  expect(contacts.length).toBe(4);
  expect(
    contacts.find((contact) => contact.id === "linked").linkedApplicationReviewIds
  ).toEqual(["another-review"]);
});

test("organisation summary follows refresh domain saving and unlinking", async ({ page, app }) => {
  const reviewId = await prepare(page, app);
  const summary = page.locator(".organisation-contact-summary");
  const rows = page.locator(".organisation-contact-summary-body tr");

  await expect(summary).toBeVisible();

  await app.store.linkToReview({
    reviewId,
    contactIds: ["linked"]
  });
  await page.getByRole("button", {
    name: "Refresh contacts",
    exact: true
  }).click();

  await expect(summary).toBeVisible();
  await expect(rows).toHaveCount(2);
  await expect(rows.locator(".candidate-first").first()).toHaveValue("Test");
  await expect(rows.locator(".candidate-last").first()).toHaveValue("linked");

  const draft = "Dear {{firstname}},\n\nSummary updates must not replace this local draft.\n\nWarm regards,\nTest Candidate";
  await page.locator("#cover-letter-draft").fill(draft);

  await page.locator("#email-domain-input").fill("summary-company.test");
  await page.getByRole("button", {
    name: "Save domain",
    exact: true
  }).click();

  await expect(page.locator("#email-domain-status")).toHaveText(
    "Domain saved for this active review."
  );
  await expect(rows.locator(".candidate-email").first()).toHaveValue(/@summary-company\.test$/);
  await expect(page.locator("#cover-letter-draft")).toHaveText(draft, {useInnerText:true});

  await page.locator('.linked-contact-checkbox[value="linked"]').first().check();
  await page.getByRole("button", {
    name: "Unlink selected",
    exact: true
  }).click();

  await expect(summary).toBeVisible();
  await expect(rows).toHaveCount(0);
  await expect(availableRow(page, "linked")).toBeVisible();
  await expect(page.locator("#cover-letter-draft")).toHaveText(draft, {useInnerText:true});
  expect((await app.store.listAll()).length).toBe(4);

  await availableRow(page, "linked").locator("input[type=checkbox]").check();
  await allowUnpolished(page);
  const queued = page.waitForResponse(r=>r.url().endsWith('/api/outreach-queue/link-and-add')&&r.request().method()==='POST');
  await page.getByRole('button',{name:/^Link and add selected to queue/}).click();
  expect((await queued).status()).toBe(200);
  await expect(page.locator('.simple-contact-status')).toContainText('1 new;');

  await expect(summary).toBeVisible();
  await expect(rows).toHaveCount(2);
  await expect(rows.locator(".candidate-email").first()).toHaveValue(/@summary-company\.test$/);
});

test("available deletion reports contacts protected by another application", async ({ page, app }) => {
  await prepare(page, app);

  await app.store.linkToReview({
    reviewId: "another-application",
    contactIds: ["selected"]
  });

  await page.getByRole("button", {
    name: "Refresh contacts", exact: true
  }).click();

  await availableRow(page, "selected").locator("input[type=checkbox]").check();

  const completed = page.waitForResponse((response) =>
    response.url().endsWith("/api/recruiter-contacts/delete") &&
    response.request().method() === "POST"
  );
  await page.getByRole("button", {
    name: "Delete selected", exact: true
  }).click();

  const response = await completed;
  expect(response.status()).toBe(200);
  expect((await response.json()).deleted).toBe(0);

  await expect(page.locator(".available-contact-action-status")).toContainText(
    "Contacts linked to any application are protected"
  );
  await expect(availableRow(page, "selected")).toBeVisible();
  await expect(page.getByRole("button", {
    name: "Delete selected", exact: true
  })).toBeEnabled();

  const contact = (await app.store.listAll()).find((c) => c.id === "selected");
  expect(contact.linkedApplicationReviewIds).toEqual(["another-application"]);
});

test("successful available deletion remains visible when refresh fails", async ({ page, app }) => {
  await prepare(page, app);
  const draft = "Retain this draft when contact refresh fails.";
  await page.locator("#cover-letter-draft").fill(draft);

  await page.route("**/api/recruiter-contacts/linking?*", (route) =>
    route.fulfill({
      status: 500,
      contentType: "application/json",
      body: JSON.stringify({
        ok: false,
        error: "Synthetic refresh failure"
      })
    })
  );

  await availableRow(page, "selected").locator("input[type=checkbox]").check();
  await page.getByRole("button", {
    name: "Delete selected", exact: true
  }).click();

  await expect(page.locator(".available-contact-action-status")).toContainText(
    "1 contact(s) deleted."
  );
  await expect(page.locator(".available-contact-action-status")).toContainText(
    "Tables could not refresh"
  );
  await expect(availableRow(page, "selected")).toHaveCount(0);
  await expect(availableRow(page, "unselected")).toBeVisible();
  await expect(page.getByRole("button", {
    name: "Delete selected", exact: true
  })).toBeEnabled();
  await expect(page.getByRole("button", {
    name: "Clear imported contacts", exact: true
  })).toBeEnabled();
  await expect(page.locator("#cover-letter-draft")).toHaveText(draft);

  expect(
    (await app.store.listAll()).some((contact) => contact.id === "selected")
  ).toBe(false);
});

test("permanent delete requires confirmation and removes selected old-linked records", async ({ page, app }) => {
  await prepare(page, app);
  await app.store.linkToReview({
    reviewId: "old-application",
    contactIds: ["selected"]
  });

  await page.getByRole("button", {
    name: "Refresh contacts", exact: true
  }).click();

  const draft = "Permanent contact deletion must preserve local draft edits.";
  await page.locator("#cover-letter-draft").fill(draft);
  await availableRow(page, "selected").locator("input[type=checkbox]").check();

  let requests = 0;
  page.on("request", (request) => {
    if (request.url().endsWith("/api/recruiter-contacts/permanent-delete")) {
      requests += 1;
    }
  });

  const cancelled = new Promise((resolve) => {
    page.once("dialog", async (dialog) => {
      expect(dialog.message()).toContain("ALL applications");
      expect(dialog.message()).toContain("Test selected");
      await dialog.dismiss();
      resolve();
    });
  });

  await page.locator(".contact-linking-actions").getByRole("button", {
    name: "Permanently delete selected", exact: true
  }).click();
  await cancelled;

  expect(requests).toBe(0);
  await expect(availableRow(page, "selected")).toBeVisible();
  expect((await app.store.listAll()).length).toBe(4);

  page.once("dialog", (dialog) => dialog.accept());
  const completed = page.waitForResponse((response) =>
    response.url().endsWith("/api/recruiter-contacts/permanent-delete") &&
    response.request().method() === "POST"
  );

  await page.locator(".contact-linking-actions").getByRole("button", {
    name: "Permanently delete selected", exact: true
  }).click();

  const response = await completed;
  expect(response.status()).toBe(200);
  expect((await response.json()).deleted).toBe(1);

  await expect(availableRow(page, "selected")).toHaveCount(0);
  await expect(availableRow(page, "unselected")).toBeVisible();
  await expect(page.locator(".available-contact-action-status")).toContainText(
    "1 contact(s) permanently deleted"
  );
  await expect(page.locator("#cover-letter-draft")).toHaveText(draft);
  await expect(page.locator(".contact-linking-actions").getByRole("button", {
    name: "Permanently delete selected", exact: true
  })).toBeEnabled();

  expect((await app.store.listAll()).length).toBe(3);
  expect((await app.store.listByReview("old-application")).length).toBe(0);
});

test("a typed domain saves itself on Enter or when leaving the field; a researched domain is saved on opening", async ({ page, app }) => {
  const reviewId = await prepare(page, app);
  await Promise.all([page.waitForNavigation(), page.getByRole("button", { name: "Research organisation", exact: true }).click()]);
  const input = page.locator("#email-domain-input"), status = page.locator("#email-domain-status");
  await input.fill("typed-company.test");
  await expect(status).toHaveText("Domain edited: it saves when you leave the field or press Enter.");
  await input.press("Enter");
  await expect(status).toHaveText("Domain saved automatically: typed-company.test.");
  expect(app.reviews.get(reviewId).formData.emailDomain).toBe("typed-company.test");
  await input.fill("left-company.test");
  await page.locator("#cover-letter-draft").click();
  await expect(status).toHaveText("Domain saved automatically: left-company.test.");
  expect(app.reviews.get(reviewId).formData.emailDomain).toBe("left-company.test");
  // An application researched before automatic saving: opening it saves the researched domain.
  const r = app.reviews.get(reviewId);
  app.reviews.set(reviewId, { ...r, formData: { ...r.formData, emailDomain: "" } });
  await page.reload();
  await expect(input).toHaveValue("twinstream.com");
  await expect(status).toHaveText("Saved for this active review.");
  expect(app.reviews.get(reviewId).formData.emailDomain).toBe("twinstream.com");
});

test("decision-maker and recruiter contacts are ticked for you, and your own untick is kept", async ({ page, app }) => {
  await prepare(page, app);
  const show = () => page.evaluate(() => document.dispatchEvent(new CustomEvent("outreach-contacts-refreshed", {detail: {linkedContacts: [], unlinkedContacts: [
    {id: "head", fullName: "Alex Morgan", firstName: "Alex", lastName: "Morgan", role: "Head of Talent Acquisition", selectedEmail: "alex.morgan@twinstream.com", emailCandidates: ["a.morgan@twinstream.com"]},
    {id: "engineer", fullName: "Sam Patel", firstName: "Sam", lastName: "Patel", role: "Software Engineer", selectedEmail: "sam.patel@twinstream.com", emailCandidates: []}]}})));
  await show();
  const boxes = id => page.locator(`.available-imported-contacts-body tr[data-contact-id="${id}"] input[type=checkbox]`);
  await expect(boxes("head")).toHaveCount(2);
  await expect(boxes("head").first()).toBeChecked();
  await expect(boxes("head").nth(1)).not.toBeChecked();
  await expect(boxes("engineer")).not.toBeChecked();
  await expect(page.locator(".contact-suggestion-note")).toContainText("1 contact with a director, head, talent or recruiter role is ticked for you");
  await expect(page.getByRole("button", {name: /^Link and add selected to queue/})).toHaveText("Link and add selected to queue (1)");
  await boxes("head").first().uncheck();
  await show();
  await expect(boxes("head").first()).not.toBeChecked();
});

test("with targeted ticks on: the poster, recruiters and decision-makers in your areas are ticked; others are listed only", async ({ page, app }) => {
  targetingOn = true;
  try {
    await prepare(page, app);
    const contact = (id, role, extra = {}) => ({id, fullName: "Test " + id, firstName: "Test", lastName: id, role, selectedEmail: `test.${id}@twinstream.com`, emailCandidates: [], ...extra});
    await page.evaluate(contacts => document.dispatchEvent(new CustomEvent("outreach-contacts-refreshed", {detail: {linkedContacts: [], unlinkedContacts: contacts}})), [
      contact("job-poster-1", "Hiring Manager, Delivery"), contact("talent", "Talent Acquisition Partner"),
      contact("hod", "Head of Delivery"), contact("sales", "Head of Sales"), contact("fin", "Finance Director"), contact("eng", "Software Engineer")]);
    const box = id => page.locator(`.available-imported-contacts-body tr[data-contact-id="${id}"] input[type=checkbox]`).first();
    for (const id of ["job-poster-1", "talent", "hod"]) await expect(box(id)).toBeChecked();
    for (const id of ["sales", "fin", "eng"]) await expect(box(id)).not.toBeChecked();
    await expect(page.locator('.available-imported-contacts-body tr[data-contact-id="sales"] [data-targeting-note]')).toHaveText("Not ticked: leader outside your areas. Tick to include.");
    await expect(page.locator(".contact-suggestion-note")).toContainText("Ticked for you: the job poster, 1 of 1 recruiter or talent contact (limit 5), 1 of 1 decision-maker in your areas (limit 10).");
    await expect(page.locator("[data-targeting-rules] summary")).toHaveText("Ticking rules: up to 5 recruiters, 10 decision-makers; skip anyone emailed in the last 14 days");
    await expect(page.getByRole("button", {name: /^Link and add selected to queue/})).toHaveText("Link and add selected to queue (3)");
  } finally { targetingOn = false; }
});

test("with targeted ticks on: saving new ticking rules re-ticks the contacts ticked for you, and keeps your own ticks", async ({ page, app }) => {
  targetingOn = true;
  try {
    await prepare(page, app);
    const contact = (id, role) => ({id, fullName: "Test " + id, firstName: "Test", lastName: id, role, selectedEmail: `test.${id}@twinstream.com`, emailCandidates: [], linkedApplicationReviewIds: []});
    const unlinked = ["t1", "t2", "t3", "t4"].map(id => contact(id, "Talent Acquisition Partner")).concat(contact("eng", "Software Engineer"), contact("sales", "Head of Sales"));
    await page.route("**/api/recruiter-contacts/linking?*", route => route.fulfill({status: 200, contentType: "application/json", body: JSON.stringify({ok: true, unlinked, linked: []})}));
    // This test server has no owner preferences, so the saved rules are kept here.
    let settings = {recruiters: 5, decisionMakers: 10, others: 0, areas: ["delivery", "programme", "pmo", "change", "transformation", "digital", "technology"], recentDays: 14};
    const json = body => ({status: 200, contentType: "application/json", body: JSON.stringify(body)});
    await page.route("**/api/outreach-targeting/settings", route => { const b = route.request().postDataJSON(); settings = {...settings, ...b, recruiters: Number(b.recruiters), decisionMakers: Number(b.decisionMakers), others: Number(b.others), recentDays: Number(b.recentDays)}; return route.fulfill(json({ok: true, settings})); });
    await page.route("**/api/outreach-targeting/data", route => route.fulfill(json({ok: true, enabled: true, settings, jobTitle: "Delivery Manager", history: {}})));
    await page.evaluate(() => document.querySelector(".refresh-imported-contacts-button")?.click());
    const box = id => page.locator(`.available-imported-contacts-body tr[data-contact-id="${id}"] input[type=checkbox]`).first();
    const rules = page.locator("[data-targeting-rules]");
    await expect(rules).toBeVisible();
    await rules.locator("summary").click();
    const save = async (recruiters) => {
      await rules.locator('input[name="recruiters"]').fill(String(recruiters));
      await rules.getByRole("button", {name: "Save ticking rules"}).click();
      await expect(rules.getByRole("status")).toContainText("Saved.");
    };
    await save(1);
    await expect(page.getByRole("button", {name: /^Link and add selected to queue/})).toHaveText("Link and add selected to queue (1)");
    await box("eng").check(); // your own tick
    await save(3);
    await expect(page.getByRole("button", {name: /^Link and add selected to queue/})).toHaveText("Link and add selected to queue (4)");
    for (const id of ["t1", "t2", "t3", "eng"]) await expect(box(id)).toBeChecked();
    await expect(box("t4")).not.toBeChecked();
    await expect(page.locator(".contact-suggestion-note")).toContainText("3 of 4 recruiter or talent contacts (limit 3)");
    await save(2);
    await expect(box("t3")).not.toBeChecked();
    await expect(box("eng")).toBeChecked();
    await expect(rules).toHaveAttribute("open", "");
    // Others: the most senior of everyone else is ticked once you give it a limit.
    await expect(box("sales")).not.toBeChecked();
    await rules.locator('input[name="others"]').fill("1");
    await save(2);
    await expect(box("sales")).toBeChecked();
    await expect(page.locator(".contact-suggestion-note")).toContainText("1 of 2 other contacts (limit 1)");
    await expect(rules.locator("summary")).toHaveText("Ticking rules: up to 2 recruiters, 10 decision-makers, 1 other; skip anyone emailed in the last 14 days");
    // The rules fit their area: the form does not overflow the contacts section.
    const fits = await rules.evaluate(el => el.scrollWidth <= el.clientWidth + 1);
    expect(fits).toBe(true);
  } finally { targetingOn = false; }
});

test("returning to the tab refreshes the contact tables", async ({ page, app }) => {
  await prepare(page, app);
  let refreshes = 0;
  page.on("request", r => { if (r.url().includes("/api/recruiter-contacts/linking")) refreshes++; });
  const returnToTab = () => page.evaluate(() => { Object.defineProperty(document, "visibilityState", {value: "visible", configurable: true}); document.dispatchEvent(new Event("visibilitychange")); });
  await page.waitForTimeout(4200);
  await returnToTab();
  await expect.poll(() => refreshes).toBe(1);
  await returnToTab(); // within a few seconds: not again
  await page.waitForTimeout(300);
  expect(refreshes).toBe(1);
});

test("when research found no domain, Find email domain starts by itself once for that application", async ({ page, app }) => {
  const reviewId = await prepare(page, app);
  await Promise.all([page.waitForNavigation(), page.getByRole("button", { name: "Research organisation", exact: true }).click()]);
  const r = app.reviews.get(reviewId);
  app.reviews.set(reviewId, { ...r, formData: { ...r.formData, emailDomain: "" }, research: { ...r.research, emailDomainResearch: { emailDomain: null, confidence: "low", reasoning: "none", evidence: [] } } });
  let lookups = 0;
  page.on("request", q => { if (q.method() === "POST" && q.url().endsWith("/resolve-email-domain")) lookups++; });
  await page.goto(app.baseUrl + "/applications/" + reviewId);
  await expect(page.locator(".find-email-domain-button")).toHaveAttribute("data-auto-find", "true");
  await expect.poll(() => lookups).toBe(1);
  await page.goto(app.baseUrl + "/applications/" + reviewId);
  await expect(page.locator("#email-domain-input")).toBeVisible();
  await page.waitForTimeout(300);
  expect(lookups).toBe(1);
});

test("with the choice ticked, a clean proposal is used as the current draft straight after polishing", async ({ page, app }) => {
  const words = n => Array.from({length: n}, (_, i) => "word" + i).join(" ") + ".";
  app.proposal.draft = ["Dear {{firstname}},", words(90), words(90), words(90), words(70), "Warm regards,\nTest Candidate"].join("\n\n");
  await prepare(page, app);
  await Promise.all([page.waitForNavigation(), page.getByRole("button", { name: "Research organisation", exact: true }).click()]);
  // First polish: the choice is off, so the proposal waits for you.
  page.once("dialog", d => d.accept());
  await Promise.all([page.waitForNavigation(), page.getByRole("button", { name: "Polish cover letter", exact: true }).click()]);
  await expect(page.locator("#apply-refinement-form")).toHaveAttribute("data-auto-apply-eligible", "true");
  // Tick it only once the page script has attached the choice; a tick before that is not saved.
  await expect(page.locator("[data-auto-apply-proposal]")).toHaveAttribute("data-choice-attached", "true");
  await page.locator("[data-auto-apply-proposal]").check();
  await expect.poll(() => page.evaluate(() => localStorage.getItem("nmp.autoApplyProposal"))).toBe("true");
  // Polishing again now applies it by itself. Wait for the page's own estimate refreshes to finish first: the button is
  // briefly disabled while one runs, and a click on a disabled button is dropped.
  await page.waitForLoadState("networkidle");
  await expect(page.getByRole("button", { name: "Polish cover letter", exact: true })).toBeEnabled();
  page.once("dialog", d => d.accept());
  await page.getByRole("button", { name: "Polish cover letter", exact: true }).click();
  await expect(page.locator("[data-auto-applied-notice]")).toContainText("it is now the current draft");
  await expect(page.locator("#apply-refinement-form")).toHaveCount(0);
  await expect(page.locator("#cover-letter-draft")).toContainText("word89");
});

test("a proposal with quality warnings is not applied automatically even with the choice ticked", async ({ page, app }) => {
  await prepare(page, app);
  await page.evaluate(() => localStorage.setItem("nmp.autoApplyProposal", "true"));
  await Promise.all([page.waitForNavigation(), page.getByRole("button", { name: "Research organisation", exact: true }).click()]);
  page.once("dialog", d => d.accept());
  await Promise.all([page.waitForNavigation(), page.getByRole("button", { name: "Polish cover letter", exact: true }).click()]);
  await expect(page.locator("#apply-refinement-form")).toBeVisible();
  await expect(page.locator("#apply-refinement-form")).not.toHaveAttribute("data-auto-apply-eligible", "true");
  await expect(page.locator("[data-auto-apply-proposal]")).toBeChecked();
});

test("straight after polishing, the proposal is checked against the advert without adding highlights", async ({ page, app }) => {
  await prepare(page, app);
  await Promise.all([page.waitForNavigation(), page.getByRole("button", { name: "Research organisation", exact: true }).click()]);
  page.once("dialog", d => d.accept());
  await Promise.all([page.waitForNavigation(), page.getByRole("button", { name: "Polish cover letter", exact: true }).click()]);
  const panel = page.locator('[data-keyword-panel="proposed-cover-letter"]');
  await expect(panel.locator("[data-keyword-summary]")).toContainText("Essential: 0 of 1 in this letter");
  await expect(panel.locator("[data-keyword-missing-unbacked]")).toContainText("Project management");
  await expect(page.locator("#proposed-cover-letter mark")).toHaveCount(0);
  await expect(page.locator('[data-keyword-panel="cover-letter-draft"]')).toBeHidden();
});

// Records every layout of the available-contacts table, frame by frame: "plain" is the old table the editor replaces.
const recordLayouts = () => {
  window.contactLayouts = [];
  const look = () => {
    const body = document.querySelector(".available-imported-contacts-body");
    if (body) {
      const plain = [...body.rows].some(row => !row.dataset.candidateKey);
      const layout = getComputedStyle(body).visibility === "hidden" ? "loading" : plain ? "plain" : "editor:" + body.rows.length;
      if (window.contactLayouts.at(-1) !== layout) window.contactLayouts.push(layout);
    }
    requestAnimationFrame(look);
  };
  look();
};
const slowTargeting = page => page.route("**/api/outreach-targeting/data", async route => {
  await new Promise(resolve => setTimeout(resolve, 400));
  await route.continue();
});

test("refreshing contacts keeps the layout steady: the old plain table never flashes up", async ({ page, app }) => {
  const reviewId = await prepare(page, app);
  await expect(page.locator(".available-imported-contacts-body tr")).toHaveCount(8);
  await slowTargeting(page);
  await page.evaluate(recordLayouts);
  await app.store.linkToReview({ reviewId, contactIds: ["linked"] });
  await page.getByRole("button", { name: "Refresh contacts", exact: true }).click();
  await expect(page.locator(".linked-imported-contacts-body tr[data-candidate-key]")).toHaveCount(2);
  await expect(page.locator(".available-imported-contacts-body tr")).toHaveCount(6);
  await expect.poll(() => page.evaluate(() => window.contactLayouts)).toEqual(["editor:8", "editor:6"]);
});

test("opening an application shows Loading contacts, then the finished layout once", async ({ page, app }) => {
  const reviewId = await prepare(page, app);
  await slowTargeting(page);
  await page.addInitScript(recordLayouts);
  await page.goto(`${app.baseUrl}/applications/${reviewId}`);
  await expect(page.locator(".available-imported-contacts-body tr[data-candidate-key]")).toHaveCount(8);
  await expect(page.locator("[data-contacts-preparing]")).toHaveCount(0);
  await expect.poll(() => page.evaluate(() => window.contactLayouts)).toEqual(["loading", "editor:8"]);
});

test("if the contact editor cannot load, the plain contact table still appears", async ({ page, app }) => {
  const reviewId = await prepare(page, app);
  await page.route("**/outreach-simple-contacts.js", route => route.abort());
  await page.goto(`${app.baseUrl}/applications/${reviewId}`);
  await expect(page.locator(".available-imported-contacts-body")).toBeVisible({ timeout: 12000 });
  await expect(page.locator(".available-imported-contacts-body tr")).toHaveCount(4);
});
