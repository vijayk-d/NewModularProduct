import './cover-reference-client.js';
import './application-review-controls.js';
import { attachSubjectEditors } from './subject-editors.js';
import { attachPolishingCostControls } from './polishing-cost-controls.js';
import './organisation-contacts-collapse.js';
function attachEmailDomainListener() {
  var button = document.querySelector(
    ".find-email-domain-button"
  );

  if (!button) {
    return;
  }

  button.addEventListener("click", async function () {
    var reviewId = button.dataset.reviewId;
    var status = document.getElementById("email-domain-status");
    var result = document.getElementById("email-domain-result");

    button.disabled = true;
    status.textContent =
      "Researching email domain in the background…";

    try {
      var startResponse = await fetch(
        "/api/reviews/" +
          encodeURIComponent(reviewId) +
          "/resolve-email-domain",
        {
          method: "POST",
          headers: {
            "content-type": "application/json"
          },
          body: JSON.stringify({})
        }
      );

      var startData = await startResponse.json();

      if (!startResponse.ok || !startData.ok) {
        throw new Error(
          startData.error ||
            "Unable to start email-domain resolution."
        );
      }

      var jobId = startData.job.jobId;
      // The bar's activity pill shows the lookup as running, then green when it finishes.
      document.dispatchEvent(new CustomEvent("nmp-activity-started"));

      var poll = async function () {
        var jobResponse = await fetch(
          "/api/email-domain-jobs/" +
            encodeURIComponent(jobId)
        );

        var jobData = await jobResponse.json();
        // A job the server no longer knows (for example after a restart) ends the wait with a clear message.
        if (!jobResponse.ok || !jobData.ok || !jobData.job) {
          throw new Error(jobData.error || "This email-domain lookup was interrupted. Click Find email domain to start it again.");
        }
        var job = jobData.job;

        if (job.status === "completed") {
          var found = String(job.result.emailDomain || "").trim();
          result.textContent = found ? "Resolved domain: " + found : "No domain was found.";
          if (!found) {
            status.textContent = "No email domain was found. Enter one manually.";
            button.disabled = false;
            return;
          }
          // The newly found domain replaces the old one, is saved for this review and copied to the browser.
          try {
            var saved = await saveEmailDomain(reviewId, found);
            status.textContent =
              "Email domain resolved and saved: " + saved.emailDomain +
              " — " + (job.result.confidence || "low") + " confidence." +
              (saved.contactsRefreshed ? "" : " Contacts could not refresh. Click Refresh contacts.");
          } catch (saveError) {
            var domainInput = document.getElementById("email-domain-input");
            if (domainInput) { domainInput.value = found; domainInput.dataset.manual = "true"; }
            status.textContent = "Email domain resolved: " + found + ", but it was not saved: " +
              (saveError.message || "unknown error") + " Check it, then click Save domain.";
          }
          button.disabled = false;
          return;
        }

        if (job.status === "failed") {
          throw new Error(
            job.error || "Email-domain resolution failed."
          );
        }

        status.textContent =
          "Email-domain resolution: " + job.status + "…";

        setTimeout(poll, 2000);
      };

      await poll();
    } catch (error) {
      status.textContent =
        error.message || "Email-domain resolution failed.";
      button.disabled = false;
    }
  });
}

export function attachReviewPageListeners() {
  // available-contact-actions-v2
  if (document.__availableContactActionsAttached) return;
  document.__availableContactActionsAttached = true;

  function getStatus(section) {
    let status = section.querySelector(".available-contact-action-status");
    if (!status) {
      status = document.createElement("p");
      status.className = "available-contact-action-status";
      status.setAttribute("role", "status");
      status.setAttribute("aria-live", "polite");
      const actions = section.querySelector(".contact-linking-actions");
      if (actions) actions.insertAdjacentElement("afterend", status);
      else section.appendChild(status);
    }
    return status;
  }

  document.addEventListener("change", (event) => {
    const section = event.target.closest(".review-section");
    if (!section) return;

    const boxes = [...section.querySelectorAll(
      ".available-imported-contacts-body .contact-link-checkbox"
    )];
    const master = section.querySelector("#select-all-contact-links");

    if (event.target.id === "select-all-contact-links") {
      boxes.forEach((checkbox) => {
        checkbox.checked = event.target.checked;
      });
      if (master) master.indeterminate = false;
    } else if (event.target.matches(
      ".available-imported-contacts-body .contact-link-checkbox"
    ) && master) {
      const count = boxes.filter((checkbox) => checkbox.checked).length;
      master.checked = boxes.length > 0 && count === boxes.length;
      master.indeterminate = count > 0 && count < boxes.length;
    }
  }, true);

  document.addEventListener("click", async (event) => {
    const button = event.target.closest(
      ".delete-selected-contacts-button, .clear-imported-contacts-button, .permanently-delete-selected-contacts-button"
    );
    if (!button) return;
    event.preventDefault();

    const section = button.closest(".review-section");
    if (!section) return;

    const status = getStatus(section);
    const buttons = [...section.querySelectorAll(
      ".delete-selected-contacts-button, .clear-imported-contacts-button, .permanently-delete-selected-contacts-button"
    )];
    if (buttons.some((item) => item.disabled)) return;

    const reviewId = String(button.dataset.reviewId || "").trim();
    if (!reviewId) {
      status.textContent = "Missing review ID. Prepare the application again.";
      return;
    }

    const permanent = button.classList.contains(
      "permanently-delete-selected-contacts-button"
    );
    const selectedOnly = permanent || button.classList.contains(
      "delete-selected-contacts-button"
    );
    const body = section.querySelector(".available-imported-contacts-body");
    if (!body) {
      status.textContent = "Available-contact table not found.";
      return;
    }

    const contactIds = [...new Set(
      [...body.querySelectorAll(
        ".contact-link-checkbox" + (selectedOnly ? ":checked" : "")
      )].map((checkbox) => checkbox.value.trim()).filter(Boolean)
    )];

    if (!contactIds.length) {
      status.textContent = selectedOnly
        ? "Select at least one imported contact to delete."
        : "No available imported contacts to clear.";
      if (selectedOnly) window.alert(status.textContent);
      return;
    }

    if (!selectedOnly && !window.confirm(
      "Delete all available imported contacts displayed in this section? " +
      "Contacts linked to any application will be kept. This cannot be undone."
    )) return;

    if (permanent) {
      const names = [...body.querySelectorAll(".contact-link-checkbox:checked")]
        .map((checkbox) =>
          [checkbox.closest("tr")?.querySelector('.candidate-first')?.value,checkbox.closest("tr")?.querySelector('.candidate-last')?.value].filter(Boolean).join(' ')
          || checkbox.closest("tr")?.querySelectorAll("td")[1]?.textContent.trim()
          || checkbox.value
        );

      if (!window.confirm(
        "Permanently delete these selected contact records, including their " +
        "links to ALL applications? Saved email addresses and contact details " +
        "will be removed. This cannot be undone through the UI.\n\n" +
        names.join("\n")
      )) return;
    }

    buttons.forEach((item) => { item.disabled = true; });
    status.textContent = permanent
      ? "Permanently deleting selected contacts..."
      : "Deleting available contacts...";
    let confirmedDeletion = false;
    let redrawn = false; // the editor has drawn new rows, with its own ticks
    let resultMessage = "";

    try {
      const response = await fetch(
        permanent
          ? "/api/recruiter-contacts/permanent-delete"
          : "/api/recruiter-contacts/delete",
        {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          reviewId,
          action: selectedOnly ? "deleteSelected" : "clearDisplayed",
          ...(permanent ? { confirmedPermanent: true } : {}),
          contactIds
        })
      });

      const text = await response.text();
      let payload;
      try {
        payload = JSON.parse(text);
      } catch {
        throw new Error(
          `Deletion returned an invalid response (HTTP ${response.status}).`
        );
      }

      if (!response.ok || !payload.ok) {
        throw new Error(
          payload.error || `Deletion failed (HTTP ${response.status}).`
        );
      }

      if (
        !Number.isInteger(payload.deleted) ||
        payload.deleted < 0 ||
        !Array.isArray(payload.deletedContacts)
      ) {
        throw new Error("Deletion returned an unexpected result.");
      }

      confirmedDeletion = true;

      const deletedIds = new Set(
        payload.deletedContacts.map((contact) => contact.id)
      );
      body.querySelectorAll(".contact-link-checkbox").forEach((checkbox) => {
        if (deletedIds.has(checkbox.value)) {
          checkbox.closest("tr")?.remove();
        }
      });

      const remaining = Math.max(0, contactIds.length - deletedIds.size);
      resultMessage = permanent
        ? `${payload.deleted} contact(s) permanently deleted from all application contact lists.`
        : `${payload.deleted} contact(s) deleted.`;

      if (permanent && payload.backupCreated) {
        resultMessage += " A contact-data backup was created.";
      }
      if (permanent && remaining) {
        resultMessage += ` ${remaining} requested record(s) were already missing.`;
      }
      if (!permanent && remaining) {
        resultMessage +=
          ` ${remaining} requested contact(s) were not deleted. ` +
          "Contacts linked to any application are protected; " +
          "already missing records may also be skipped.";
      }

      await refreshImportedContacts(reviewId);
      redrawn = contactEditorLive();
      status.textContent = resultMessage;
    } catch (error) {
      status.textContent = confirmedDeletion
        ? resultMessage +
          " Tables could not refresh. Click Refresh contacts."
        : error.message || "Unable to delete available contacts.";
    } finally {
      buttons.forEach((item) => { item.disabled = false; });
      const master = section.querySelector("#select-all-contact-links");
      if (master) {
        master.checked = false;
        master.indeterminate = false;
      }
      if (!redrawn) body.querySelectorAll(".contact-link-checkbox").forEach((checkbox) => {
        checkbox.checked = false;
      });
    }
  }, true);
}

function escapeContactValue(value) {
  return String(value ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

function renderRefreshableContactRows(contacts) {
  return contacts.map((contact) => `
    <tr>
      <td>
        <input type="checkbox" class="contact-link-checkbox"
          name="contactIds" value="${escapeContactValue(contact.id)}" />
      </td>
      <td>${escapeContactValue(contact.fullName)}</td>
      <td class="contact-role-cell"
          style="max-width:28rem;white-space:normal;overflow-wrap:anywhere;">
        ${escapeContactValue(contact.role || "")}
      </td>
      <td class="contact-email-cell"
          style="max-width:24rem;white-space:normal;overflow-wrap:anywhere;">
        ${[...new Set([
          contact.selectedEmail,
          ...(Array.isArray(contact.emailCandidates)
            ? contact.emailCandidates
            : [])
        ].filter((email) => typeof email === "string" && email.trim())
          .map((email) => email.trim()))]
          .map((email) => `
            <div>
              <a href="mailto:${escapeContactValue(email)}">${escapeContactValue(email)}</a>
            </div>
          `)
          .join("") || "Not available"}
      </td>
      <td>
        <a href="${escapeContactValue(contact.linkedinUrl)}"
           target="_blank" rel="noopener">LinkedIn profile</a>
      </td>
    </tr>
  `).join("");
}

function renderRefreshableLinkedRows(contacts) {
  return contacts.map((contact) => `
    <tr>
      <td>
        <input type="checkbox" class="linked-contact-checkbox"
          value="${escapeContactValue(contact.id)}"
          aria-label="Select linked contact ${escapeContactValue(contact.fullName)}" />
      </td>
      <td>${escapeContactValue(contact.fullName)}</td>
      <td class="contact-role-cell"
          style="max-width:28rem;white-space:normal;overflow-wrap:anywhere;">
        ${escapeContactValue(contact.role || "")}
      </td>
      <td class="contact-email-cell"
          style="max-width:24rem;white-space:normal;overflow-wrap:anywhere;">
        ${[...new Set([
          contact.selectedEmail,
          ...(Array.isArray(contact.emailCandidates)
            ? contact.emailCandidates
            : [])
        ].filter((email) => typeof email === "string" && email.trim())
          .map((email) => email.trim()))]
          .map((email) => `
            <div>
              <a href="mailto:${escapeContactValue(email)}">${escapeContactValue(email)}</a>
            </div>
          `)
          .join("") || "Not available"}
      </td>
      <td>
        <a href="${escapeContactValue(contact.linkedinUrl)}"
           target="_blank" rel="noopener">LinkedIn profile</a>
      </td>
    </tr>
  `).join("");
}

const contactEditorLive = () => Boolean(document.querySelector('form[data-contact-editor-live="true"]'));

export async function refreshImportedContacts(reviewId) {
  const response = await fetch(
    `/api/recruiter-contacts/linking?reviewId=${encodeURIComponent(reviewId)}`
  );

  const responseText = await response.text();

  let payload;

  try {
    payload = JSON.parse(responseText);
  } catch {
    throw new Error(
      `Unable to refresh imported contacts (HTTP ${response.status}).`
    );
  }

  if (!response.ok || !payload.ok) {
    throw new Error(
      payload.error ||
        `Unable to refresh imported contacts (HTTP ${response.status}).`
    );
  }

  if(document.querySelector('input[name="reviewId"]')?.value!==reviewId||document.querySelector('#application-form'))return;

  const unlinkedContacts =
    payload.unlinked ||
    payload.unlinkedContacts ||
    payload.contacts ||
    [];

  const linkedContacts =
    payload.linked ||
    payload.linkedContacts ||
    [];

  const unlinkedBody = document.querySelector(
    ".available-imported-contacts-body"
  );

  const linkedBody = document.querySelector(
    ".linked-imported-contacts-body"
  );

  // Once the contact editor is running it draws the rows itself. Writing the plain rows first made the section flicker.
  if (!contactEditorLive()) {
    if (unlinkedBody) {
      unlinkedBody.innerHTML = renderRefreshableContactRows(unlinkedContacts);
    }

    if (linkedBody) {
      linkedBody.innerHTML = renderRefreshableLinkedRows(linkedContacts);
    }

    refreshOrganisationContactSummary(linkedContacts);
  }
  // The editor adds its drawing to this list, so a refresh is finished only when the new rows are on the page.
  const drawing = [];
  document.dispatchEvent(new CustomEvent('outreach-contacts-refreshed',{detail:{unlinkedContacts,linkedContacts,drawing}}));
  await Promise.all(drawing);

  ["select-all-contact-links", "select-all-linked-contacts"].forEach((id) => {
    const checkbox = document.getElementById(id);
    if (checkbox) {
      checkbox.checked = false;
      checkbox.indeterminate = false;
    }
  });
}

function attachRefreshImportedContactsListener() {
  document.addEventListener(
    "click",
    async function (event) {
      const button = event.target.closest(
        ".refresh-imported-contacts-button"
      );

      if (!button) {
        return;
      }

      event.preventDefault();

      const originalText = button.textContent;
      button.disabled = true;
      button.textContent = "Refreshing…";

      try {
        await refreshImportedContacts(button.dataset.reviewId);
      } catch (error) {
        window.alert(
          error instanceof Error
            ? error.message
            : "Unable to refresh imported contacts."
        );
      } finally {
        button.disabled = false;
        button.textContent = originalText;
      }
    },
    true
  );
}


function attachEditableEmailDomainListener() {
  const input = document.getElementById("email-domain-input");
  const button = document.querySelector(".save-email-domain-button");
  const status = document.getElementById("email-domain-status");

  if (!input || !button || !status) return;

  // A typed or pasted domain saves itself when you leave the field or press Enter; a new domain replaces the old one.
  let lastSaved = input.dataset.manual === "true" ? input.value.trim().toLowerCase() : "";
  input.addEventListener("input", () => {
    input.dataset.manual = "true";
    status.textContent = "Domain edited: it saves when you leave the field or press Enter.";
  });
  async function save(auto) {
    const value = input.value.trim();
    if (auto && (!value || value.toLowerCase() === lastSaved)) return;
    button.disabled = true;
    try {
      const saved = await saveEmailDomain(button.dataset.reviewId, value);
      lastSaved = saved.emailDomain;
      status.textContent = (auto ? "Domain saved automatically: " + saved.emailDomain + "." : "Domain saved for this active review.") +
        (saved.contactsRefreshed ? "" : " Contacts could not refresh. Click Refresh contacts.");
    } catch (error) {
      status.textContent = error.message || "Unable to save domain.";
    } finally {
      button.disabled = false;
    }
  }
  // Leaving the field saves, except when you are clicking Save itself (that click saves once).
  input.addEventListener("blur", event => { if (event.relatedTarget === button) return; save(true); });
  input.addEventListener("keydown", event => { if (event.key === "Enter") { event.preventDefault(); save(true); } });
  button.addEventListener("click", () => save(false));
}

// Saves the domain for the review, shows it in the field, copies it to the browser and refreshes contacts.
async function saveEmailDomain(reviewId, value) {
  const input = document.getElementById("email-domain-input");
  const response = await fetch("/api/reviews/email-domain/save", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ reviewId, emailDomain: value })
  });
  const data = await response.json();
  if (!response.ok || !data.ok) throw new Error(data.error || "Unable to save domain.");
  if (input) { input.value = data.emailDomain; input.dataset.manual = "true"; }
  publishEmailDomain(data.emailDomain);
  let contactsRefreshed = true;
  try { await refreshImportedContacts(reviewId); } catch { contactsRefreshed = false; }
  return { emailDomain: data.emailDomain, contactsRefreshed };
}

if (typeof document !== "undefined") {
  attachReviewPageListeners();
  attachRefreshImportedContactsListener();
  attachEmailDomainListener();
  attachEditableEmailDomainListener();
}

function attachLinkedContactActions() {
  document.addEventListener("change", (event) => {
    const section = event.target.closest(".review-section");
    if (!section) return;

    if (event.target.id === "select-all-linked-contacts") {
      section.querySelectorAll(".linked-contact-checkbox").forEach((checkbox) => {
        checkbox.checked = event.target.checked;
      });
    }

    if (event.target.matches(".linked-contact-checkbox")) {
      const boxes = [...section.querySelectorAll(".linked-contact-checkbox")];
      const master = section.querySelector("#select-all-linked-contacts");
      if (master) {
        const selected = boxes.filter((checkbox) => checkbox.checked).length;
        master.checked = boxes.length > 0 && selected === boxes.length;
        master.indeterminate = selected > 0 && selected < boxes.length;
      }
    }
  });

  document.addEventListener("click", async (event) => {
    const button = event.target.closest(
      ".unlink-selected-contacts-button, .clear-linked-contacts-button"
    );
    if (!button) return;
    event.preventDefault();

    const section = button.closest(".review-section");
    const status = section.querySelector(".linked-contact-action-status");
    const clear = button.classList.contains("clear-linked-contacts-button");
    const ids = [...new Set([...section.querySelectorAll(
      ".linked-imported-contacts-body .linked-contact-checkbox" +
      (clear ? "" : ":checked")
    )].map((checkbox) => checkbox.value))];

    if (!ids.length) {
      status.textContent = clear
        ? "No linked contacts to clear."
        : "Select at least one linked contact to unlink.";
      return;
    }

    if (clear && !window.confirm(
      "Unlink all displayed linked contacts from this application? " +
      "Contact records and links to other applications will be kept."
    )) return;

    const buttons = [...section.querySelectorAll(
      ".unlink-selected-contacts-button, .clear-linked-contacts-button"
    )];
    if (buttons.some((item) => item.disabled)) return;
    buttons.forEach((item) => { item.disabled = true; });
    let saved = false;

    try {
      const response = await fetch("/api/recruiter-contacts/unlink", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          reviewId: button.dataset.reviewId,
          action: clear ? "clearDisplayed" : "unlinkSelected",
          contactIds: ids
        })
      });
      const payload = await response.json();
      if (!response.ok || !payload.ok) {
        throw new Error(payload.error || "Unable to unlink contacts.");
      }
      saved = true;
      await refreshImportedContacts(button.dataset.reviewId);
      status.textContent =
        payload.unlinked + " contact(s) unlinked from this application.";
    } catch (error) {
      status.textContent = saved
        ? "Contacts unlinked, but tables could not refresh. Click Refresh contacts."
        : error.message || "Unable to unlink contacts.";
    } finally {
      buttons.forEach((item) => { item.disabled = false; });
    }
  });
}

if (typeof document !== "undefined") {
  attachLinkedContactActions();
}


function refreshOrganisationContactSummary(contacts) {
  const section = document.querySelector(".organisation-contact-summary");
  const body = section?.querySelector(".organisation-contact-summary-body");
  if (!section || !body) return;

  body.innerHTML = contacts.map((contact) => `
    <tr>
      <td>${escapeContactValue(contact.fullName)}</td>
      <td class="contact-role-cell">${escapeContactValue(contact.role || "")}</td>
      <td>
        <a href="${escapeContactValue(contact.linkedinUrl)}"
           target="_blank" rel="noopener">LinkedIn profile</a>
      </td>
      <td>${escapeContactValue(contact.emailDomain || "Not resolved")}</td>
    </tr>
  `).join("");

  section.hidden = contacts.length === 0;
}

if (typeof document !== "undefined") {
  import("/outreach-queue.js").catch(() => {
    console.error("Outreach queue UI could not load. Open /outreach-queue directly.");
  });
}

if (typeof document !== 'undefined') {
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded',()=>attachPolishingCostControls(),{once:true});
  else attachPolishingCostControls();
}

if (typeof document !== 'undefined') {
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded',()=>attachSubjectEditors(),{once:true});
  else attachSubjectEditors();
}



// Shared with the Tampermonkey contact bridge (it runs on this origin and copies the value to its own storage).
export const EMAIL_DOMAIN_STORAGE_KEY = 'nmp.lastSavedEmailDomain';
export function publishEmailDomain(domain, storage = globalThis.localStorage, doc = globalThis.document) {
  const value = String(domain || '').trim().toLowerCase();
  if (!value || !storage) return;
  const organisation = doc?.querySelector?.('[name="organisationName"]')?.value || '';
  try { storage.setItem(EMAIL_DOMAIN_STORAGE_KEY, JSON.stringify({ domain: value, organisation, savedAt: new Date().toISOString() })); } catch { return; }
  try { doc?.dispatchEvent?.(new CustomEvent('nmp-email-domain-saved')); } catch {}
}
export function openSearchTabsStep(button, openImpl) {
  let urls = []; let labels = [];
  try { urls = JSON.parse(button.dataset.openSearchTabs || '[]'); } catch {}
  try { labels = JSON.parse(button.dataset.openSearchTabLabels || '[]'); } catch {}
  const title = button.dataset.openSearchTabsTitle || button.textContent;
  let next = Number(button.dataset.openSearchTabsNext || 0); if (!(next >= 0 && next < urls.length)) next = 0;
  const start = next;
  // Browsers usually allow one pop-up per click; open as many as allowed, then continue on the next click.
  while (next < urls.length) {
    const tab = openImpl(urls[next], '_blank');
    if (!tab) break;
    try { tab.opener = null; } catch {}
    next++;
  }
  const opened = next - start;
  // Whether the browser blocked any tab on this click (even the first, which leaves the next tab at 1 of N): automation reads it.
  button.dataset.openSearchTabsBlocked = String(next < urls.length);
  if (next >= urls.length) {
    button.dataset.openSearchTabsNext = '0'; button.textContent = title;
    return { opened, remaining: 0, message: `Opened ${opened} tab${opened === 1 ? '' : 's'}${start ? ' (all searches now open)' : ''}.` };
  }
  button.dataset.openSearchTabsNext = String(next);
  const label = labels[next] || `search ${next + 1}`;
  button.textContent = `${title}: open ${label} (${next + 1} of ${urls.length})`;
  return { opened, remaining: urls.length - next, message: `Opened ${opened} tab${opened === 1 ? '' : 's'}; the browser blocked the rest. Click the button again to open ${label}, or allow pop-ups for this site to open all at once.` };
}
// The automatic-import choice for the search tabs, remembered in this browser (development and production separately).
// The Tampermonkey contact bridge reads the tick box when a search-tab button is clicked.
export const AUTO_IMPORT_TABS_KEY = 'nmp.autoImportTabs';
// Whether the LinkedIn tabs close when Gmail drafting starts (this page closes the tabs it opened, and tells the contact
// bridge 0.9.6 or later to close them even after a reload). Remembered the same way.
export const CLOSE_IMPORT_TABS_KEY = 'nmp.closeImportTabs';
export function attachAutoImportChoice(doc = document, storage = globalThis.localStorage) {
  for (const [selector, key] of [['[data-auto-import-tabs]', AUTO_IMPORT_TABS_KEY], ['[data-close-import-tabs]', CLOSE_IMPORT_TABS_KEY]]) {
    for (const box of doc.querySelectorAll(selector)) {
      if (box.dataset.choiceAttached) continue; box.dataset.choiceAttached = 'true';
      try { const saved = storage?.getItem(key); if (saved === 'false' || saved === 'true') box.checked = saved === 'true'; } catch {}
      box.addEventListener('change', () => { try { storage?.setItem(key, String(box.checked)); } catch {} });
    }
  }
}
// The LinkedIn tabs this page opened (kept only while the page stays open). Closing them touches nothing else.
// The page also signals "nmp-close-search-tabs": contact bridge 0.9.6 or later then closes every tab it imported from for
// this app, even if this page was reloaded since the tabs were opened.
export function closeOpenedSearchTabs(doc, tabs) {
  if (!doc.querySelector('[data-close-import-tabs]')?.checked) return 0;
  try { doc.dispatchEvent?.(new (doc.defaultView?.CustomEvent || CustomEvent)('nmp-close-search-tabs')); } catch {}
  let closed = 0;
  for (const tab of tabs.splice(0)) { try { if (!tab.closed) { tab.close(); closed++; } } catch {} }
  const status = doc.querySelector('[data-open-search-tabs-status]');
  if (status) status.textContent = closed
    ? `Gmail drafting started, so the ${closed} LinkedIn tab${closed === 1 ? '' : 's'} still open ${closed === 1 ? 'was' : 'were'} closed.`
    : 'Gmail drafting started, so the LinkedIn tabs this page opened are being closed.';
  return closed;
}
// Drafting (by you or by automation) clicks the queue's Draft button: the contact step is over by then.
export function attachCloseTabsOnDrafting(doc, tabs) {
  if (doc.__closeTabsOnDrafting) return false; doc.__closeTabsOnDrafting = true;
  doc.addEventListener('click', event => { if (event.target?.closest?.('[data-queue-action="draft-direct"]')) closeOpenedSearchTabs(doc, tabs); }, true);
  return true;
}
const openedSearchTabs = [];
// With automatic import ticked, opening the search tabs starts "Importing contacts" on the bar: it turns green once
// the contacts have arrived and the tabs go quiet.
export async function startContactImportActivity(button, result, doc = document, fetchImpl = globalThis.fetch) {
  const nav = button.closest('nav');
  const auto = nav?.querySelector('[data-auto-import-tabs]');
  const reviewId = doc.querySelector('.refresh-imported-contacts-button')?.dataset.reviewId || doc.querySelector('input[name="reviewId"]')?.value;
  if (!result?.opened || !auto?.checked || !reviewId || !fetchImpl) return false;
  try {
    const r = await fetchImpl('/api/activity/contacts', {method: 'POST', headers: {'content-type': 'application/json'}, body: JSON.stringify({reviewId})});
    if (!r.ok) return false;
    doc.dispatchEvent(new (doc.defaultView?.CustomEvent || CustomEvent)('nmp-activity-started'));
    return true;
  } catch { return false; }
}
// After a LinkedIn tab sends its contacts, the contact bridge (running on this page) passes on the server's answer as the
// nmp-contacts-imported event. The page then refreshes its contacts and says what arrived, and under which email domain.
export function bridgeImportMessage(detail, pageDomain = '') {
  const d = detail && typeof detail === 'object' ? detail : {};
  const domain = String(d.emailDomain || '').trim().toLowerCase(), here = String(pageDomain || '').trim().toLowerCase();
  if (d.kind !== 'confirmed') return {ok: false, text: 'Contact bridge: an import from a LinkedIn tab was not confirmed' + (d.message ? ': ' + d.message : '.') + ' Look at that tab, then press Import there if needed.'};
  const n = Number(d.imported || 0) + Number(d.duplicates || 0);
  const text = 'Contact bridge: ' + n + ' contact(s) received for ' + (domain || 'no domain') + ' (' + Number(d.imported || 0) + ' new, ' + Number(d.duplicates || 0) + ' already stored). Contacts refreshed.';
  if (here && domain && domain !== here) return {ok: false, text: text + ' They went under ' + domain + ', but this application uses ' + here + ', so they do not show here. Open the LinkedIn tabs again from this page, or press Import on that tab.'};
  return {ok: true, text};
}
export function attachBridgeImportNotices(doc = document, refresh = refreshImportedContacts, schedule = (f, ms) => setTimeout(f, ms)) {
  if (doc.__bridgeImportNotices) return false;
  doc.__bridgeImportNotices = true;
  let pending = false;
  doc.addEventListener('nmp-contacts-imported', event => {
    let detail = event.detail; try { if (typeof detail === 'string') detail = JSON.parse(detail); } catch { detail = null; }
    const message = bridgeImportMessage(detail, doc.getElementById('email-domain-input')?.value);
    for (const status of doc.querySelectorAll('[data-open-search-tabs-status]')) status.textContent = message.text;
    const reviewId = doc.querySelector('.refresh-imported-contacts-button')?.dataset.reviewId;
    // Several tabs often finish together: one refresh shortly after the last of them.
    if (!reviewId || pending) return;
    pending = true;
    schedule(() => { pending = false; Promise.resolve().then(() => refresh(reviewId)).catch(() => {}); }, 800);
  });
  return true;
}
// The LinkedIn tabs import under the domain the contact bridge last received. A domain found by organisation research is
// shown in the field but was neither saved nor sent to the bridge, so the tabs filed their contacts under the previous
// organisation's domain. Opening the tabs sends this page's domain to the bridge at once, and saves a researched one.
export function domainForSearchTabs(doc = document, publish = publishEmailDomain, save = (id, value) => saveEmailDomain(id, value)) {
  const input = doc.getElementById('email-domain-input'), value = String(input?.value || '').trim().toLowerCase();
  if (!value) return {published: false, saving: null};
  publish(value);
  if (input.dataset.manual === 'true') return {published: true, saving: null};
  const reviewId = doc.querySelector('.find-email-domain-button')?.dataset.reviewId || doc.querySelector('.refresh-imported-contacts-button')?.dataset.reviewId || '';
  return {published: true, saving: reviewId ? Promise.resolve().then(() => save(reviewId, value)).catch(() => null) : null};
}
// Tone advisor: keeps "Your Letter tone is …" in step when you pick another tone. Reads only; never changes the tone.
export function attachToneAdviceChoice(doc = document) {
  const box = doc.querySelector('[data-tone-advice]'), select = doc.querySelector('select[name="letterTone"]'), line = box?.querySelector('[data-tone-advice-choice]');
  if (!box || !select || !line || select.dataset.toneAdviceAttached) return false; select.dataset.toneAdviceAttached = 'true';
  const update = () => {
    const v = select.value, label = select.selectedOptions?.[0]?.textContent || v;
    line.textContent = v === box.dataset.toneAdvicePrimary || v === box.dataset.toneAdviceSecondary ? 'Your Letter tone matches the suggestion.'
      : 'Your Letter tone is ' + label + '. The suggestion is advice only: it does not change your choice.';
  };
  select.addEventListener('change', update);
  // A tone remembered by the tone cards is restored on load without a change event.
  update(); setTimeout(update, 0);
  return true;
}
// Tone advisor phase 2: "Ask AI to break the tie". One request per click (the button stays disabled while it runs and
// afterwards), never retried. Shows the answer; it never changes the Letter tone.
const TONE_LABELS = {'problem-solver': 'Problem solver', professional: 'Professional and evidence-led', confident: 'Confident and direct', warm: 'Warm and conversational',
  concise: 'Concise and understated', executive: 'Executive and strategic', consultative: 'Consultative and problem-solving', collaborative: 'Collaborative leadership', technical: 'Technical and delivery-focused'};
export function attachToneTiebreak(doc = document, fetchImpl = globalThis.fetch) {
  const button = doc.querySelector('[data-tone-ai]'), status = doc.querySelector('[data-tone-ai-status]'), out = doc.querySelector('[data-tone-ai-result]');
  const reviewId = doc.querySelector('input[name="reviewId"]')?.value || doc.querySelector('.refresh-imported-contacts-button')?.dataset.reviewId || '';
  if (!button || !out || !reviewId || button.dataset.toneAiAttached) return false; button.dataset.toneAiAttached = 'true';
  button.addEventListener('click', async () => {
    if (button.disabled) return;
    button.disabled = true; if (status) status.textContent = 'Asking Perplexity…';
    try {
      const r = await fetchImpl('/api/tone-advice/ai', {method: 'POST', headers: {'content-type': 'application/json'}, body: JSON.stringify({reviewId})});
      const d = await r.json();
      if (!d.ok) throw new Error(d.error || 'The tone tie-break failed. Nothing was retried.');
      const x = d.result, el = (tag, text) => { const e = doc.createElement(tag); e.textContent = text; return e; };
      const head = el('p', ''); head.append(el('strong', 'AI tie-break: ' + (TONE_LABELS[x.tone] || x.tone)), doc.createTextNode(' · ' + ({high: 'High confidence', medium: 'Medium confidence', low: 'Low confidence'}[x.confidence] || '') + (d.cached ? ' · saved answer, no new cost' : '')));
      const parts = [head, el('p', x.note || '')];
      if (x.quotes?.length) { const ul = doc.createElement('ul'); for (const q of x.quotes) ul.append(el('li', '“' + q.quote + '”' + (q.why ? ' — ' + q.why : ''))); parts.push(ul); }
      if (x.rationale) parts.push(el('p', x.rationale));
      if (x.dropped) parts.push(el('p', x.dropped + ' quote(s) not found in the advert were ignored.'));
      out.replaceChildren(...parts); out.hidden = false;
      if (status) status.textContent = 'Done. Your Letter tone is unchanged.';
    } catch (e) {
      if (status) status.textContent = String(e.message || e) + ' Reload the page to ask again.';
    }
  });
  return true;
}
// Tone advisor phase 4: the coin toss. One request; the draw is kept for the application. Never changes the Letter tone.
export function attachToneCoinToss(doc = document, fetchImpl = globalThis.fetch) {
  const box = doc.querySelector('[data-tone-toss]'), button = box?.querySelector('[data-tone-toss-button]'), status = box?.querySelector('[data-tone-toss-status]');
  const reviewId = doc.querySelector('input[name="reviewId"]')?.value || doc.querySelector('.refresh-imported-contacts-button')?.dataset.reviewId || '';
  if (!box || !button || !reviewId || button.dataset.toneTossAttached) return false; button.dataset.toneTossAttached = 'true';
  button.addEventListener('click', async () => {
    if (button.disabled) return;
    const tones = [...box.querySelectorAll('[data-tone-toss-tone]')].map(s => s.value), notPriority = Boolean(box.querySelector('[data-tone-toss-confirm]')?.checked);
    button.disabled = true; if (status) status.textContent = 'Tossing…';
    try {
      const r = await fetchImpl('/api/tone-advice/coin-toss', {method: 'POST', headers: {'content-type': 'application/json'}, body: JSON.stringify({reviewId, tones, notPriority})});
      const d = await r.json();
      if (!d.ok) throw new Error(d.error || 'The coin toss failed.');
      const t = d.toss, label = v => TONE_LABELS[v] || v, p = doc.createElement('p'), strong = doc.createElement('strong');
      p.dataset.toneTossResult = ''; p.dataset.toneTossDrawn = t.drawn;
      strong.textContent = 'Coin toss between ' + t.tones.map(label).join(' and ') + ': ' + label(t.drawn) + '. To keep tone results fair, select ' + label(t.drawn) + ' as your Letter tone yourself; nothing was changed for you.';
      p.append(strong); box.replaceWith(p);
    } catch (e) {
      button.disabled = false; if (status) status.textContent = String(e.message || e);
    }
  });
  return true;
}
function attachSearchTabButtons() {
  for (const button of document.querySelectorAll('[data-open-search-tabs]')) {
    if (button.dataset.tabsAttached) continue; button.dataset.tabsAttached = 'true';
    button.addEventListener('click', () => {
      domainForSearchTabs();
      const result = openSearchTabsStep(button, (url, target) => { const tab = window.open(url, target); if (tab) openedSearchTabs.push(tab); return tab; });
      const status = button.closest('nav')?.querySelector('[data-open-search-tabs-status]');
      if (status) status.textContent = result.message;
      startContactImportActivity(button, result);
    });
  }
}
// Returning to this tab (for example after the LinkedIn tabs imported contacts) refreshes the contact tables.
// Free and local; skipped while you are typing in a contact table, and at most once every few seconds.
export function attachContactRefreshOnReturn(doc = document, refresh = refreshImportedContacts, now = () => Date.now()) {
  const button = doc.querySelector('.refresh-imported-contacts-button');
  const reviewId = button?.dataset.reviewId;
  if (!reviewId || doc.__contactRefreshOnReturn) return false;
  doc.__contactRefreshOnReturn = true;
  let last = now(), busy = false;
  doc.addEventListener('visibilitychange', async () => {
    if (doc.visibilityState !== 'visible' || busy || now() - last < 4000) return;
    if (doc.activeElement?.closest?.('.contact-editor-table, .contact-edit-scroll')) return;
    const body = doc.querySelector('.available-imported-contacts-body');
    const before = body ? body.rows.length : 0;
    busy = true; last = now();
    try {
      await refresh(reviewId);
      const after = body ? body.rows.length : 0;
      const status = doc.querySelector('.simple-contact-status');
      if (status && after !== before) status.textContent = `Contacts refreshed when you returned to this tab: ${after} available row${after === 1 ? '' : 's'}.`;
    } catch { /* the Refresh contacts button still works */ } finally { busy = false; }
  });
  return true;
}
// When organisation research found no email domain and none is saved, Find email domain starts by itself once per
// application in this browser (one paid lookup, never repeated or retried automatically).
export const AUTO_DOMAIN_LOOKUP_PREFIX = 'nmp.autoDomainLookup.';
export function startAutomaticDomainLookup(doc = document, storage = globalThis.localStorage) {
  const button = doc.querySelector('.find-email-domain-button[data-auto-find="true"]');
  const input = doc.getElementById('email-domain-input');
  if (!button || button.disabled || (input && input.value.trim())) return false;
  const key = AUTO_DOMAIN_LOOKUP_PREFIX + button.dataset.reviewId;
  try { if (storage?.getItem(key)) return false; storage?.setItem(key, new Date().toISOString()); } catch { return false; }
  button.click();
  const status = doc.getElementById('email-domain-status');
  if (status) status.textContent = 'Research found no email domain, so Find email domain started automatically (one paid lookup)…';
  return true;
}
// Optional: right after polishing, a proposal that needs no human look is used as the current draft automatically.
// Off by default; each proposal is tried once, so a refusal from the server is never resubmitted.
export const AUTO_APPLY_PROPOSAL_KEY = 'nmp.autoApplyProposal';
export const AUTO_APPLIED_NOTICE_KEY = 'nmp.autoAppliedNotice';
export function attachAutoApplyProposal(doc = document, storage = globalThis.localStorage, session = globalThis.sessionStorage) {
  for (const box of doc.querySelectorAll('[data-auto-apply-proposal]')) {
    if (box.dataset.choiceAttached) continue; box.dataset.choiceAttached = 'true';
    try { box.checked = storage?.getItem(AUTO_APPLY_PROPOSAL_KEY) === 'true'; } catch {}
    box.addEventListener('change', () => { try { storage?.setItem(AUTO_APPLY_PROPOSAL_KEY, String(box.checked)); } catch {} });
  }
  try {
    if (session?.getItem(AUTO_APPLIED_NOTICE_KEY)) {
      session.removeItem(AUTO_APPLIED_NOTICE_KEY);
      const editor = doc.getElementById('cover-letter-draft');
      if (editor && !doc.getElementById('apply-refinement-form')) {
        const note = doc.createElement('p'); note.setAttribute('role', 'status'); note.dataset.autoAppliedNotice = '';
        note.textContent = 'The polished proposal was within the word limit with no warnings, so it is now the current draft. Read it before you send.';
        editor.before(note);
      }
    }
  } catch {}
  const form = doc.getElementById('apply-refinement-form');
  let on = false; try { on = storage?.getItem(AUTO_APPLY_PROPOSAL_KEY) === 'true'; } catch {}
  if (!on || !form || form.dataset.autoApplyEligible !== 'true') return false;
  if ((doc.documentElement?.getAttribute?.('data-after-action')||doc.defaultView?.location?.pathname) !== '/cover-letter-refinement') return false; // only straight after polishing
  const version = form.querySelector('[name="proposalBodyVersion"]')?.value || '';
  const key = 'nmp.autoApplied.' + version;
  try { if (!version || session?.getItem(key)) return false; session?.setItem(key, '1'); session?.setItem(AUTO_APPLIED_NOTICE_KEY, '1'); } catch { return false; }
  form.requestSubmit();
  return true;
}
function publishSavedDomainOnLoad() {
  const input = document.getElementById('email-domain-input');
  if (input && input.dataset.manual === 'true' && input.value.trim()) publishEmailDomain(input.value);
}
if (typeof document !== 'undefined') {
  const start = () => { attachSearchTabButtons(); attachToneAdviceChoice(); attachToneTiebreak(); attachToneCoinToss(); attachAutoImportChoice(); attachCloseTabsOnDrafting(document, openedSearchTabs); publishSavedDomainOnLoad(); attachContactRefreshOnReturn(); attachBridgeImportNotices(); attachAutoApplyProposal(); setTimeout(() => startAutomaticDomainLookup(), 0); };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start, { once: true }); else start();
}
