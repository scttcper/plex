// @module-tag unit

import { afterEach, expect, it, vi } from 'vitest';

import { MyPlexAccount } from '../src/index.ts';

import { first, itemAt } from './assertions.ts';
import { connectTestServer } from './test-client.ts';

const baseUrl = 'http://fixture.test:32400';
const account = new MyPlexAccount({ token: 'account-token', baseUrl });
const fixture = {
  clientIdentifier: 'fixture',
  provides: 'server',
  owned: true,
  accessToken: 'fixture-token',
};

function mockServer(resources: Array<typeof fixture>, connectedId = 'fixture') {
  return vi
    .spyOn(globalThis, 'fetch')
    .mockResolvedValueOnce(Response.json({ MediaContainer: { machineIdentifier: 'fixture' } }))
    .mockResolvedValueOnce(Response.json(resources))
    .mockResolvedValueOnce(
      Response.json({ MediaContainer: { machineIdentifier: connectedId, ownerFeatures: '' } }),
    );
}

afterEach(() => vi.restoreAllMocks());

it('connects to the configured server with its own token regardless of resource order', async () => {
  const fetch = mockServer([
    { ...fixture, clientIdentifier: 'other', accessToken: 'other-token' },
    fixture,
  ]);
  const server = await connectTestServer(account);
  expect(server.machineIdentifier).toBe('fixture');
  const [url, identity] = first(fetch.mock.calls);
  expect(String(url)).toBe(`${baseUrl}/identity`);
  expect(new Headers(identity?.headers).has('X-Plex-Token')).toBe(false);
  const [root, connection] = itemAt(fetch.mock.calls, 2);
  expect(String(root)).toBe(`${baseUrl}/`);
  expect(new Headers(connection?.headers).get('X-Plex-Token')).toBe('fixture-token');
});

it.each([
  { ...fixture, owned: false },
  { ...fixture, provides: 'player' },
  { ...fixture, clientIdentifier: 'other' },
  { ...fixture, accessToken: '' },
])('rejects an ineligible resource before authenticating to the server (%#)', async resource => {
  const fetch = mockServer([resource]);
  await expect(connectTestServer(account)).rejects.toThrow('must be owned');
  expect(fetch).toHaveBeenCalledTimes(2);
});

it('rejects a server that changes identity after the initial check', async () => {
  mockServer([fixture], 'other');
  await expect(connectTestServer(account)).rejects.toThrow('identity changed');
});
