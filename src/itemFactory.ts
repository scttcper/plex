import { Album, Artist, Track } from './audio.ts';
import { Playable } from './base/playable.ts';
import type { PlexObject } from './base/plexObject.ts';
import type { PlexItemData } from './baseFunctionality.ts';
import { Unsupported } from './exceptions.ts';
import type { LibraryItemMap } from './library.ts';
import { Photo, Photoalbum } from './photo.ts';
import type { PlexServer } from './server.ts';
import { plexItemType, type Class } from './util.ts';
import { Clip, Episode, Movie, Season, Show } from './video.ts';

/** @inline */
type PlexItemType = Exclude<keyof LibraryItemMap, 'collection'>;
export type HydratedPlexItem = LibraryItemMap[PlexItemType];

// Built on first use. The model modules import each other, so reading these classes while
// the modules are still evaluating can see them before they are defined.
let itemClasses: Record<string, Class<HydratedPlexItem>> | undefined;

function itemClassesByType(): Record<string, Class<HydratedPlexItem>> {
  itemClasses ??= {
    album: Album,
    artist: Artist,
    clip: Clip,
    episode: Episode,
    movie: Movie,
    photo: Photo,
    photoalbum: Photoalbum,
    season: Season,
    show: Show,
    track: Track,
  } satisfies { [K in PlexItemType]: Class<LibraryItemMap[K]> };
  return itemClasses;
}

export function classForPlexType(type: string): Class<HydratedPlexItem> | undefined {
  const classes = itemClassesByType();
  return Object.hasOwn(classes, type) ? classes[type] : undefined;
}

export function createPlexItem(
  server: PlexServer,
  data: { type?: unknown; key?: unknown },
  initpath?: string,
  parent?: PlexObject,
): HydratedPlexItem {
  const type = plexItemType(data);
  const Cls = classForPlexType(type);
  if (!Cls) {
    throw new Unsupported(`Unsupported Plex item type: ${String(data.type)}`);
  }

  const item = new Cls(server, data as PlexItemData, initpath, parent);
  if (
    item instanceof Playable &&
    'playQueueItemID' in data &&
    typeof data.playQueueItemID === 'number'
  ) {
    item.playQueueItemID = data.playQueueItemID;
  }

  return item;
}
