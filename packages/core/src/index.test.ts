import { describe, expect, it } from 'vitest';
import { PackageHealthSchema, parsePackageHealth } from './index';

describe('PackageHealthSchema', () => {
  it('accepts a valid package health payload', () => {
    const result = parsePackageHealth({
      package: '@privacy-agent/core',
      ready: true,
    });

    expect(result).toEqual({
      package: '@privacy-agent/core',
      ready: true,
    });
  });

  it('rejects empty package names and invalid types', () => {
    expect(() => parsePackageHealth({ package: '', ready: true })).toThrow();
    expect(() => parsePackageHealth({ package: '@privacy-agent/core', ready: 'yes' })).toThrow();
    expect(PackageHealthSchema.safeParse(null).success).toBe(false);
  });
});
