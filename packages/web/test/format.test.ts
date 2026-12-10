import { describe, expect, it } from 'vitest';
import { isBlockedMixedContent } from '../src/format.ts';

describe('isBlockedMixedContent', () => {
  it('flags http to a LAN host from an https page', () => {
    expect(isBlockedMixedContent('https:', 'http://umbrel.local:3006/api')).toBe(true);
    expect(isBlockedMixedContent('https:', ' HTTP://192.168.1.5/api')).toBe(true);
  });
  it('allows loopback hosts', () => {
    expect(isBlockedMixedContent('https:', 'http://localhost:3006/api')).toBe(false);
    expect(isBlockedMixedContent('https:', 'http://127.0.0.1/api')).toBe(false);
    expect(isBlockedMixedContent('https:', 'http://[::1]:8080/api')).toBe(false);
  });
  it('allows https urls, empty input and non-https pages', () => {
    expect(isBlockedMixedContent('https:', 'https://node.example/api')).toBe(false);
    expect(isBlockedMixedContent('https:', '')).toBe(false);
    expect(isBlockedMixedContent('file:', 'http://umbrel.local:3006/api')).toBe(false);
    expect(isBlockedMixedContent('http:', 'http://umbrel.local:3006/api')).toBe(false);
  });
});
