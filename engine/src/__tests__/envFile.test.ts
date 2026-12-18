import { describe, expect, it } from 'vitest';
import { parseEnv } from 'node:util';
import { maskKey, updateEnv } from '../live/envFile';
import { LIVE_PHRASE } from '../live/tradingSettings';

describe('engine/.env editing', () => {
  it('replaces values in place, keeps comments and other lines, appends what is missing', () => {
    const before = '\uFEFF# comentário\r\nTRADING_MODE=PAPER\r\nPORT=8787\r\nBINANCE_API_KEY=\r\n\r\n';
    const after = updateEnv(before, { TRADING_MODE: 'LIVE', BINANCE_API_KEY: 'abc', LIVE_CONFIRMATION: LIVE_PHRASE });
    expect(after).toBe(`# comentário\nTRADING_MODE=LIVE\nPORT=8787\nBINANCE_API_KEY=abc\nLIVE_CONFIRMATION=${LIVE_PHRASE}\n`);
    expect(parseEnv(after)).toMatchObject({ TRADING_MODE: 'LIVE', PORT: '8787', LIVE_CONFIRMATION: LIVE_PHRASE });
  });

  it('only shows the ends of a key', () => {
    expect(maskKey('ABCD1234567890WXYZ')).toBe('ABCD…WXYZ');
    expect(maskKey('short')).toBe('****');
  });
});
