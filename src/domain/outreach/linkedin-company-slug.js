// LinkedIn links an advert to /company/unavailable/ when the company page cannot be shown. That word (and empty
// placeholders) is not a company: links built from it open a page that does not exist, so treat it as no slug.
const PLACEHOLDER_SLUGS = new Set(['unavailable', 'null', 'undefined']);

export function isPlaceholderCompanySlug(slug) {
  return PLACEHOLDER_SLUGS.has(String(slug || '').trim().toLowerCase());
}
