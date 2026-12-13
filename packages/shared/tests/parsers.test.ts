import { describe, expect, it } from 'vitest';
import {
  formatBidirectionalLink,
  MAX_PAGES_LIMIT,
  parseBidirectionalLinks,
  parsePageRange,
  sanitizeFtsQuery,
  validatePageOrder,
} from '../src/index.js';

describe('@omnipdf/shared parsers', () => {
  describe('parsePageRange', () => {
    it('parses single pages, ranges, and combined expressions', () => {
      expect(parsePageRange('1', 5)).toEqual([1]);
      expect(parsePageRange('1,3,5-8', 10)).toEqual([1, 3, 5, 6, 7, 8]);
      expect(parsePageRange(' 2 - 4 , 1 ', 5)).toEqual([2, 3, 4, 1]);
      expect(parsePageRange('1-3, 2-4', 5)).toEqual([1, 2, 3, 4]);
      expect(parsePageRange('3-3', 5)).toEqual([3]);
    });

    it('rejects empty, malformed, zero, negative, inverted, and out-of-bounds ranges', () => {
      expect(() => parsePageRange('', 10)).toThrow();
      expect(() => parsePageRange('   ', 10)).toThrow();
      expect(() => parsePageRange('0', 10)).toThrow();
      expect(() => parsePageRange('0-3', 10)).toThrow();
      expect(() => parsePageRange('-5', 10)).toThrow();
      expect(() => parsePageRange('1--3', 10)).toThrow();
      expect(() => parsePageRange('8-5', 10)).toThrow();
      expect(() => parsePageRange('1,11', 10)).toThrow();
      expect(() => parsePageRange('5-12', 10)).toThrow();
      expect(() => parsePageRange('1,,3', 10)).toThrow();
      expect(() => parsePageRange(',1', 10)).toThrow();
      expect(() => parsePageRange('1,', 10)).toThrow();
      expect(() => parsePageRange('1-2-3', 10)).toThrow();
      expect(() => parsePageRange('abc', 10)).toThrow();
      expect(() => parsePageRange('1.5', 10)).toThrow();
      expect(() => parsePageRange('1-2', 0)).toThrow();
      expect(() => parsePageRange('1-2', -3)).toThrow();
      expect(() => parsePageRange('1-2', 2.5)).toThrow();
    });

    it('rejects DoS and > MAX_PAGES_LIMIT ranges immediately', () => {
      expect(() => parsePageRange('1-99999999', 10)).toThrow();
      expect(() => parsePageRange(`1-${MAX_PAGES_LIMIT + 1}`, MAX_PAGES_LIMIT + 100)).toThrow();
      const tooManyTokens = Array.from({ length: MAX_PAGES_LIMIT + 1 }, () => '1').join(',');
      expect(() => parsePageRange(tooManyTokens, 10)).toThrow();
    });
  });

  describe('validatePageOrder', () => {
    it('validates valid page orders and returns a fresh array', () => {
      const input = [3, 1, 2];
      const output = validatePageOrder(input, 3);
      expect(output).toEqual([3, 1, 2]);
      expect(output).not.toBe(input);
      expect(validatePageOrder([2, 2, 1], 3)).toEqual([2, 2, 1]);
    });

    it('rejects empty arrays, non-integers, out-of-range pages, and excessive lengths', () => {
      expect(() => validatePageOrder([], 5)).toThrow();
      expect(() => validatePageOrder([0], 5)).toThrow();
      expect(() => validatePageOrder([-1], 5)).toThrow();
      expect(() => validatePageOrder([6], 5)).toThrow();
      expect(() => validatePageOrder([1.5], 5)).toThrow();
      expect(() => validatePageOrder([Number.NaN], 5)).toThrow();
      expect(() => validatePageOrder([1], 0)).toThrow();
      const oversized = Array.from({ length: MAX_PAGES_LIMIT + 1 }, () => 1);
      expect(() => validatePageOrder(oversized, 5)).toThrow();
    });
  });

  describe('parseBidirectionalLinks & formatBidirectionalLink', () => {
    it('extracts all supported bidirectional link formats and ignores malformed ones', () => {
      const md = [
        '# Study Notes',
        'See [[pdf:doc-1#p=4]] for the proof.',
        'Also check [[pdf:doc_2.v1#p=12|Theorem 3.2]] and [[pdf:doc-3]].',
        'Optional label without page: [[pdf:doc-4|Overview]].',
        'Malformed: [[pdf:]] [[pdf:#p=2]] [[pdf:doc-1#p=0]] [[pdf:doc-1#p=-4]]',
        'More malformed: [[pdf:doc-1#p=abc]] [[pdf:doc-1#foo=2]] [[pdf:doc-1|]]',
        'Wrong scheme or unclosed: [[note:abc]] [[pdf:doc-1#p=2 [[pdf:bad id#p=1]]',
        `Out of limit page: [[pdf:doc-1#p=${MAX_PAGES_LIMIT + 1}]]`,
      ].join('\n');

      const links = parseBidirectionalLinks(md);
      expect(links).toEqual([
        { raw: '[[pdf:doc-1#p=4]]', documentId: 'doc-1', page: 4 },
        {
          raw: '[[pdf:doc_2.v1#p=12|Theorem 3.2]]',
          documentId: 'doc_2.v1',
          page: 12,
          label: 'Theorem 3.2',
        },
        { raw: '[[pdf:doc-3]]', documentId: 'doc-3' },
        { raw: '[[pdf:doc-4|Overview]]', documentId: 'doc-4', label: 'Overview' },
      ]);
    });

    it('formats valid links and round-trips through parseBidirectionalLinks', () => {
      const a = formatBidirectionalLink('doc-1');
      const b = formatBidirectionalLink('doc-1', 7);
      const c = formatBidirectionalLink('doc-1', 7, 'Chapter 2');
      const d = formatBidirectionalLink('doc-1', undefined, 'Appendix A');

      expect(a).toBe('[[pdf:doc-1]]');
      expect(b).toBe('[[pdf:doc-1#p=7]]');
      expect(c).toBe('[[pdf:doc-1#p=7|Chapter 2]]');
      expect(d).toBe('[[pdf:doc-1|Appendix A]]');

      expect(parseBidirectionalLinks(`${a} ${b} ${c} ${d}`)).toEqual([
        { raw: a, documentId: 'doc-1' },
        { raw: b, documentId: 'doc-1', page: 7 },
        { raw: c, documentId: 'doc-1', page: 7, label: 'Chapter 2' },
        { raw: d, documentId: 'doc-1', label: 'Appendix A' },
      ]);
    });

    it('rejects invalid inputs to formatBidirectionalLink', () => {
      expect(() => formatBidirectionalLink('')).toThrow();
      expect(() => formatBidirectionalLink('doc with space')).toThrow();
      expect(() => formatBidirectionalLink('doc-1', 0)).toThrow();
      expect(() => formatBidirectionalLink('doc-1', -1)).toThrow();
      expect(() => formatBidirectionalLink('doc-1', 1.5)).toThrow();
      expect(() => formatBidirectionalLink('doc-1', MAX_PAGES_LIMIT + 1)).toThrow();
      expect(() => formatBidirectionalLink('doc-1', 1, 'bad|label')).toThrow();
      expect(() => formatBidirectionalLink('doc-1', 1, 'bad]label')).toThrow();
    });
  });

  describe('sanitizeFtsQuery', () => {
    it('builds safe quoted prefix tokens and preserves Unicode words', () => {
      expect(sanitizeFtsQuery('hello world')).toBe('"hello"* "world"*');
      expect(sanitizeFtsQuery('información técnica 2026')).toBe(
        '"información"* "técnica"* "2026"*',
      );
    });

    it('strips FTS5 operators, unbalanced quotes, punctuation, and control characters', () => {
      expect(sanitizeFtsQuery('invoice OR secret NOT draft AND final NEAR/5')).toBe(
        '"invoice"* "secret"* "draft"* "final"* "5"*',
      );
      expect(sanitizeFtsQuery('"unclosed quote')).toBe('"unclosed"* "quote"*');
      expect(sanitizeFtsQuery('title:secret +body^2 (foo*)')).toBe(
        '"title"* "secret"* "body"* "2"* "foo"*',
      );
      expect(sanitizeFtsQuery('alpha\u0000\u0007\u001f\u007fbeta\n\tgamma')).toBe(
        '"alpha"* "beta"* "gamma"*',
      );
    });

    it('returns empty string when nothing safe remains and caps token count', () => {
      expect(sanitizeFtsQuery('')).toBe('');
      expect(sanitizeFtsQuery('   \u0000\n\t  ')).toBe('');
      expect(sanitizeFtsQuery('"""***((()))::--')).toBe('');
      expect(sanitizeFtsQuery('AND OR NOT NEAR and or not near')).toBe('');

      const fiftyWords = Array.from({ length: 50 }, (_, i) => `word${i}`).join(' ');
      const sanitized = sanitizeFtsQuery(fiftyWords);
      expect(sanitized.split(' ')).toHaveLength(20);
    });
  });
});
