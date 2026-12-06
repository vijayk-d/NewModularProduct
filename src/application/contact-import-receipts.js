// What the LinkedIn contact bridge sent recently: one receipt per import request, kept in memory only (no file, no
// schema). Automate compares these with the contacts the application shows, so a tab that sent nothing or contacts
// filed under another email domain are noticed instead of silently missing.
export function createContactImportReceipts({limit = 100, now = () => Date.now()} = {}) {
  const receipts = [];
  return {
    record({sourceUrl = '', emailDomain = '', organisationId = '', sent = 0, imported = 0, duplicates = 0, notAtOrganisation = 0} = {}) {
      receipts.push({at: now(), sourceUrl: String(sourceUrl || '').slice(0, 500), emailDomain: String(emailDomain || '').trim().toLowerCase(),
        organisationId: String(organisationId || ''), sent: Number(sent) || 0, imported: Number(imported) || 0, duplicates: Number(duplicates) || 0,
        total: (Number(imported) || 0) + (Number(duplicates) || 0), notAtOrganisation: Number(notAtOrganisation) || 0});
      if (receipts.length > limit) receipts.splice(0, receipts.length - limit);
    },
    since(at = 0) { const t = Number(at) || 0; return receipts.filter(r => r.at >= t).map(r => ({...r})); }
  };
}
