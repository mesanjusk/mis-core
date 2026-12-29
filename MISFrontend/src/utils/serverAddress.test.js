import { describe, expect, it } from 'vitest';
import { LIVE_SERVER, TRIAL_SERVER, serverFor } from './serverAddress';

// The build carries the live address, so the trial site must not rely on it.
const env = { VITE_API_SERVER: `${LIVE_SERVER}/api`, VITE_API_LOCAL: 'http://localhost:5055' };

describe('serverFor', () => {
  it.each([
    ['dash.sanjusk.in', LIVE_SERVER],
    ['mis-core.vercel.app', TRIAL_SERVER],
    ['mis-core-git-main-sanju-sks-projects.vercel.app', TRIAL_SERVER],
    ['mis-corex.vercel.app', LIVE_SERVER],
    ['localhost', 'http://localhost:5055'],
  ])('%s uses %s', (host, server) => expect(serverFor(host, env)).toBe(server));

  it('the live site ignores a wrong Vercel setting', () => {
    expect(serverFor('dash.sanjusk.in', { VITE_API_SERVER: TRIAL_SERVER })).toBe(LIVE_SERVER);
  });
});
