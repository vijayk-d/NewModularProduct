// Data minimisation before any AI request (privacy review of 19 Dec 2026, finding 2): CV and LinkedIn profile text lose
// email addresses, phone numbers and postal-address lines. The letter's contact block is added locally, so the AI never
// needs them. Pure: text in, text out.

export const REMOVED = '[contact detail removed]';

const EMAIL = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g;
// UK numbers (07…, 01…, 02…, 03…, 08…, with or without +44) and other international numbers written with a leading +.
const UK_PHONE = String.raw`(?:\+44\s?(?:\(0\)\s?)?|\(?0)\d{2,4}\)?[\s-]?\d{3,4}[\s-]?\d{3,4}`;
const INTERNATIONAL_PHONE = String.raw`\+(?!44)\d{1,3}[\s-]?\d{2,5}(?:[\s-]?\d{2,5}){1,4}`;
const PHONE = new RegExp(String.raw`(?<![\w£$€.,/])(?:${UK_PHONE}|${INTERNATIONAL_PHONE})(?![\d.,/])`, 'g');
// A UK postcode (upper case, as written in an address).
const POSTCODE = /\b(?:GIR ?0AA|[A-Z]{1,2}\d[A-Z\d]? ?\d[A-Z]{2})\b/;
// A line that starts like a street address: "12 High Street", "Flat 3, 4 Park Road".
const STREET = /^\s*(?:(?:flat|apartment|unit)\s+\w+,?\s*)?\d+[A-Za-z]?,?\s+(?:[A-Z][\w'-]*\s+){1,4}(?:street|st|road|rd|avenue|ave|lane|ln|close|drive|dr|way|court|ct|place|pl|crescent|gardens|grove|terrace|hill|park|square|mews|row|walk|view)\b\.?/i;
// A labelled contact line: "Email: …", "Mobile – …", "Address: …".
const LABELLED = /^\s*(?:e-?mail|email address|phone|telephone|tel|mobile|mob|cell|address|home address|postal address)\b\s*[:–—-]/i;

export function stripContactDetails(text) {
  if (typeof text !== 'string' || !text) return typeof text === 'string' ? text : '';
  const lines = text.split(/\r?\n/).filter(line => !(LABELLED.test(line) || POSTCODE.test(line) || STREET.test(line)));
  return lines.join('\n').replace(EMAIL, REMOVED).replace(PHONE, REMOVED)
    // Tidy what is left of a contact line: separators between removed items collapse into one.
    .replace(new RegExp(`(?:\\s*[|·•,]\\s*)?\\[contact detail removed\\](?:\\s*[|·•,]\\s*\\[contact detail removed\\])+`, 'g'), m => (/^\s*[|·•,]/.test(m) ? ' ' : '') + REMOVED);
}
