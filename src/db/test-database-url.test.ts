import { describe, expect, it } from 'vitest';
import { directConnectionUrl, getTestDatabaseUrl } from './test-database-url.mts';

const dev = 'postgresql://u:p@ep-dev-123-pooler.eu-central-1.aws.neon.tech/neondb?sslmode=require';
const devDirect = 'postgresql://u:p@ep-dev-123.eu-central-1.aws.neon.tech/neondb?sslmode=require';
const test = 'postgresql://u:p@ep-test-456-pooler.eu-central-1.aws.neon.tech/neondb?sslmode=require';

describe('directConnectionUrl', () => {
  it('drops "-pooler" from a Neon host and keeps everything else', () => {
    expect(directConnectionUrl(dev)).toBe(devDirect);
    expect(
      directConnectionUrl(
        'postgresql://u:p@ep-dev-123-pooler.c-10.eu-central-1.aws.neon.tech/neondb?sslmode=require&channel_binding=require',
      ),
    ).toBe('postgresql://u:p@ep-dev-123.c-10.eu-central-1.aws.neon.tech/neondb?sslmode=require&channel_binding=require');
  });

  it('leaves a direct or non-Neon URL unchanged', () => {
    expect(directConnectionUrl(devDirect)).toBe(devDirect);
    expect(directConnectionUrl('postgresql://u:p@localhost:5432/alizon')).toBe('postgresql://u:p@localhost:5432/alizon');
  });
});

describe('getTestDatabaseUrl', () => {
  it('returns undefined when DATABASE_URL_TEST is not set or blank', () => {
    expect(getTestDatabaseUrl({ DATABASE_URL: dev })).toBeUndefined();
    expect(getTestDatabaseUrl({ DATABASE_URL: dev, DATABASE_URL_TEST: '  ' })).toBeUndefined();
  });

  it('returns the test branch URL', () => {
    expect(getTestDatabaseUrl({ DATABASE_URL: dev, DATABASE_URL_UNPOOLED: devDirect, DATABASE_URL_TEST: test })).toBe(
      test,
    );
  });

  it('refuses the dev database, pooled or direct', () => {
    expect(() => getTestDatabaseUrl({ DATABASE_URL: dev, DATABASE_URL_TEST: dev })).toThrow(/same database/);
    expect(() => getTestDatabaseUrl({ DATABASE_URL: dev, DATABASE_URL_TEST: devDirect })).toThrow(/same database/);
    expect(() => getTestDatabaseUrl({ DATABASE_URL_UNPOOLED: devDirect, DATABASE_URL_TEST: dev })).toThrow(
      /DATABASE_URL_UNPOOLED/,
    );
  });

  it('allows a different database name on the same branch', () => {
    const otherDb = dev.replace('/neondb?', '/alizon_test?');
    expect(getTestDatabaseUrl({ DATABASE_URL: dev, DATABASE_URL_TEST: otherDb })).toBe(otherDb);
  });
});
