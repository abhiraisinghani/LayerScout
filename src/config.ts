/**
 * Site settings.
 *
 * REPO_URL: your GitHub repository, e.g. "https://github.com/your-name/layerscout".
 * When it's set, the live site shows a "Suggest" button on layers people add,
 * which opens a ready-filled GitHub issue proposing the layer.
 * Leave it empty to hide that button.
 */
export const REPO_URL = 'https://github.com/abhiraisinghani/LayerScout';

/** The app's name, shown in the top bar, the About panel and the browser tab. */
export const APP_NAME = 'LayerScout';

/**
 * Preview images on the layer cards: a small map centred on this point at this zoom,
 * drawn from four tiles of each layer. Default: India at zoom 4.
 * A layer whose `bounds` don't include this point is previewed around its own centre instead.
 */
export const PREVIEW = { label: 'India', lat: 22.5, lng: 82.5, z: 4 };
