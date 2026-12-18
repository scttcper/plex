import { parseArgs } from 'node:util';

import type { MyPlexResource } from '../src/myplex.ts';
import { createAccount } from '../test/test-client.ts';

type Resource = Pick<MyPlexResource, 'clientIdentifier' | 'name' | 'owned' | 'provides' | 'delete'>;

export async function cleanup(resources: readonly Resource[], serverId?: string): Promise<void> {
  const servers = resources.filter(
    resource => resource.owned && resource.provides.split(',').includes('server'),
  );
  if (!serverId) {
    console.log('Use --server-id <identifier> to unlink one test server.');
    for (const server of servers) {
      console.log(`${server.name} (${server.clientIdentifier})`);
    }
    return;
  }

  const target = servers.find(server => server.clientIdentifier === serverId);
  if (!target) {
    throw new Error('No owned Plex server matches that identifier.');
  }
  await target.delete();
  console.log(`Unlinked ${target.name} (${serverId})`);
}

if (import.meta.main) {
  const { values } = parseArgs({
    args: process.argv.slice(2).filter(arg => arg !== '--'),
    options: { 'server-id': { type: 'string' } },
  });
  const account = await createAccount();
  await cleanup(await account.resources(), values['server-id']);
}
