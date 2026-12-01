import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { guardTest } from '../../../tools/scrub/package-guard.mjs';

guardTest(join(dirname(fileURLToPath(import.meta.url)), '..'), { scope: null, self: import.meta.url });
