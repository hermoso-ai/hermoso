import path from 'node:path';
import { REPO, guardTest } from '../../../tools/scrub/package-guard.mjs';

const ROOTS = ['packages/creative', 'satellites/brand-extract', 'satellites/ad-templates', 'satellites/video-captions'].map((p) => path.join(REPO, p));
guardTest(ROOTS, { scope: 'creative', self: import.meta.url });
