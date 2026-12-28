import { decodeCursor, encodeCursor } from './cursor.js';
import { canonicalJson, requestHash } from './request-hash.js';

describe('canonicalJson', () => {
  it('sorts object keys at every depth and keeps array order', () => {
    expect(canonicalJson({ b: 1, a: { d: [2, 1], c: null } })).toBe(
      '{"a":{"c":null,"d":[2,1]},"b":1}',
    );
  });

  it('skips undefined fields, like JSON.stringify', () => {
    expect(canonicalJson({ a: 1, b: undefined })).toBe('{"a":1}');
  });

  it('gives the same hash for the same content and a different one otherwise', () => {
    expect(requestHash({ a: 1, b: 2 })).toBe(requestHash({ b: 2, a: 1 }));
    expect(requestHash({ a: 1 })).not.toBe(requestHash({ a: '1' }));
  });
});

describe('cursor', () => {
  it('round-trips a timestamp with microseconds', () => {
    const cursor = {
      createdAt: '2026-12-28 10:00:00.123456+00',
      id: '00000000-0000-4000-8000-000000000001',
    };
    expect(decodeCursor(encodeCursor(cursor))).toEqual(cursor);
  });

  it.each([
    ['not base64 json', 'abc'],
    ['a bad id', Buffer.from(JSON.stringify(['2026-01-01', 'nope'])).toString('base64url')],
    [
      'a bad date',
      Buffer.from(JSON.stringify(['soon', '00000000-0000-4000-8000-000000000001'])).toString(
        'base64url',
      ),
    ],
  ])('rejects %s', (_case, value) => {
    expect(() => decodeCursor(value)).toThrow('Invalid cursor');
  });
});
