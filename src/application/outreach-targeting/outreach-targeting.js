// Outreach targeting: the data the contact list needs to tick the right people for you (see targeting-rules.js).
// Read-only over the sent-email record; the settings are one owner preference. No provider calls.
import {normaliseSettings, DEFAULT_SETTINGS} from '../../domain/outreach-targeting/targeting-rules.js';

const SETTINGS_KEY = 'outreachTargeting';

export function createOutreachTargeting({enabled = () => false, sentEmails = () => [], reviewFor = () => null, outcomeFor = null, preferences = null}) {
  const settings = () => {
    try { return normaliseSettings(JSON.parse(preferences?.get(SETTINGS_KEY) || 'null') || DEFAULT_SETTINGS); } catch { return normaliseSettings(DEFAULT_SETTINGS); }
  };
  return {
    settings,
    saveSettings(value) {
      if (!preferences) throw Object.assign(new Error('Settings cannot be saved in this configuration.'), {statusCode: 503});
      const clean = normaliseSettings(value);
      preferences.set(SETTINGS_KEY, JSON.stringify(clean));
      return clean;
    },
    // History only for the addresses on the page, so the page never receives the whole sent record.
    forReview(reviewId, emails = []) {
      const wanted = new Set(emails.map(e => String(e || '').trim().toLowerCase()).filter(e => e.includes('@')).slice(0, 500));
      const history = {};
      for (const sent of (typeof sentEmails === 'function' ? sentEmails() : []) || []) {
        const email = String(sent?.email || '').toLowerCase(), at = Date.parse(sent?.sentAt || '');
        if (!wanted.has(email) || !Number.isFinite(at)) continue;
        const review = sent.reviewId ? reviewFor(sent.reviewId) : null;
        let outcome = '';
        try { outcome = sent.reviewId && typeof outcomeFor === 'function' ? outcomeFor(sent.reviewId)?.label || '' : ''; } catch { outcome = ''; }
        (history[email] ||= []).push({at, jobTitle: String(review?.formData?.jobTitle || sent.jobTitle || '').slice(0, 120), outcome, sameApplication: sent.reviewId === reviewId});
      }
      return {enabled: Boolean(enabled()), settings: settings(), jobTitle: String(reviewFor(reviewId)?.formData?.jobTitle || ''), history};
    }
  };
}
