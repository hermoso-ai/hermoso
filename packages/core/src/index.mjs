import * as hostedNs from './hosted.mjs';
import * as httpNs from './http.mjs';
import * as connectorsNs from './connectors.mjs';
import * as jobsNs from './jobs.mjs';
import * as storageNs from './storage.mjs';
import * as filesNs from './files.mjs';
import * as providersNs from './providers/index.mjs';

export { hooks, setHooks, resetHooks, normalizeUnits } from './hooks.mjs';
export { HermosoError, isHermosoError } from './errors.mjs';

export const providers = providersNs.providers;
export const {
  configureProviders, registerProvider, createProvider, providerFor, listProviders, KINDS,
  createHostedProvider, createOpenAIProvider, createGoogleProvider, createAnthropicProvider, createMockProvider,
  refToken, renderRefTokens, REF_STYLES, REF_KINDS,
} = providersNs;

export const hosted = Object.freeze({ ...hostedNs });
export const { hostedClient, DEFAULT_BASE_URL } = hostedNs;

export const http = Object.freeze({ ...httpNs });
export const { fetchSafe, assertPublicUrl, isPrivateAddr } = httpNs;

export const connectors = Object.freeze({ ...connectorsNs });
export const { credentialStore, setCredentialStore, fileCredentialStore, memoryCredentialStore, defaultDataDir, defaultAccountId, DEFAULT_ACCOUNT } = connectorsNs;

export const jobs = Object.freeze({ ...jobsNs });
export const { queue, getQueue, setQueue, memoryQueue, sqliteQueue } = jobsNs;

export const storage = Object.freeze({ ...storageNs });
export const { blobStore, getBlobStore, setBlobStore, localBlobStore, s3BlobStore } = storageNs;
export const { fileStore, serveFile, keepLocalFiles } = filesNs;
