import { describe, expect, it } from 'vitest';
import { isBlockedMixedContent, money, parseNum } from '../src/format.ts';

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

describe('parseNum', () => {
  it('reads plain and full-width numbers', () => {
    expect(parseNum('1234.5')).toBe(1234.5);
    expect(parseNum('１２３')).toBe(123);
    expect(parseNum(' 1 000 ')).toBe(1000);
  });
  it('treats groups of three as thousands separators', () => {
    expect(parseNum('1,234,567.8')).toBe(1234567.8);
    expect(parseNum('60,000')).toBe(60000);
    expect(parseNum('200,000,000')).toBe(200000000);
  });
  it('treats a lone comma as a decimal point otherwise', () => {
    expect(parseNum('1,5')).toBe(1.5);
    expect(parseNum('0,25')).toBe(0.25);
    expect(parseNum('1,50')).toBe(1.5);
  });
  it('rejects ambiguous input', () => {
    expect(parseNum('1,5,5')).toBeNaN();
    expect(parseNum('1,23,456')).toBeNaN();
    expect(parseNum('1,234,5')).toBeNaN();
    expect(parseNum('1,5.5')).toBeNaN();
    expect(parseNum(',5,')).toBeNaN();
    expect(parseNum('')).toBeNaN();
    expect(parseNum('abc')).toBeNaN();
  });
});

describe('money roundUp', () => {
  it('rounds up when asked and to nearest otherwise', () => {
    expect(money(59960.4, 'USD', 'en-US')).toBe('$59,960');
    expect(money(59960.4, 'USD', 'en-US', true)).toBe('$59,961');
    expect(money(59960, 'USD', 'en-US', true)).toBe('$59,960');
    expect(money(12.341, 'USD', 'en-US', true)).toBe('$12.35');
  });
});
