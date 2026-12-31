import { describe, expect, it } from 'vitest';
import { MIS_SERVER, serverFor } from './serverAddress';

const OLD_SERVER = 'https://mis-both-p4e5.onrender.com';

describe('serverFor', () => {
  it.each(['dash.sanjusk.in', 'mis-core.vercel.app', 'mis-core-git-main-sanju-sks-projects.vercel.app', 'new-address.sanjusk.in'])(
    '%s uses the server of this MIS, never the old one', (host) => {
      expect(serverFor(host)).toBe(MIS_SERVER);
      expect(serverFor(host, { VITE_API_SERVER: OLD_SERVER })).toBe(MIS_SERVER);
    }
  );

  it('a local run uses its own server', () => {
    expect(serverFor('localhost', { VITE_API_LOCAL: 'http://localhost:5055/api' })).toBe('http://localhost:5055');
    expect(serverFor('127.0.0.1')).toBe('http://localhost:5000');
  });
});
