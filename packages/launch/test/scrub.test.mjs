import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { REPO, guardTest } from '../../../tools/scrub/package-guard.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
guardTest([path.join(HERE, '..'), path.join(REPO, 'apps', 'launch')], { scope: 'launch', self: import.meta.url });
