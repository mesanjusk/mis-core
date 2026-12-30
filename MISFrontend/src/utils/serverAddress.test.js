import { describe, expect, it } from 'vitest';
import { LIVE_SERVER, TRIAL_SERVER, serverFor } from './serverAddress';

// Only dash.sanjusk.in is the old MIS; every other address is the new one.
const env = { VITE_API_SERVER: `${TRIAL_SERVER}/api`, VITE_API_LOCAL: 'http://localhost:5055' };

describe('serverFor', () => {
  it.each([
    ['dash.sanjusk.in', LIVE_SERVER],
    ['mis-core.vercel.app', TRIAL_SERVER],
    ['mis-core-git-main-sanju-sks-projects.vercel.app', TRIAL_SERVER],
    ['mis-corex.vercel.app', TRIAL_SERVER],
    ['new-address.sanjusk.in', TRIAL_SERVER],
    ['localhost', 'http://localhost:5055'],
  ])('%s uses %s', (host, server) => expect(serverFor(host, env)).toBe(server));

  it('the new site never falls back to the old server', () => {
    expect(serverFor('mis-core.vercel.app', { VITE_API_SERVER: LIVE_SERVER })).toBe(TRIAL_SERVER);
    expect(serverFor('new-address.sanjusk.in')).toBe(TRIAL_SERVER);
  });

  it('the old site ignores a wrong Vercel setting', () => {
    expect(serverFor('dash.sanjusk.in', { VITE_API_SERVER: TRIAL_SERVER })).toBe(LIVE_SERVER);
  });
});
