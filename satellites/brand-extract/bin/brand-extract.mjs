#!/usr/bin/env node
import { extractBrand } from '../src/index.mjs';

const args = process.argv.slice(2);
const target = args.find((a) => !a.startsWith('-'));
if (!target || args.includes('-h') || args.includes('--help')) {
  process.stderr.write('usage: brand-extract <domain-or-url> [--no-archive] [--no-products] [--no-pages] [--compact]\n');
  process.exit(target ? 0 : 2);
}
try {
  const kit = await extractBrand(target, {
    archive: !args.includes('--no-archive'),
    products: !args.includes('--no-products'),
    pages: !args.includes('--no-pages'),
  });
  process.stdout.write(JSON.stringify(kit, null, args.includes('--compact') ? 0 : 2) + '\n');
} catch (e) {
  process.stderr.write(`brand-extract: ${e.message}\n`);
  process.exit(1);
}
