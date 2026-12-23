import { describe, expect, it } from 'vitest';
import { FAMILY_LINKS } from '../src/ui/links';

describe('links to the other Tefitzco tools', () => {
  // Each tool lives on its own subdomain; tefitzco.com/<tool> answers 404.
  it.each(Object.entries(FAMILY_LINKS))('%s uses its subdomain', (tool, url) => {
    expect(url).toBe(`https://${tool}.tefitzco.com`);
  });
});
