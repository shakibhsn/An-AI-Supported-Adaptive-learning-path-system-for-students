import { describe, expect, it } from 'vitest';
import { firstNameOf, fmtMinutes, greetingFor, initialsOf, topicsLabel, topicsPercent } from './format';

describe('display helpers (same behaviour as Phase 1)', () => {
  it('greets by time of day', () => {
    expect(greetingFor(new Date(2026, 10, 11, 9))).toBe('Good morning');
    expect(greetingFor(new Date(2026, 10, 11, 14))).toBe('Good afternoon');
    expect(greetingFor(new Date(2026, 10, 11, 19))).toBe('Good evening');
    expect(greetingFor(new Date(2026, 10, 11, 23))).toBe('Good evening');
  });
  it('first name and initials', () => {
    expect(firstNameOf('  Nadia  Rahman ')).toBe('Nadia');
    expect(firstNameOf('')).toBe('there');
    expect(initialsOf('Nadia Rahman')).toBe('NR');
    expect(initialsOf('shakib')).toBe('SH');
    expect(initialsOf(null)).toBe('—');
  });
  it('minutes', () => {
    expect(fmtMinutes(0)).toBe('0m');
    expect(fmtMinutes(59 * 60)).toBe('59m');
    expect(fmtMinutes(125 * 60)).toBe('2h 5m');
  });
  it('Topics Completed uses the server numbers and never invents progress', () => {
    expect(topicsLabel(8, 24)).toBe('8 / 24 Topics');
    expect(topicsLabel(undefined, undefined)).toBe('0 / 0 Topics');
    expect(topicsPercent(8, 24)).toBe(33);
    expect(topicsPercent(0, 0)).toBe(0);
    expect(topicsPercent(30, 24)).toBe(100);
  });
});
