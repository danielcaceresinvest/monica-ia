import { describe, expect, it } from 'vitest';
import { briefingDue, dayStamp, shiftTime } from '../../src/main/briefing';

describe('morning briefing', () => {
  it('is due from the set time for two hours, once a day', () => {
    const at = (h: number, m: number) => new Date(2026, 11, 14, h, m);
    expect(briefingDue(9, 0, at(8, 59), undefined)).toBe(false);
    expect(briefingDue(9, 0, at(9, 0), undefined)).toBe(true);
    expect(briefingDue(9, 0, at(10, 59), undefined)).toBe(true);
    expect(briefingDue(9, 0, at(11, 0), undefined)).toBe(false);
    expect(briefingDue(9, 0, at(9, 30), dayStamp(at(7, 0)))).toBe(false);
    expect(briefingDue(9, 0, at(9, 30), dayStamp(new Date(2026, 11, 13, 9, 0)))).toBe(true);
  });

  it('wraps the time around midnight', () => {
    expect(shiftTime(23, 50, 15)).toEqual({ hour: 0, minute: 5 });
    expect(shiftTime(0, 0, -15)).toEqual({ hour: 23, minute: 45 });
  });
});
