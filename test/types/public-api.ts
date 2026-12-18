import type {
  AccountQueryOptions,
  ActivityNotification,
  AlertTypes,
  ContinueWatchingItemData,
  DiscoveryEntry,
  DownloadOptions,
  HubDirectory,
  HubMetadata,
  LibraryDirectory,
  LibrarySearchItem,
  ManagedHubVisibilityChanges,
  MediaDownload,
  MetadataFieldUpdates,
  MetadataTagEditOptions,
  Movie,
  MyPlexAccount,
  Playable,
  PlayQueueSource,
  PlexModelConstructor,
  PlexServer,
  PlexWebhookPayload,
  Show,
  StreamUrlOptions,
  discover,
} from '../../dist/src/index.js';

export async function lookupTypes(server: PlexServer): Promise<void> {
  const movie: Movie = await server.fetchItem('42', { libtype: 'movie' });
  const shows: Show[] = await server.fetchItems([1, '2'] as const, { libtype: 'show' });
  const mixed: LibrarySearchItem[] = await server.fetchItems([1, 2]);
  const raw: ContinueWatchingItemData[] = await server.continueWatching();
  const models: LibrarySearchItem[] = await server.continueWatching({ hydrate: true });
  // @ts-expect-error A type filter is required to guarantee a movie.
  const unchecked: Movie = await server.fetchItem(1);
  // @ts-expect-error Playlists have a separate endpoint.
  await server.fetchItems([1], { libtype: 'playlist' });
  void [movie, shows, mixed, raw, models, unchecked];
}

export function modelTypes(movie: Movie, constructor: typeof Movie): void {
  const model: PlexModelConstructor<Movie> = constructor;
  const playable: Playable = movie;
  const source: PlayQueueSource = playable;
  const changes: ManagedHubVisibilityChanges = { home: false };
  // @ts-expect-error At least one change must be supplied.
  const empty: ManagedHubVisibilityChanges = {};
  void [model, source, changes, empty];
}

export function directoryTypes(
  library: LibraryDirectory,
  hub: HubDirectory,
  result: HubMetadata,
): void {
  const titles: string[] = [library.title, hub.librarySectionTitle, result.title];
  void titles;
}

export const playbackWebhook: PlexWebhookPayload = {
  event: 'media.play',
  user: true,
  owner: true,
  Account: { id: 1, title: 'Owner' },
  Server: { title: 'Home', uuid: 'server-id' },
  Player: { title: 'Web', uuid: 'web-id', local: true },
  Metadata: { type: 'track', title: 'Seventeen', ratingKey: '42', grandparentTitle: 'Ladytron' },
};

export const serverWebhook: PlexWebhookPayload = {
  event: 'admin.database.backup',
  user: false,
  owner: true,
  Server: playbackWebhook.Server,
};

export function webhookTypes(payload: PlexWebhookPayload): void {
  const title: string | undefined = payload.Metadata?.title;
  // @ts-expect-error Server events can omit the player.
  const player: string = payload.Player.title;
  void [title, player];
}

// Compile against the published declarations with strict consumer settings; never execute.
export async function publicApiTypes(
  account: MyPlexAccount,
  movie: Movie,
  server: PlexServer,
): Promise<void> {
  const text: string = await account.query({ url: 'https://plex.tv/:/ip', responseType: 'text' });
  const query: AccountQueryOptions = { url: 'https://plex.tv/api/v2/ping' };
  const structured: { pong: boolean } = await account.query<{ pong: boolean }>(query);
  const legacyResponse: { pong: boolean } = await account.query(query);
  const unknownResponse = await account.query<unknown>(query);
  // @ts-expect-error Explicitly unknown responses require narrowing.
  const unchecked: { pong: boolean } = unknownResponse;
  // @ts-expect-error Text response types cannot be overridden with an unrelated shape.
  await account.query<{ pong: boolean }>({ ...query, responseType: 'text' });
  const fields: MetadataFieldUpdates = { title: text, userRating: 0, addedAt: new Date() };
  await movie.editFields(fields);
  // @ts-expect-error A rating must be numeric.
  await movie.editFields({ userRating: '5' });
  // @ts-expect-error Known metadata fields are checked; custom fields use edit().
  await movie.editFields({ unknownField: 'value' });
  const tags: MetadataTagEditOptions = { tag: 'pluginTag', items: ['value'] as const };
  await movie.editTags(tags);
  const stream: StreamUrlOptions = {
    protocol: 'dash',
    partIndex: 1,
    directPlay: false,
    pluginOption: 'value',
  };
  const body: ReadableStream<Uint8Array> = await server.stream(movie.getStreamURL(stream));
  const { signal } = new AbortController();
  const options: DownloadOptions = { signal, allVersions: true };
  const downloads: AsyncGenerator<MediaDownload, void> = movie.download(options);
  const version = movie.media[0]!;
  const parts: AsyncGenerator<MediaDownload, void> = version.download({ signal });
  const part: MediaDownload = await version.parts[0]!.download();
  // @ts-expect-error A selected version cannot request other versions.
  version.download({ allVersions: true });
  // @ts-expect-error Stream option values must be scalar.
  movie.getStreamURL({ protocol: ['dash'] });
  const discovery: Awaited<ReturnType<typeof discover>> = [] satisfies DiscoveryEntry[];
  void [structured, legacyResponse, unchecked, body, downloads, parts, part, discovery];
}

export const activityNotification: ActivityNotification = {
  type: 'activity',
  size: 2,
  ActivityNotification: [
    { uuid: 'ended', event: 'ended' },
    {
      uuid: 'updated',
      event: 'updated',
      Activity: {
        uuid: 'updated',
        type: 'media.optimize',
        cancellable: true,
        userID: 42,
        title: 'Optimizing',
        subtitle: '',
        progress: 75,
      },
    },
  ],
} satisfies Extract<AlertTypes, { type: 'activity' }>;

export const reachabilityNotification: Extract<
  import('../../dist/src/index.js').AlertTypes,
  { type: 'reachability' }
> = {
  type: 'reachability',
  size: 1,
  ReachabilityNotification: [{ reachability: true }],
};

export const backgroundQueueNotification: Extract<
  import('../../dist/src/index.js').AlertTypes,
  { type: 'backgroundProcessingQueue' }
> = {
  type: 'backgroundProcessingQueue',
  size: 1,
  BackgroundProcessingQueueEventNotification: [{ queueID: 1, event: 'queueRegenerated' }],
};

export function optionalFileTypes(part: import('../../dist/src/index.js').MediaPart): void {
  // @ts-expect-error Not every media part has a local filename.
  const file: string = part.file;
  void file;
}
