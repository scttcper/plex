import { FetchError, ofetch } from 'ofetch';

import { AlertListener, type AlertListenerOptions } from './alert.ts';
import type { AlertTypes } from './alert.types.ts';
import { buildQueryKey, fetchItems, findItems } from './baseFunctionality.ts';
import { PlexClient } from './client.ts';
import { BASE_HEADERS, TIMEOUT, X_PLEX_CONTAINER_SIZE } from './config.ts';
import { BadRequest, NotFound } from './exceptions.ts';
import {
  Collections,
  Hub,
  Library,
  type CreateCollectionOptions,
  type HubSearchOptions,
  type LibraryItemMap,
  type LibrarySearchItem,
} from './library.ts';
import type { LibraryRootResponse } from './library.types.ts';
import { fetchLibrarySearchItems } from './libraryItems.ts';
import { MyPlexAccount, MyPlexUser } from './myplex.ts';
import {
  Conversion,
  createOptimizedVersion,
  fetchOptimizedItems,
  Optimized,
  TranscodeJob,
  type CreateOptimizedVersionOptions,
} from './optimized.ts';
import { Playlist, type CreatePlaylistOptions, type PlaylistContentType } from './playlist.ts';
import { PlayQueue } from './playqueue.ts';
import type { CreatePlayQueueOptions, PlayQueueSource } from './playqueue.types.ts';
import { Agent, SEARCHTYPES, searchType } from './search.ts';
import type { AgentData } from './search.types.ts';
import type {
  ServerAccount,
  ServerIdentity,
  ServerRelease,
  BandwidthOptions,
  ConnectionInfo,
  ContinueWatchingItemData,
  HistoryMediaContainer,
  HistoryResult,
  ServerRootResponse,
  HistoryOptions,
  TranscodeImageOptions,
} from './server.types.ts';
import { registerPlexServer } from './serverFactory.ts';
import {
  Activity,
  ButlerTask,
  ServerFile,
  ServerPath,
  type ServerBrowseItem,
  StatisticsBandwidth,
  StatisticsResources,
  SystemAccount,
  SystemDevice,
  type ServerWalkEntry,
} from './serverModels.ts';
import type { ButlerTaskData, ServerFileData, ServerPathData } from './serverModels.types.ts';
import { createPlexSessionItem, createPlexTranscodeSession } from './session.ts';
import type {
  PlexPlaybackSession,
  PlexSessionItem,
  PlexSessionItemData,
  PlexTranscodeSession,
  PlexTranscodeSessionData,
} from './session.types.ts';
import { type SettingResponse, Settings } from './settings.ts';
import { parsePlexBoolean, encodeBase64, type MediaContainer, readMediaContainer } from './util.ts';

export interface ServerBrowseOptions {
  /** Server-visible path or a ServerPath object returned by browse(). Omit to browse roots. */
  path?: string | ServerPath;
  /** Include files in addition to directories. Defaults to true. */
  includeFiles?: boolean;
}

export interface ServerSearchOptions extends HubSearchOptions {
  /** Return only results belonging to this library section. */
  sectionId?: string | number;
}

export interface MetadataLookupOptions {
  /** Only return items of this Plex type. */
  libtype?: keyof LibraryItemMap;
}

function metadataId(key: string | number): string {
  const id = String(key);
  if (!/^\d+$/.test(id) || (typeof key === 'number' && !Number.isSafeInteger(key))) {
    throw new BadRequest('Expected a numeric Plex rating key.');
  }
  return id;
}

export interface ServerPlaylistsOptions {
  /** Limit results to audio, video, or photo playlists. */
  playlistType?: PlaylistContentType;
  /** Limit results to a library section. */
  sectionId?: number | string;
  /** Partial title search performed by Plex. */
  title?: string;
  /** One or more Plex playlist sort expressions. */
  sort?: string | readonly string[];
  /** Optional local result filters such as `title__iexact`. */
  filters?: Record<string, boolean | number | string>;
}

type BrowseResponse = {
  Path?: ServerPathData[];
  File?: ServerFileData[];
};

/**
 * This is the main entry point to interacting with a Plex server. It allows you to
 * list connected clients, browse your library sections and perform actions such as
 * emptying trash. If you do not know the auth token required to access your Plex
 * server, or simply want to access your server with your username and password, you
 * can also create an PlexServer instance from {@link MyPlexAccount}.
 */
export class PlexServer {
  baseurl: string;
  token: string;
  /**
   * Default request timeout in milliseconds.
   * @default 30000
   */
  timeout: number;
  key = '/';
  /** True if server allows camera upload */
  declare allowCameraUpload: boolean;
  /** True if server allows channel access (iTunes?) */
  declare allowChannelAccess: boolean;
  /** True is server allows media to be deleted. */
  declare allowMediaDeletion: boolean;
  /** True is server allows sharing */
  declare allowSharing: boolean;
  /** True is server allows sync */
  declare allowSync: boolean;
  /** Unknown */
  declare allowTuners: boolean;
  /** Plex server API version. */
  declare apiVersion?: string;
  /** Unknown */
  declare livetv: number;
  /** Unknown */
  declare backgroundProcessing: boolean;
  /** True if server has an HTTPS certificate */
  declare certificate: boolean;
  /** Unknown */
  declare companionProxy: boolean;
  /** Unknown */
  declare diagnostics: string;
  /** Unknown */
  declare eventStream: boolean;
  /** Human friendly name for this server */
  declare friendlyName: string;
  /**
   * True if `Hub Search <https!://www.plex.tv/blog
   * /seek-plex-shall-find-leveling-web-app/>`_ is enabled. I believe this
   * is enabled for everyone
   */
  declare hubSearch: boolean;
  /** Unique ID for this server (looks like an md5) */
  declare machineIdentifier?: string;
  /**
   * True if `multiusers <https!://support.plex.tv/hc/en-us/articles/200250367-Multi-User-Support>`_ are enabled.
   */
  declare multiuser: boolean;
  /** Unknown (True if logged into myPlex?) */
  declare myPlex: boolean;
  /** Unknown (ex!: mapped) */
  declare myPlexMappingState: string;
  /** Unknown (ex!: ok). */
  declare myPlexSigninState: string;
  /** True if you have a myPlex subscription */
  declare myPlexSubscription: boolean;
  /** Email address if signed into myPlex (user@example.com) */
  declare myPlexUsername: string;
  /** True if item clusters are enabled. */
  declare itemClusters: boolean;
  /** True if media providers are enabled. */
  declare mediaProviders: boolean;
  /** Plex server country code. */
  declare countryCode: string;
  /** Server offline transcode capability flag. */
  declare offlineTranscode?: number;
  /**
   * List of features allowed by the server owner. This may be based
   * on your PlexPass subscription. Features include!: camera_upload, cloudsync,
   * content_filter, dvr, hardware_transcoding, home, lyrics, music_videos, pass,
   * photo_autotags, premium_music_metadata, session_bandwidth_restrictions, sync,
   * trailers, webhooks (and maybe more).
   */
  declare ownerFeatures: string[];
  /**
   * True if photo `auto-tagging <https!://support.plex.tv/hc/en-us/articles/234976627-Auto-Tagging-of-Photos>`_ is enabled.
   */
  declare photoAutoTag?: boolean;
  /** Platform the server is hosted on (ex!: Linux) */
  declare platform: string;
  /** Platform version (ex!: '6.1 (Build 7601)', '4.4.0-59-generic'). */
  declare platformVersion: string;
  /** Unknown */
  declare pluginHost: boolean;
  /** Unknown */
  declare readOnlyLibraries: boolean;
  /** Unknown */
  declare requestParametersInCookie?: boolean;
  /**
   * Current `Streaming Brain <https!://www.plex.tv/blog/mcstreamy-brain-take-world-two-easy-steps/>`_ version.
   */
  declare streamingBrainVersion: number;
  declare streamingBrainABRVersion: number;
  /**
   * True if `syncing to a device <https!://support.plex.tv/hc/en-us/articles/201053678-Sync-Media-to-a-Device>`_ is enabled.
   */
  declare sync: boolean;
  /**
   * Number of active video transcoding sessions.
   */
  declare transcoderActiveVideoSessions: number;
  /** True if audio transcoding audio is available. */
  declare transcoderAudio: boolean;
  /** True if audio transcoding lyrics is available. */
  declare transcoderLyrics: boolean;
  /** True if audio transcoding photos is available. */
  declare transcoderPhoto: boolean;
  /** True if audio transcoding subtitles is available. */
  declare transcoderSubtitles: boolean;
  /** True if audio transcoding video is available. */
  declare transcoderVideo: boolean;
  /** List of video bitrates. */
  declare transcoderVideoBitrates: string;
  /** List of video qualities. */
  declare transcoderVideoQualities: string;
  /** List of video resolutions. */
  declare transcoderVideoResolutions: string;
  /** Datetime the server was updated. */
  declare updatedAt: number;
  /** Unknown */
  declare updater: boolean;
  /** Current Plex version (ex!: 1.3.2.3112-1751929) */
  declare version: string;
  /** True if voice search is enabled. (is this Google Voice search?) */
  declare voiceSearch: boolean;
  /** Unknown */
  declare pushNotifications: boolean;
  _library?: Library;
  _settings?: Settings;
  private _myPlexAccount?: MyPlexAccount;

  constructor(baseurl: string, token: string, timeout: number = TIMEOUT) {
    this.baseurl = baseurl;
    this.token = token;
    this.timeout = timeout;
  }

  /** Start receiving typed server notifications. Call stop() on the returned listener to disconnect. */
  async startAlertListener(
    callback: (data: AlertTypes) => void,
    options: AlertListenerOptions = {},
  ): Promise<AlertListener> {
    const listener = new AlertListener(this, callback, options);
    await listener.run();
    return listener;
  }

  async createCollection<T extends { ratingKey?: string | number }>(
    title: string,
    options: CreateCollectionOptions<T>,
  ): Promise<Collections<T>> {
    return Collections.create(this, title, options);
  }

  getWebURL({
    base,
    playlistTab,
  }: { base?: string; playlistTab?: PlaylistContentType } = {}): string {
    const params = new URLSearchParams(
      playlistTab
        ? { source: 'playlists', pivot: `playlists.${playlistTab}` }
        : { key: '/hubs', pageType: 'hub' },
    );
    return this._buildWebURL({ base, params });
  }

  /** Stop a playback session by its session ID. */
  async stopSession(
    session: string | PlexPlaybackSession,
    { reason = '' }: { reason?: string } = {},
  ): Promise<void> {
    const sessionId = typeof session === 'string' ? session : session.id;
    if (!sessionId) {
      throw new BadRequest('A session ID is required.');
    }
    const params = new URLSearchParams({ sessionId, reason });
    await this.query({ path: `/status/sessions/terminate?${params}` });
  }

  /** Delete a history entry without deleting its media. */
  async deleteHistory(entry: Pick<HistoryResult, 'historyKey'>): Promise<void> {
    if (!/^\/status\/sessions\/history\/\d+$/.test(entry.historyKey)) {
      throw new BadRequest('Invalid history entry key.');
    }
    await this.query({ path: entry.historyKey, method: 'delete' });
  }

  /** Look up a library item by rating key. Throws NotFound if missing or of a different type. */
  async fetchItem<T extends keyof LibraryItemMap>(
    ratingKey: string | number,
    options: { libtype: T },
  ): Promise<LibraryItemMap[T]>;
  async fetchItem(
    ratingKey: string | number,
    options?: MetadataLookupOptions,
  ): Promise<LibrarySearchItem>;
  async fetchItem(
    ratingKey: string | number,
    options: MetadataLookupOptions = {},
  ): Promise<LibrarySearchItem> {
    const [item] = await this.fetchItems([ratingKey], options);
    if (!item) {
      throw new NotFound(
        `Unable to find ${options.libtype ?? 'item'} with rating key "${ratingKey}".`,
      );
    }
    return item;
  }

  /** Fetch mixed library items in batches. Missing keys and nonmatching types are omitted. */
  async fetchItems<T extends keyof LibraryItemMap>(
    ratingKeys: ReadonlyArray<string | number>,
    options: { libtype: T },
  ): Promise<Array<LibraryItemMap[T]>>;
  async fetchItems(
    ratingKeys: ReadonlyArray<string | number>,
    options?: MetadataLookupOptions,
  ): Promise<LibrarySearchItem[]>;
  async fetchItems(
    ratingKeys: ReadonlyArray<string | number>,
    { libtype }: MetadataLookupOptions = {},
  ): Promise<LibrarySearchItem[]> {
    const ids = ratingKeys.map(metadataId);
    const results: LibrarySearchItem[] = [];
    for (let offset = 0; offset < ids.length; offset += X_PLEX_CONTAINER_SIZE) {
      const batch = ids.slice(offset, offset + X_PLEX_CONTAINER_SIZE);
      const key = buildQueryKey(`/library/metadata/${batch.join(',')}`);
      try {
        results.push(...(await fetchLibrarySearchItems(this, key, { libtype })));
      } catch (error) {
        // Plex returns 404 only when every key in this batch is missing.
        if (!(error instanceof FetchError && error.statusCode === 404)) {
          throw error;
        }
      }
    }
    return results;
  }

  /** Resolve a session or history entry back to its current library metadata. */
  async source(item: {
    ratingKey?: string | number;
  }): Promise<import('./itemFactory.ts').HydratedPlexItem | undefined> {
    if (item.ratingKey === undefined) {
      return undefined;
    }
    const { createPlexItem } = await import('./itemFactory.ts');
    const path = `/library/metadata/${encodeURIComponent(String(item.ratingKey))}`;
    try {
      const data = await this.query<MediaContainer<{ Metadata?: Array<{ type?: string }> }>>({
        path,
      });
      const metadata = data.MediaContainer.Metadata?.[0];
      return metadata ? createPlexItem(this, metadata, path) : undefined;
    } catch (error) {
      if (error instanceof Error && 'statusCode' in error && error.statusCode === 404) {
        return undefined;
      }
      throw error;
    }
  }

  async identity(): Promise<ServerIdentity> {
    const { MediaContainer: data } = await this.query<MediaContainer<ServerIdentity>>({
      path: '/identity',
    });
    return {
      ...data,
      claimed: data.claimed === undefined ? undefined : parsePlexBoolean(data.claimed),
    };
  }

  async account(): Promise<ServerAccount> {
    const data = await this.query<{ MyPlex: ServerAccount }>({ path: '/myplex/account' });
    return data.MyPlex;
  }

  async claim(account: MyPlexAccount): Promise<ServerAccount> {
    const params = new URLSearchParams({ token: await account.claimToken() });
    const data = await this.query<{ MyPlex: ServerAccount }>({
      path: `/myplex/claim?${params}`,
      method: 'post',
    });
    return data.MyPlex;
  }

  async unclaim(): Promise<ServerAccount> {
    const data = await this.query<{ MyPlex: ServerAccount }>({
      path: '/myplex/account',
      method: 'delete',
    });
    return data.MyPlex;
  }

  /** Create a temporary delegation token. Unclaimed servers have no token. */
  async createToken({
    type = 'delegation',
    scope = 'all',
  }: { type?: string; scope?: string } = {}): Promise<string | undefined> {
    if (!this.token) {
      return undefined;
    }
    const params = new URLSearchParams({ type, scope });
    const data = await this.query<MediaContainer<{ token?: string }>>({
      path: `/security/token?${params}`,
    });
    return data.MediaContainer.token;
  }

  /** Connect as a user with access to this server without changing this connection. */
  async switchUser(user: MyPlexUser | number | string): Promise<PlexServer> {
    if (!this.machineIdentifier) {
      throw new BadRequest('Connect the server before switching users.');
    }
    const accountUser = user instanceof MyPlexUser ? user : await this.myPlexAccount().user(user);
    const token = await accountUser.getToken(this.machineIdentifier);
    if (!token) {
      throw new NotFound('The user has no access token for this server.');
    }
    const server = new PlexServer(this.baseurl, token, this.timeout);
    await server.connect();
    return server;
  }

  async systemAccount(id: number): Promise<SystemAccount> {
    const account = (await this.systemAccounts()).find(item => item.accountID === id);
    if (!account) {
      throw new NotFound(`System account ${id} not found.`);
    }
    return account;
  }

  async systemDevice(id: number): Promise<SystemDevice> {
    const device = (await this.systemDevices()).find(item => item.deviceID === id);
    if (!device) {
      throw new NotFound(`System device ${id} not found.`);
    }
    return device;
  }

  async client(name: string): Promise<PlexClient> {
    const client = (await this.clients()).find(
      item => item.title?.toLowerCase() === name.toLowerCase(),
    );
    if (!client) {
      throw new NotFound(`Client ${name} not found.`);
    }
    return client;
  }

  async checkForUpdate({
    force = true,
    download = false,
  }: { force?: boolean; download?: boolean } = {}): Promise<ServerRelease | undefined> {
    if (force) {
      await this.query({ path: `/updater/check?download=${Number(download)}`, method: 'put' });
    }
    const data = await this.query<MediaContainer<{ Release?: ServerRelease[] }>>({
      path: '/updater/status',
    });
    return data.MediaContainer.Release?.[0];
  }

  async isLatest(): Promise<boolean> {
    return (await this.checkForUpdate()) === undefined;
  }

  async canInstallUpdate(): Promise<boolean> {
    const data = await this.query<MediaContainer<{ canInstall?: boolean }>>({
      path: '/updater/status',
    });
    return parsePlexBoolean(data.MediaContainer.canInstall);
  }

  /** Download and apply an available update on platforms that support it. */
  async installUpdate(): Promise<void> {
    const release = await this.checkForUpdate({ download: true });
    if (release?.version && release.version !== this.version) {
      await this.query({ path: '/updater/apply', method: 'put' });
    }
  }

  /** Open an authenticated response stream from this server. */
  async stream(
    path: string,
    { signal }: { signal?: AbortSignal } = {},
  ): Promise<ReadableStream<Uint8Array>> {
    const url = this.url(path);
    if (url.origin !== new URL(this.baseurl).origin) {
      throw new BadRequest('Stream URL must belong to this server.');
    }
    return ofetch<ReadableStream<Uint8Array>, 'stream'>(url.toString(), {
      headers: this._headers(),
      timeout: this.timeout,
      retry: 0,
      responseType: 'stream',
      signal,
    });
  }

  /** Download a ZIP archive as a Blob; callers choose where and whether to save it. */
  async downloadDatabases(): Promise<Blob> {
    return this.downloadArchive('/diagnostics/databases');
  }

  async downloadLogs(): Promise<Blob> {
    return this.downloadArchive('/diagnostics/logs');
  }

  private async downloadArchive(path: string): Promise<Blob> {
    return ofetch<Blob, 'blob'>(this.url(path).toString(), {
      headers: this._headers(),
      timeout: this.timeout,
      retry: 0,
      responseType: 'blob',
    });
  }

  /** List metadata agents, optionally by media type name or numeric Plex type. */
  async agents(mediaType?: number | string): Promise<Agent[]> {
    let key = '/system/agents';
    if (mediaType !== undefined) {
      const type = Object.hasOwn(SEARCHTYPES, mediaType) ? searchType(mediaType) : mediaType;
      key += `?${new URLSearchParams({ mediaType: String(type) })}`;
    }

    // Plex JSON collapses repeated Language and MediaType elements to the last entry.
    const response = await this.query<MediaContainer<{ Agent?: AgentData[] }> | string>({
      path: key,
      headers: { accept: 'application/xml' },
    });
    return findItems(readMediaContainer(response).Agent, undefined, Agent, this, this, key);
  }

  async connect(): Promise<void> {
    const data = await this.query<MediaContainer<ServerRootResponse>>({ path: this.key });
    this._loadData(data.MediaContainer);

    // Attempt to prevent token from being logged accidentally
    if (this.token) {
      Object.defineProperty(this, 'token', {
        enumerable: false,
        value: this.token,
      });
    }
  }

  /**
   * Library to browse or search your media.
   */
  async library(): Promise<Library> {
    if (this._library) {
      return this._library;
    }

    try {
      const data = await this.query<MediaContainer<LibraryRootResponse>>({ path: Library.key });
      this._library = new Library(this, data.MediaContainer);
    } catch (error) {
      // Only the server owner can read /library, shared users fall back to the section list.
      if (!(error instanceof FetchError) || ![400, 401, 403].includes(error.statusCode ?? 0)) {
        throw error;
      }

      const data = await this.query<MediaContainer<LibraryRootResponse>>({
        path: '/library/sections/',
      });
      this._library = new Library(this, data.MediaContainer);
    }

    return this._library;
  }

  /** Search across Plex hubs, optionally restricted to a media type or library section. */
  async search(query: string, { sectionId, ...options }: ServerSearchOptions = {}): Promise<Hub[]> {
    return Hub.search(this, query, { ...options, section: sectionId });
  }

  /**
   * Browse server-visible filesystem paths through Plex.
   */
  async browse({ path, includeFiles = true }: ServerBrowseOptions = {}): Promise<
    ServerBrowseItem[]
  > {
    const key = this._buildBrowseKey(path, includeFiles);
    const data = await this.query<MediaContainer<BrowseResponse>>({ path: key });
    return [
      ...(data.MediaContainer.Path ?? []).map(item => new ServerPath(this, item, key)),
      ...(data.MediaContainer.File ?? []).map(item => new ServerFile(this, item, key)),
    ];
  }

  /**
   * Walk a server-visible filesystem tree through Plex.
   */
  async *walk(path?: string | ServerPath): AsyncGenerator<ServerWalkEntry> {
    const items = await this.browse({ path });
    const paths = items.filter(item => item instanceof ServerPath);
    const files = items.filter(item => item instanceof ServerFile);
    const currentPath = path instanceof ServerPath ? path.path : (path ?? '');

    yield { path: currentPath, paths, files };

    for (const childPath of paths) {
      yield* this.walk(childPath);
    }
  }

  /**
   * Returns true when Plex can browse the given server-visible path.
   */
  async isBrowsable(path: string | ServerPath): Promise<boolean> {
    const targetPath = path instanceof ServerPath ? path.path : path;
    const parentPath = this._browseParentPath(targetPath);
    const paths = await this.browse({ path: parentPath, includeFiles: false });
    return paths.some(item => item instanceof ServerPath && item.path === targetPath);
  }

  /**
   * Send a request to the server and parse the JSON response.
   * Use {@link PlexServer.stream} for binary responses.
   */
  async query<T = unknown>({
    path,
    method = 'get',
    headers,
    body,
    username,
    password,
    signal,
  }: {
    path: string;
    signal?: AbortSignal;
    method?: 'get' | 'post' | 'put' | 'patch' | 'head' | 'delete';
    headers?: Record<string, string>;
    body?: Uint8Array;
    username?: string;
    password?: string;
  }): Promise<T> {
    const requestHeaders = { ...this._headers(), ...headers };
    if (username && password) {
      const credentials = encodeBase64(`${username}:${password}`);
      requestHeaders.Authorization = `Basic ${credentials}`;
    }

    const url = this.url(path);
    if (!url.toString().includes('xml') && !requestHeaders.Accept) {
      requestHeaders.accept ??= 'application/json';
    }

    const response = await ofetch<T>(url.toString(), {
      method,
      headers: requestHeaders,
      timeout: this.timeout ?? TIMEOUT,
      body,
      retry: 0,
      responseType: 'json',
      signal,
    });

    return response;
  }

  /**
   * Returns a list of media items from watched history. If there are many results, they will
   * be fetched from the server in batches of X_PLEX_CONTAINER_SIZE amounts. If you're only
   * looking for the first <num> results, it would be wise to set the maxResults option to that
   * amount so this functions doesn't iterate over all results on the server.
   * @param options Filter and paging options.
   */
  async history({
    maxResults = 9_999_999,
    minDate,
    ratingKey,
    accountId,
    librarySectionId,
  }: HistoryOptions = {}): Promise<HistoryResult[]> {
    const args: Record<string, string> = { sort: 'viewedAt:desc' };
    if (ratingKey !== undefined) {
      args.metadataItemID = ratingKey.toString();
    }

    if (accountId !== undefined) {
      args.accountID = accountId.toString();
    }

    if (librarySectionId !== undefined) {
      args.librarySectionID = librarySectionId.toString();
    }

    if (minDate !== undefined) {
      args['viewedAt>'] = Math.floor(minDate.getTime() / 1000).toString();
    }

    args['X-Plex-Container-Start'] = '0';
    args['X-Plex-Container-Size'] = Math.min(X_PLEX_CONTAINER_SIZE, maxResults).toString();

    const results: HistoryResult[] = [];
    const url = new URL('/status/sessions/history/all', this.baseurl);
    url.search = new URLSearchParams(args).toString();
    let raw = await this.query<MediaContainer<HistoryMediaContainer>>({
      path: url.pathname + url.search,
    });
    const totalResults = raw.MediaContainer.totalSize;
    // Filter out null/undefined items from the metadata
    const validMetadata = raw.MediaContainer.Metadata?.filter(item => item != null) ?? [];
    results.push(...validMetadata);
    while (
      results.length <= totalResults &&
      X_PLEX_CONTAINER_SIZE === raw.MediaContainer.size &&
      maxResults > results.length
    ) {
      args['X-Plex-Container-Start'] = (
        Number(args['X-Plex-Container-Start']) + Number(args['X-Plex-Container-Size'])
      ).toString();
      url.search = new URLSearchParams(args).toString();

      raw = await this.query<MediaContainer<HistoryMediaContainer>>({
        path: url.pathname + url.search,
      });
      // Filter out null/undefined items from the metadata
      const pageMetadata = raw.MediaContainer.Metadata?.filter(item => item != null) ?? [];
      results.push(...pageMetadata);
    }

    return results;
  }

  /** Returns a list of all active session (currently playing) media objects. */
  async sessions(): Promise<PlexSessionItem[]> {
    const key = '/status/sessions';
    const data = await this.query<MediaContainer<{ Metadata?: PlexSessionItemData[] }>>({
      path: key,
    });
    return (data.MediaContainer.Metadata ?? []).map(item => createPlexSessionItem(this, item));
  }

  /** Returns a list of all active transcode sessions. */
  async transcodeSessions(): Promise<PlexTranscodeSession[]> {
    const key = '/transcode/sessions';
    const data = await this.query<
      MediaContainer<{ TranscodeSession?: PlexTranscodeSessionData[] }>
    >({ path: key });
    return (data.MediaContainer.TranscodeSession ?? []).map(createPlexTranscodeSession);
  }

  /** Returns a list of all current server activities. */
  async activities(): Promise<Activity[]> {
    const key = '/activities';
    return fetchItems<Activity>(this, key, undefined, Activity, this);
  }

  /** Returns a list of all scheduled butler (maintenance) tasks. */
  async butlerTasks(): Promise<ButlerTask[]> {
    const key = '/butler';
    const data = await this.query<{ ButlerTasks: { ButlerTask?: ButlerTaskData[] } }>({
      path: key,
    });
    return (data.ButlerTasks.ButlerTask ?? []).map(task => new ButlerTask(this, task, key));
  }

  /**
   * Trigger a butler task to run immediately.
   * @param taskName Name of the task to run (e.g. 'BackupDatabase', 'OptimizeDatabase', etc).
   */
  async runButlerTask(taskName: string): Promise<void> {
    const key = `/butler/${taskName}`;
    await this.query({ path: key, method: 'post' });
  }

  /**
   * Returns server bandwidth statistics.
   * @param options Filter options for bandwidth stats.
   */
  async bandwidth(options: BandwidthOptions = {}): Promise<StatisticsBandwidth[]> {
    const params = new URLSearchParams();
    if (options.timespan !== undefined) {
      params.set('timespan', options.timespan.toString());
    }

    if (options.accountID !== undefined) {
      params.set('accountID', options.accountID.toString());
    }

    if (options.deviceID !== undefined) {
      params.set('deviceID', options.deviceID.toString());
    }

    if (options.lan !== undefined) {
      params.set('lan', options.lan ? '1' : '0');
    }

    const search = params.toString();
    const key = `/statistics/bandwidth${search ? `?${search}` : ''}`;
    return fetchItems<StatisticsBandwidth>(this, key, undefined, StatisticsBandwidth, this);
  }

  /** Returns server resource usage statistics (CPU/memory). */
  async resources(): Promise<StatisticsResources[]> {
    const key = '/statistics/resources';
    return fetchItems<StatisticsResources>(this, key, undefined, StatisticsResources, this);
  }

  /** Returns a list of all system accounts on the server. */
  async systemAccounts(): Promise<SystemAccount[]> {
    const key = '/accounts';
    return fetchItems<SystemAccount>(this, key, undefined, SystemAccount, this);
  }

  /** Returns a list of all system devices on the server. */
  async systemDevices(): Promise<SystemDevice[]> {
    const key = '/devices';
    return fetchItems<SystemDevice>(this, key, undefined, SystemDevice, this);
  }

  /**
   * Returns a URL to a transcoded image.
   * @param options Transcode image options.
   */
  transcodeImage(options: TranscodeImageOptions): URL {
    const params = new URLSearchParams({
      url: options.url,
      width: options.width.toString(),
      height: options.height.toString(),
      minSize: (options.minSize ?? 1).toString(),
      upscale: (options.upscale ?? 1).toString(),
    });
    if (options.opacity !== undefined) {
      params.set('opacity', options.opacity.toString());
    }

    return this.url('/photo/:/transcode', { includeToken: true, params });
  }

  /** Return raw Continue Watching rows by default, or library models with `hydrate: true`. */
  async continueWatching(options: { hydrate: true }): Promise<LibrarySearchItem[]>;
  async continueWatching(options?: { hydrate?: false }): Promise<ContinueWatchingItemData[]>;
  async continueWatching(options: {
    hydrate?: boolean;
  }): Promise<LibrarySearchItem[] | ContinueWatchingItemData[]>;
  async continueWatching({ hydrate = false } = {}): Promise<
    LibrarySearchItem[] | ContinueWatchingItemData[]
  > {
    const key = '/hubs/continueWatching/items';
    if (hydrate) {
      return fetchLibrarySearchItems(this, buildQueryKey(key));
    }
    const data = await this.query<MediaContainer<{ Metadata?: ContinueWatchingItemData[] }>>({
      path: key,
    });
    return data.MediaContainer.Metadata ?? [];
  }

  async settings(): Promise<Settings> {
    if (!this._settings) {
      const data = await this.query<MediaContainer<{ Setting: SettingResponse[] }>>({
        path: Settings.key,
      });
      this._settings = new Settings(this, data.MediaContainer.Setting);
    }

    return this._settings;
  }

  /** Returns playlists saved on this server. */
  async playlists(options: ServerPlaylistsOptions = {}): Promise<Playlist[]> {
    const { filters, playlistType, sectionId, sort, title } = options;
    const params = new URLSearchParams();
    if (playlistType !== undefined) {
      params.set('playlistType', playlistType);
    }
    if (sectionId !== undefined) {
      params.set('sectionID', sectionId.toString());
    }
    if (title !== undefined) {
      params.set('title', title);
    }
    if (sort !== undefined) {
      params.set('sort', typeof sort === 'string' ? sort : sort.join(','));
    }

    const search = params.toString();
    const key = `/playlists${search ? `?${search}` : ''}`;
    return fetchItems(this, key, filters, Playlist, this);
  }

  /** Returns a playlist by exact title. */
  async playlist(title: string): Promise<Playlist> {
    const [playlist] = await this.playlists({ title, filters: { title__iexact: title } });
    if (!playlist) {
      throw new NotFound(`Unable to find playlist with title "${title}".`);
    }

    return playlist;
  }

  /** Creates a regular or smart playlist. */
  async createPlaylist(title: string, options: CreatePlaylistOptions): Promise<Playlist> {
    return Playlist.create(this, title, options);
  }

  /**
   * Creates and returns a new PlayQueue.
   *
   * @param item Media item or playlist to add to PlayQueue
   * @param options Creation options for the PlayQueue
   * @returns New PlayQueue instance
   */
  async createPlayQueue(
    item: PlayQueueSource,
    options: CreatePlayQueueOptions = {},
  ): Promise<PlayQueue> {
    return PlayQueue.create(this, item, options);
  }

  /**
   * Returns a {@link MyPlexAccount} object using the same
   * token to access this server. If you are not the owner of this PlexServer
   * you're likley to recieve an authentication error calling this.
   */
  myPlexAccount(): MyPlexAccount {
    if (!this._myPlexAccount) {
      this._myPlexAccount = new MyPlexAccount({
        baseUrl: this.baseurl,
        token: this.token,
        timeout: this.timeout,
        server: this,
      });
    }

    return this._myPlexAccount;
  }

  /** Returns all {@link PlexClient} objects connected to the server. */
  async clients(): Promise<PlexClient[]> {
    const items: PlexClient[] = [];
    const response = await this.query<MediaContainer<ConnectionInfo>>({
      path: '/clients',
    });

    if (response.MediaContainer?.Server === undefined) {
      return [];
    }

    const shouldFetchPorts = response.MediaContainer.Server.some(
      server => server.port === null || server.port === undefined,
    );
    let ports: Record<string, string> = {};

    if (shouldFetchPorts) {
      ports = await this._myPlexClientPorts();
    }

    for (const server of response.MediaContainer.Server) {
      let { port } = server;

      if (!port) {
        // Older clients omit their port from /clients, Plex.tv's device list still has it.
        port = Number(ports?.[server.machineIdentifier]);
      }

      const baseurl = `http://${server.host}:${port}`;
      items.push(new PlexClient({ baseurl, token: this.token, server: this, data: server }));
    }

    return items;
  }

  /** Returns list of all {@link Optimized} objects connected to server. */
  async optimizedItems(): Promise<Optimized[]> {
    return fetchOptimizedItems(this);
  }

  /** Create a Plex optimized-media group for a movie, show, season, episode, or clip. */
  async createOptimizedVersion(options: CreateOptimizedVersionOptions): Promise<Optimized> {
    return createOptimizedVersion(this, options);
  }

  async conversions(): Promise<Conversion[]> {
    return fetchItems(this, '/playQueues/1', undefined, Conversion, this);
  }

  async setConversionsPaused(paused: boolean): Promise<void> {
    await this.query({
      path: `/:/prefs?BackgroundQueueIdlePaused=${Number(paused)}`,
      method: 'put',
    });
  }

  async removeOptimizedItems(): Promise<void> {
    await this.query({ path: '/playlists/generators?type=42', method: 'delete' });
  }

  /** Return currently active background transcoding jobs. */
  async backgroundTranscodeJobs(): Promise<TranscodeJob[]> {
    return fetchItems(this, '/status/sessions/background', undefined, TranscodeJob, this);
  }

  /**
   * Build a URL for this server. Extra params and the token are added to any query string
   * already in the key.
   */
  url(
    key: string,
    {
      includeToken = false,
      params,
    }: {
      includeToken?: boolean;
      params?: URLSearchParams;
    } = {},
  ): URL {
    if (!this.baseurl) {
      throw new Error('PlexServer object missing baseurl.');
    }

    const url = new URL(key, this.baseurl);
    for (const [name, value] of params ?? []) {
      url.searchParams.append(name, value);
    }

    if (this.token && includeToken) {
      url.searchParams.set('X-Plex-Token', this.token);
    }

    return url;
  }

  /**
   * Build the Plex Web URL for the object.
   * @param options Options for the URL.
   */
  _buildWebURL({
    base = 'https://app.plex.tv/desktop/',
    endpoint,
    params,
  }: {
    /** The base URL before the fragment (``#!``). Default is https://app.plex.tv/desktop. */
    base?: string;
    /** The Plex Web URL endpoint. None for server, 'playlist' for playlists, 'details' for all other media types. */
    endpoint?: string;
    /** URL parameters to append. */
    params?: URLSearchParams;
  } = {}): string {
    const url = new URL(base);
    const queryString = params?.toString() ? `?${params.toString()}` : '';
    if (endpoint) {
      url.hash = `!/server/${this.machineIdentifier}/${endpoint}${queryString}`;
    } else {
      url.hash = `!/media/${this.machineIdentifier}/com.plexapp.plugins.library${queryString}`;
    }

    return url.toString();
  }

  _uriRoot(): string {
    return `server://${this.machineIdentifier}/com.plexapp.plugins.library`;
  }

  private _buildBrowseKey(path: string | ServerPath | undefined, includeFiles: boolean): string {
    let key: string;
    if (path instanceof ServerPath) {
      key = path.key;
    } else if (path !== undefined) {
      key = `/services/browse/${encodeBase64(path)}`;
    } else {
      key = '/services/browse';
    }

    const [base, search = ''] = key.split('?', 2);
    const params = new URLSearchParams(search);
    params.set('includeFiles', includeFiles ? '1' : '0');
    return `${base}?${params.toString()}`;
  }

  private _browseParentPath(path: string): string {
    // Plex returns server-visible paths, which may be Windows paths even when this
    // client runs on macOS/Linux. Avoid node:path helpers here.
    const trimmed = path.replace(/[\\/]+$/, '');
    const separatorIndex = Math.max(trimmed.lastIndexOf('/'), trimmed.lastIndexOf('\\'));

    if (separatorIndex === -1) {
      return '';
    }

    if (separatorIndex === 0) {
      return trimmed.charAt(0);
    }

    const parent = trimmed.slice(0, separatorIndex);
    return /^[A-Za-z]:$/.test(parent) ? `${parent}\\` : parent;
  }

  private _headers(): Record<string, string> {
    const headers: Record<string, string> = {
      ...BASE_HEADERS,
      'Content-type': 'application/json',
    };
    if (this.token) {
      headers['X-Plex-Token'] = this.token;
    }

    return headers;
  }

  private _loadData(data: ServerRootResponse): void {
    this.allowCameraUpload = data.allowCameraUpload;
    this.allowChannelAccess = data.allowChannelAccess;
    this.allowMediaDeletion = data.allowMediaDeletion;
    this.allowSharing = data.allowSharing;
    this.allowSync = data.allowSync;
    this.allowTuners = data.allowTuners;
    this.apiVersion = data.apiVersion;
    this.livetv = data.livetv;
    this.backgroundProcessing = data.backgroundProcessing;
    this.certificate = data.certificate;
    this.companionProxy = data.companionProxy;
    this.countryCode = data.countryCode;
    this.diagnostics = data.diagnostics;
    this.eventStream = data.eventStream;
    this.friendlyName = data.friendlyName;
    this.hubSearch = data.hubSearch;
    this.itemClusters = data.itemClusters;
    this.machineIdentifier = data.machineIdentifier;
    this.mediaProviders = data.mediaProviders;
    this.multiuser = data.multiuser;
    this.myPlex = data.myPlex;
    this.myPlexMappingState = data.myPlexMappingState;
    this.myPlexSigninState = data.myPlexSigninState;
    this.myPlexSubscription = data.myPlexSubscription;
    this.myPlexUsername = data.myPlexUsername;
    this.offlineTranscode = data.offlineTranscode;
    this.ownerFeatures = data.ownerFeatures.split(',');
    this.photoAutoTag = data.photoAutoTag;
    this.platform = data.platform;
    this.platformVersion = data.platformVersion;
    this.pluginHost = data.pluginHost;
    this.pushNotifications = data.pushNotifications;
    this.readOnlyLibraries = data.readOnlyLibraries;
    this.requestParametersInCookie = data.requestParametersInCookie;
    this.streamingBrainABRVersion = data.streamingBrainABRVersion;
    this.streamingBrainVersion = data.streamingBrainVersion;
    this.sync = data.sync;
    this.transcoderActiveVideoSessions = data.transcoderActiveVideoSessions;
    this.transcoderAudio = data.transcoderAudio;
    this.transcoderLyrics = data.transcoderLyrics;
    this.transcoderPhoto = data.transcoderPhoto;
    this.transcoderSubtitles = data.transcoderSubtitles;
    this.transcoderVideo = data.transcoderVideo;
    this.transcoderVideoBitrates = data.transcoderVideoBitrates;
    this.transcoderVideoQualities = data.transcoderVideoQualities;
    this.transcoderVideoResolutions = data.transcoderVideoResolutions;
    this.updatedAt = data.updatedAt;
    this.updater = data.updater;
    this.version = data.version;
    this.voiceSearch = data.voiceSearch;
  }

  /**
   * Sometimes the PlexServer does not properly advertise port numbers required
   * to connect. This attemps to look up device port number from plex.tv.
   * See python plex issue #126: Make PlexServer.clients() more user friendly.
   */
  private async _myPlexClientPorts(): Promise<Record<string, string>> {
    const ports: Record<string, string> = {};
    const account = this.myPlexAccount();
    const devices = await account.devices();

    for (const device of devices) {
      const [uri] = device.connections;
      if (uri) {
        const connection = new URL(uri);
        ports[device.clientIdentifier] =
          connection.port || (connection.protocol === 'https:' ? '443' : '80');
      }
    }

    return ports;
  }
}

registerPlexServer(PlexServer);
