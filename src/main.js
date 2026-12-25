import { createStandaloneApplication } from './standalone/application.js';
import { startPageLocale } from './i18n/page.js';
import { describeError } from './app/errors.js';
import { t } from './i18n/index.js';
import { CHURCH_MAP, HOSTED, OPENING_VIEW } from './hostedLayers.js';
import { PHOTON_SETTING as photonSetting } from './search/photonSetting.js';

// An admin's sign-in link brings its answer in the address, where the map
// keeps its view: take it out before anything else reads it.
const signIn = /(^#|&)(access_token|error_description)=/.test(location.hash)
  ? location.hash
  : '';
const sharedView = Boolean(location.hash) && !signIn;
// The church map is this site's front page; a shared view opens as shared.
if (!sharedView)
  history.replaceState(
    null,
    '',
    location.pathname + location.search + OPENING_VIEW,
  );

document.documentElement.classList.toggle('hosted', HOSTED);
document.documentElement.classList.toggle('church-map', CHURCH_MAP);
if (CHURCH_MAP) {
  document.title = 'Church Map';
  document.querySelector('.loader-content h2')?.replaceChildren('Church Map');
}

// The page's language loads before any view renders: its catalog, then the
// application that renders in it.
const application = startPageLocale(document).then(() =>
  createStandaloneApplication({
    googleApiKey: import.meta.env.GOOGLE_MAPS_API_KEY,
    cesiumToken: import.meta.env.CESIUM_ION_TOKEN,
    geospatial:
      photonSetting === undefined
        ? {}
        : { endpoints: { photon: photonSetting } },
    allowQaRegistration: import.meta.env.DEV,
  }),
);

application
  .then((app) => app.start())
  .then(async (components) => {
    if (!CHURCH_MAP) return;
    const { startChurchMap } = await import('./churchMap/index.js');
    startChurchMap(components, { signIn, sharedView });
  })
  .catch((error) => {
    console.error("God's Eye View initialization failed:", error);
    const loaderStatus = document.querySelector(
      '#loading-screen .loader-status',
    );
    loaderStatus.textContent = t('Error: {message}', {
      message: describeError(error),
    });
    loaderStatus.style.color = '#ff4444';
  });
