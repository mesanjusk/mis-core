// Every menu and Quick-menu link must have a page behind it. An unknown address
// silently opens Home, so a missing route would look like a broken button.
import fs from 'node:fs';
import { expect, test } from 'vitest';
import { ROUTES } from './constants/routes';
import { SIDEBAR_GROUPS } from './constants/sidebarMenu';
import { QUICK_ACTIONS, QUICK_LINKS, QUICK_PAGES } from './constants/quickActions';

const source = fs.readFileSync(`${globalThis.process.cwd()}/src/App.jsx`, 'utf8');
const mounted = new Set([...source.matchAll(/<Route path=(?:\{ROUTES\.(\w+)\}|"([^"]+)")/g)]
  .map(([, key, literal]) => (key ? ROUTES[key] : literal)));

// One address serves every master list.
const listRoute = source.includes('<Route path={`${ROUTES.MASTER_LISTS}/:kind`}');

test('every menu link opens a mounted page', () => {
  const links = [...SIDEBAR_GROUPS.flatMap((group) => group.items), ...QUICK_ACTIONS, ...QUICK_LINKS, ...QUICK_PAGES];
  const broken = links.filter(({ path }) => !path || !mounted.has(path.split('?')[0]) && !(listRoute && path.startsWith(`${ROUTES.MASTER_LISTS}/`))).map(({ label, path }) => `${label}: ${path}`);
  expect(broken).toEqual([]);
});

test('no route is left without an address', () => {
  expect(mounted.has(undefined)).toBe(false);
});
