
import * as core from '@hermoso/core';

export const coreHooks = () => core.hooks;

export function defaultCredentialStore() {
  return core.connectors?.credentialStore ?? core.credentialStore ?? null;
}

/** SSRF-guarded fetch for URLs a user supplied (e.g. "upload the image at this link"). */
export function publicFetch() {
  return core.http?.fetchSafe ?? core.fetchSafe ?? null;
}

/** Core's in-memory credential store factory. */
export function coreMemoryStore() {
  const f = core.connectors?.memoryCredentialStore ?? core.memoryCredentialStore;
  if (!f) throw new Error('@hermoso/core does not provide memoryCredentialStore');
  return f();
}
