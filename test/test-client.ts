import { existsSync } from 'node:fs';

import { MyPlexAccount, PlexServer } from '../src/index.ts';

export async function createAccount(): Promise<MyPlexAccount> {
  if (existsSync('.env')) {
    process.loadEnvFile('.env');
  }
  const { PLEX_USERNAME: username, PLEX_PASSWORD: password } = process.env;
  const token = process.env.PLEX_TOKEN ?? process.env.PLEXAPI_AUTH_SERVER_TOKEN;
  if (!token && !(username && password)) {
    throw new Error('Set Plex test credentials in .env or run node --run test:unit.');
  }

  return new MyPlexAccount({
    baseUrl: process.env.PLEXAPI_AUTH_SERVER_BASEURL ?? 'http://localhost:32400',
    username,
    password,
    token,
  }).connect();
}

export async function createClient(): Promise<PlexServer> {
  const account = await createAccount();
  return connectTestServer(account);
}

export async function connectTestServer(account: MyPlexAccount): Promise<PlexServer> {
  const { baseUrl } = account;
  if (!baseUrl) {
    throw new Error('Missing Plex test server URL.');
  }

  // The account may also have players or unrelated servers. Identify the fixture before
  // sending a token or allowing any test to modify its library.
  const { machineIdentifier } = await new PlexServer(baseUrl, '', 2000).identity();
  const resource = (await account.resources()).find(
    item =>
      item.owned &&
      item.provides.split(',').includes('server') &&
      item.clientIdentifier === machineIdentifier,
  );
  if (!machineIdentifier || !resource?.accessToken) {
    throw new Error('The configured test server must be owned by the Plex test account.');
  }

  const server = new PlexServer(baseUrl, resource.accessToken, 2000);
  await server.connect();
  if (server.machineIdentifier !== machineIdentifier) {
    throw new Error('Plex test server identity changed during connection.');
  }
  return server;
}
