// Firefox variant of manifest.json, built from the same source (see tools/pack.mjs).
export const GECKO_ID = 'outlook-team-calendar-view@ueni';
export const FIREFOX_MIN = '140.0'; // MAIN-world content scripts (128) and data_collection_permissions (140, ESR)

export function firefoxManifest(chromeManifest) {
  const m = structuredClone(chromeManifest);
  delete m.minimum_chrome_version;
  // Firefox has no extension service workers: the same module runs as a background script.
  m.background = { scripts: [chromeManifest.background.service_worker], type: 'module' };
  if (m.options_page) { m.options_ui = { page: m.options_page, open_in_tab: true }; delete m.options_page; }
  m.browser_specific_settings = {
    gecko: {
      id: GECKO_ID,
      strict_min_version: FIREFOX_MIN,
      // Nothing is sent to the author or third parties; Outlook data goes only to Outlook itself.
      data_collection_permissions: { required: ['none'] },
    },
  };
  return m;
}
