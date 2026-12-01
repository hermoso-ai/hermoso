export const APP_ICON = {};

/** Register an app icon by key (e.g. 'apple_messages') as a data: URI. */
export function setAppIcon(key, dataUri) {
  if (typeof dataUri === 'string' && /^data:image\//i.test(dataUri)) APP_ICON[key] = dataUri;
  else delete APP_ICON[key];
}
