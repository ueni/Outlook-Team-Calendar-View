// Access to Outlook on the web (host permissions). Chrome/Edge grant them at install;
// Firefox lets the user switch them off per site, so the views check and offer to ask again.
export const OUTLOOK_ORIGINS = ['https://outlook.office.com/*', 'https://outlook.office365.com/*', 'https://outlook.cloud.microsoft/*'];

export const hasOutlookAccess = () =>
  chrome.permissions.contains({ origins: OUTLOOK_ORIGINS }).catch(() => true);

/** Must run directly in a click handler (user gesture). */
export const requestOutlookAccess = () =>
  chrome.permissions.request({ origins: OUTLOOK_ORIGINS }).catch(() => false);
