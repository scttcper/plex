import type { PlexObject } from './base/plexObject.ts';
import { fetchItems } from './baseFunctionality.ts';
import { createPlexItem } from './itemFactory.ts';
import { Collections, type LibraryItemMap, type LibrarySearchItem } from './library.ts';
import type { CollectionData } from './library.types.ts';
import type { SearchResult } from './search.types.ts';
import type { PlexServer } from './server.ts';
import { plexItemType } from './util.ts';

export function createLibrarySearchItem(
  server: PlexServer,
  data: SearchResult | CollectionData,
  parent?: PlexObject,
): LibrarySearchItem {
  if (data.type === 'collection') {
    return new Collections(server, data as CollectionData, undefined, parent);
  }
  return createPlexItem(server, data, undefined, parent);
}

export async function fetchLibrarySearchItems(
  server: PlexServer,
  key: string,
  { parent, libtype }: { parent?: PlexObject; libtype?: keyof LibraryItemMap } = {},
): Promise<LibrarySearchItem[]> {
  const items = await fetchItems<SearchResult | CollectionData>(server, key);
  return items
    .filter(item => libtype === undefined || plexItemType(item) === libtype)
    .map(item => createLibrarySearchItem(server, item, parent));
}
