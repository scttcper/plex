import type { PlexSessionUser } from './session.types.ts';
import type { LiteralUnion } from './util.ts';

/** JSON in the multipart `payload` field of a [Plex webhook](https://support.plex.tv/articles/115002267687-webhooks/). */
export interface PlexWebhookPayload {
  event: LiteralUnion<
    | 'admin.database.backup'
    | 'admin.database.corrupted'
    | 'device.new'
    | 'library.new'
    | 'library.on.deck'
    | 'media.pause'
    | 'media.play'
    | 'media.rate'
    | 'media.resume'
    | 'media.scrobble'
    | 'media.stop'
    | 'playback.started'
  >;
  /** Whether the acting user's webhook subscription triggered delivery. */
  user: boolean;
  /** Whether the server owner's webhook subscription triggered delivery. */
  owner: boolean;
  Server: { title: string; uuid: string };
  Account?: PlexSessionUser;
  Player?: {
    title: string;
    uuid: string;
    local?: boolean;
    publicAddress?: string;
  };
  /** Raw Plex metadata. Server events such as database backups can omit it. */
  Metadata?: {
    type: string;
    title: string;
    ratingKey?: string;
    key?: string;
    guid?: string;
    librarySectionID?: number;
    librarySectionType?: string;
    librarySectionTitle?: string;
    parentKey?: string;
    parentRatingKey?: string;
    parentTitle?: string;
    parentThumb?: string;
    grandparentKey?: string;
    grandparentRatingKey?: string;
    grandparentTitle?: string;
    grandparentThumb?: string;
    grandparentArt?: string;
    index?: number;
    parentIndex?: number;
    year?: number;
    summary?: string;
    thumb?: string;
    art?: string;
    duration?: number;
    viewOffset?: number;
    viewCount?: number;
    ratingCount?: number;
    userRating?: number;
    addedAt?: number;
    updatedAt?: number;
    [key: string]: unknown;
  };
}
