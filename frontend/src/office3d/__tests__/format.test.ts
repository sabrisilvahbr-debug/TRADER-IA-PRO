import { describe, expect, it } from 'vitest';
import { formatCount, formatMoney, formatPercent, metricTone } from '../UI/format';

const nb = (s: string) => s.replace(/\s/g, ' ');

describe('format', () => {
  it('formats money in the backend currency, with sign when asked', () => {
    expect(nb(formatMoney({ value: 12450, source: 'PAPER' }, 'BRL', true))).toBe('+R$ 12.450,00');
    expect(nb(formatMoney({ value: -80.5, source: 'REAL' }, 'USD'))).toBe('-US$ 80,50');
  });

  it('puts crypto codes after the number', () => {
    expect(nb(formatMoney({ value: 12.345, source: 'PAPER' }, 'USDT', true))).toBe('+12,35 USDT');
    expect(nb(formatMoney({ value: -0.26, source: 'PAPER' }, 'USDT'))).toBe('-0,26 USDT');
  });

  it('formats money without a symbol when the backend sent no currency', () => {
    expect(formatMoney({ value: 1000, source: 'PAPER' }, null)).toBe('1.000,00');
  });

  it('shows a dash for unavailable values, never zero', () => {
    expect(formatMoney({ value: null, source: 'UNAVAILABLE' }, 'BRL')).toBe('—');
    expect(formatPercent({ value: null, source: 'UNAVAILABLE' })).toBe('—');
    expect(formatCount({ value: null, source: 'UNAVAILABLE' })).toBe('—');
  });

  it('formats percent and counts', () => {
    expect(formatPercent({ value: 57.25, source: 'PAPER' })).toBe('57,3%');
    expect(formatCount({ value: 12, source: 'PAPER' })).toBe('12');
  });

  it('colors results by sign, and unavailable as neutral', () => {
    expect(metricTone({ value: 5, source: 'PAPER' })).toBe('profit');
    expect(metricTone({ value: -5, source: 'PAPER' })).toBe('loss');
    expect(metricTone({ value: 0, source: 'PAPER' })).toBe('neutral');
    expect(metricTone({ value: null, source: 'UNAVAILABLE' })).toBe('none');
  });
});
