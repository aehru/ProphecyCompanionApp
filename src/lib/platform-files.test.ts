import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

// Metro swaps `x.web.ts` in for `x.ts`, but tsc only ever reads the latter: an
// export missing from the web file type-checks and is undefined in the browser.

const SRC = join(__dirname, '..');
const files = (readdirSync(SRC, { recursive: true }) as string[]).map((f) => f.replaceAll('\\', '/'));
const pairs = files
  .filter((f) => /\.web\.tsx?$/.test(f))
  .map((web) => [web, web.replace('.web.', '.')] as const)
  .filter(([, base]) => files.includes(base));

const exportsOf = (file: string) =>
  [
    ...readFileSync(join(SRC, file), 'utf8').matchAll(
      /^export (?:default )?(?:async )?(?:function|const|class) (\w+)/gm,
    ),
  ].map((m) => m[1]);

describe('web counterparts', () => {
  it('finds the pairs it is meant to check', () => {
    expect(pairs.map(([web]) => web)).toContain('lib/media.web.ts');
  });

  it.each(pairs)('%s exports everything %s does', (web, base) => {
    expect(exportsOf(web)).toEqual(expect.arrayContaining(exportsOf(base)));
  });
});
