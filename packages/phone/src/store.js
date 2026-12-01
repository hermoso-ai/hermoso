
import { addCall as addCallRow, CALL_LOG_MAX, MMS_MEDIA_MAX } from './rules.js';

/**
 * @typedef {object} PhoneStore
 * @property {() => Promise<object>} getConsentMap
 * @property {(fn: (map: object) => object) => Promise<object>} updateConsentMap  apply fn to the current map and save it
 * @property {(item: object) => Promise<boolean>} addMessage      false when a message with that id is already kept
 * @property {(id: string, patch: object) => Promise<void>} updateMessage
 * @property {(query?: {acct?: string, peer?: string, limit?: number}) => Promise<object[]>} listMessages
 * @property {(row: object) => Promise<void>} addCall           merge by id (rules.js addCall)
 * @property {() => Promise<object[]>} listCalls
 * @property {(e164: string) => Promise<object>} getNumberSettings
 * @property {(e164: string, settings: object|null) => Promise<void>} setNumberSettings  null removes
 * @property {() => Promise<Record<string, object>>} allNumberSettings
 * @property {(key: string) => Promise<any>} getConfig
 * @property {(key: string, value: any) => Promise<void>} setConfig
 * @property {(key: string) => Promise<boolean>} seenOnce       true the first time a key is seen (webhook de-duplication)
 */

/**
 * @param {{maxMessages?: number}} [opts]
 * @returns {PhoneStore}
 */
export function memoryPhoneStore({ maxMessages = 3000 } = {}) {
  let consent = {};
  let messages = [];
  let calls = [];
  const numbers = new Map();
  const config = new Map();
  const seen = new Map();
  return {
    async getConsentMap() { return consent; },
    async updateConsentMap(fn) { consent = fn(consent) || {}; return consent; },
    async addMessage(item) {
      if (!item || !item.id || messages.some((m) => m.id === item.id)) return false;
      messages.push(item);
      if (messages.length > maxMessages) messages = messages.slice(-maxMessages);
      return true;
    },
    async updateMessage(id, patch) { messages = messages.map((m) => (m.id === id ? { ...m, ...patch } : m)); },
    async listMessages({ acct = '', peer = '', limit = 100 } = {}) {
      return messages.filter((m) => (!acct || m.acct === acct) && (!peer || m.peer === peer)).slice(-Math.max(1, Number(limit) || 100));
    },
    async addCall(row) { calls = addCallRow(calls, row); },
    async listCalls() { return calls.slice(); },
    async getNumberSettings(e164) { return numbers.get(e164) || {}; },
    async setNumberSettings(e164, s) { if (s == null) numbers.delete(e164); else numbers.set(e164, s); },
    async allNumberSettings() { return Object.fromEntries(numbers); },
    async getConfig(key) { return config.get(key); },
    async setConfig(key, value) { if (value == null) config.delete(key); else config.set(key, value); },
    async seenOnce(key) {
      if (seen.has(key)) return false;
      seen.set(key, Date.now());
      if (seen.size > 20_000) seen.delete(seen.keys().next().value);
      return true;
    },
  };
}

export { CALL_LOG_MAX, MMS_MEDIA_MAX };
