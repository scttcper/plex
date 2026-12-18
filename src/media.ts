import { PlexObject } from './base/plexObject.ts';
import { fetchItems } from './baseFunctionality.ts';
import { downloadPart, downloadParts, type MediaDownload } from './download.ts';
import { BadRequest } from './exceptions.ts';
import type { HydratedPlexItem } from './itemFactory.ts';
import type { Collections } from './library.ts';
import type {
  ReviewData,
  AgeRatingData,
  GuidData,
  ImageData,
  RatingData,
  ArtworkResourceData,
  CommonSenseMediaData,
  ParentalAdvisoryTopicData,
  TalkingPointData,
} from './media.types.ts';
import { searchType } from './search.ts';
import { type MediaContainer, parseOptionalNumber, parsePlexBoolean } from './util.ts';
import type {
  ChapterData,
  MarkerData,
  MediaData,
  MediaPartData,
  AudioStreamData,
  Field as FieldData,
  LyricStreamData,
  MediaPartStreamData,
  MediaTagData,
  VideoStreamData,
} from './video.types.ts';

/**
 * Base class for media tags used for filtering and searching your library
 * items or navigating the metadata of media items in your library. Tags are
 * the construct used for things such as Country, Director, Genre, etc.
 */
export abstract class MediaTag extends PlexObject {
  static override TAG: string;
  /** Tag ID (This seems meaningless except to use it as a unique id). */
  declare id?: number | string;
  /** Filter expression used by Plex for this tag. */
  declare filter?: string;
  /** unknown */
  declare role?: string;
  /**
   * Name of the tag. This will be Animation, SciFi etc for Genres.
   * The name of person for Directors and Roles (ex: Animation, Stephen Graham, etc).
   */
  declare tag: string;
  /** Numeric Plex tag type. */
  declare tagType?: number;
  abstract FILTER: string;

  async items(): Promise<HydratedPlexItem[]> {
    if (!this.key) {
      throw new BadRequest(`No query key for tag ${this.tag}; reload its parent metadata.`);
    }
    const { createPlexItem } = await import('./itemFactory.ts');
    const data = await fetchItems<Record<string, unknown>>(
      this.server,
      this._buildQueryKey(this.key),
    );
    return data.map(item => createPlexItem(this.server, item, this.key, this));
  }

  protected _loadData(data: MediaTagData): void {
    this.key = data.key;
    this.id = data.id;
    this.filter = data.filter;
    this.role = data.role;
    this.tag = data.tag;
    this.tagType = data.tagType;
    const parent = this.parent?.deref();
    const sectionId = parent && 'librarySectionID' in parent ? parent.librarySectionID : undefined;
    const parentType = parent && 'type' in parent ? parent.type : undefined;
    if (
      !this.key &&
      this.filter &&
      typeof sectionId === 'number' &&
      typeof parentType === 'string' &&
      parentType
    ) {
      this.key = `/library/sections/${sectionId}/all?${this.filter}&type=${searchType(parentType)}`;
    }
  }
}

export class Media extends PlexObject {
  static override TAG = 'Media' as const;
  declare aspectRatio?: number;
  /**
   * Number of audio channels for this video (ex: 6)
   */
  declare audioChannels?: number;
  /**
   * Audio codec used within the video (ex: ac3)
   */
  declare audioCodec?: string;
  /**
   * Bitrate of the video (ex: 1624)
   */
  declare bitrate?: number;
  /**
   * Length of the video in milliseconds (ex: 6990483)
   */
  declare duration?: number;
  /**
   * Height of the video in pixels (ex: 256)
   */
  declare height?: number;
  /**
   * Plex ID of this media item
   */
  declare id: number;
  /**
   * True if video has 64 bit offsets
   */
  declare has64bitOffsets: boolean;
  declare optimizedForStreaming: boolean;
  declare title?: string;
  /** Container format of the media (ex: mp4, mkv, mp3). */
  declare container?: string;
  /** Audio profile of the media (ex: lc, dts). */
  declare audioProfile?: string;
  declare videoCodec?: string;
  declare videoFrameRate?: string;
  declare videoProfile?: string;
  /** Plex resolution bucket (ex: 4k, 1080, 720, 480, sd). */
  declare videoResolution?: string;
  /** Width of the video in pixels */
  declare width?: number;
  declare parts: MediaPart[];
  declare proxyType?: number;
  declare hasVoiceActivity?: boolean;
  /** True if this media version is selected in a playback session. */
  declare selected?: boolean;
  /** Optimization target name for optimized versions. */
  declare target?: string;
  /** Unique id of this media version, when Plex provides one. */
  declare uuid?: string;

  // Keep the key available even if the weakly referenced parent is collected.
  readonly #metadataKey = this.parent?.deref()?.key;

  /** Stream just this version's original files, in part order. */
  download({ signal }: { signal?: AbortSignal } = {}): AsyncGenerator<MediaDownload, void> {
    return downloadParts(this.server, this.parts, { metadataKey: this.#metadataKey, signal });
  }

  get isOptimizedVersion(): boolean {
    return this.proxyType === 42;
  }

  /** Delete this media version, leaving the other versions of the item intact. */
  async delete(): Promise<void> {
    const parent: unknown = this.parent?.deref();
    if (!(parent instanceof PlexObject) || !parent.key) {
      throw new BadRequest('Deleting a media version requires its parent metadata item.');
    }
    await this.server.query({ path: `${parent.key}/media/${this.id}`, method: 'delete' });
  }

  protected _loadData(data: MediaData) {
    this.proxyType = data.proxyType;
    this.hasVoiceActivity = data.hasVoiceActivity;
    this.aspectRatio = data.aspectRatio;
    this.audioChannels = data.audioChannels;
    this.audioCodec = data.audioCodec;
    this.bitrate = data.bitrate;
    this.duration = data.duration;
    this.height = data.height;
    this.id = data.id;
    this.has64bitOffsets = parsePlexBoolean(data.has64bitOffsets);
    this.optimizedForStreaming = parsePlexBoolean(data.optimizedForStreaming);
    this.title = data.title;
    this.container = data.container;
    this.audioProfile = data.audioProfile;
    this.videoCodec = data.videoCodec;
    this.videoFrameRate = data.videoFrameRate;
    this.videoProfile = data.videoProfile;
    this.videoResolution = data.videoResolution;
    this.width = data.width;
    this.selected = data.selected === undefined ? undefined : parsePlexBoolean(data.selected);
    this.target = data.target;
    this.uuid = data.uuid;
    this.parts = data.Part.map(part => new MediaPart(this.server, part, undefined, this));
  }
}

export class MediaPart extends PlexObject {
  static override TAG = 'Part' as const;
  declare key: string;

  /** True if the file is readable by Plex. Only returned when checking files. */
  declare accessible?: boolean;
  /** Audio profile of the part (ex: lc). */
  declare audioProfile?: string;
  declare container: string;
  /** Transcode decision for this part in a playback session (ex: directplay). */
  declare decision?: string;
  /** Deep analysis version Plex used for this part. */
  declare deepAnalysisVersion?: number;
  declare duration?: number;
  /** Local path, absent for media without a file on this server. */
  declare file?: string;
  /** True if the file uses 64 bit offsets. */
  declare has64bitOffsets?: boolean;
  /** True if the file has embedded artwork. */
  declare hasThumbnail?: boolean;
  declare id: number;
  declare indexes?: string;
  /** Packet length of the part, when Plex analyzed it. */
  declare packetLength?: number;
  /** Streaming protocol for this part in a playback session (ex: dash). */
  declare protocol?: string;
  /** Required bandwidths for streaming this part. */
  declare requiredBandwidths?: string;
  /** True if this part is selected in a playback session. */
  declare selected?: boolean;
  declare size?: number;
  declare optimizedForStreaming: boolean;
  declare syncItemId?: string;
  declare syncState?: string;
  declare videoProfile?: string;
  declare streams: MediaPartStream[];
  declare exists?: boolean;

  readonly #metadataKey = this.parent?.deref()?.parent?.deref()?.key;

  /** Stream this original file. Consume or cancel the returned body when done. */
  download({ signal }: { signal?: AbortSignal } = {}): Promise<MediaDownload> {
    return downloadPart(this.server, this, { metadataKey: this.#metadataKey, signal });
  }

  get hasPreviewThumbnails(): boolean {
    return this.indexes === 'sd';
  }

  /**
   * Set the selected {@link AudioStream} for this MediaPart.
   * @param stream Audio stream or stream ID to set as selected.
   */
  async setSelectedAudioStream(stream: AudioStream | number): Promise<this> {
    const key = `/library/parts/${this.id}`;
    const params = new URLSearchParams({ allParts: '1' });
    const streamId = typeof stream === 'number' ? stream : stream.id;
    params.set('audioStreamID', streamId.toString());
    await this.server.query({ path: `${key}?${params.toString()}`, method: 'put' });
    for (const audioStream of this.audioStreams()) {
      audioStream.selected = audioStream.id === streamId;
    }
    return this;
  }

  /**
   * Set the selected {@link SubtitleStream} for this MediaPart.
   * @param stream Subtitle stream or stream ID to set as selected.
   */
  async setSelectedSubtitleStream(stream: SubtitleStream | number): Promise<this> {
    const key = `/library/parts/${this.id}`;
    const params = new URLSearchParams({ allParts: '1' });
    const streamId = typeof stream === 'number' ? stream : stream.id;
    params.set('subtitleStreamID', streamId.toString());
    await this.server.query({ path: `${key}?${params.toString()}`, method: 'put' });
    for (const subtitleStream of this.subtitleStreams()) {
      subtitleStream.selected = subtitleStream.id === streamId;
    }
    return this;
  }

  /** Disable subtitles for this media part. */
  async resetSelectedSubtitleStream(): Promise<this> {
    const key = `/library/parts/${this.id}`;
    const params = new URLSearchParams({ allParts: '1', subtitleStreamID: '0' });
    await this.server.query({ path: `${key}?${params.toString()}`, method: 'put' });
    for (const subtitleStream of this.subtitleStreams()) {
      subtitleStream.selected = false;
    }
    return this;
  }

  /**
   * Returns a list of {@link AudioStream} objects in this MediaPart.
   */
  audioStreams(): AudioStream[] {
    return this.streams.filter((stream): stream is AudioStream => stream instanceof AudioStream);
  }

  /**
   * Returns a list of {@link SubtitleStream} objects in this MediaPart.
   */
  subtitleStreams(): SubtitleStream[] {
    return this.streams.filter(
      (stream): stream is SubtitleStream => stream instanceof SubtitleStream,
    );
  }

  /**
   * Returns a list of {@link LyricStream} objects in this MediaPart.
   */
  lyricStreams(): LyricStream[] {
    return this.streams.filter((stream): stream is LyricStream => stream instanceof LyricStream);
  }

  /**
   * Returns the video streams in this media part.
   */
  videoStreams(): VideoStream[] {
    return this.streams.filter((stream): stream is VideoStream => stream instanceof VideoStream);
  }

  protected _loadData(data: MediaPartData) {
    this.accessible = data.accessible === undefined ? undefined : parsePlexBoolean(data.accessible);
    this.audioProfile = data.audioProfile;
    this.indexes = data.indexes;
    this.container = data.container;
    this.decision = data.decision;
    this.deepAnalysisVersion = parseOptionalNumber(data.deepAnalysisVersion);
    this.duration = data.duration;
    this.file = data.file;
    this.has64bitOffsets =
      data.has64bitOffsets === undefined ? undefined : parsePlexBoolean(data.has64bitOffsets);
    this.hasThumbnail =
      data.hasThumbnail === undefined ? undefined : parsePlexBoolean(data.hasThumbnail);
    this.id = data.id;
    this.key = data.key;
    this.packetLength = parseOptionalNumber(data.packetLength);
    this.protocol = data.protocol;
    this.requiredBandwidths = data.requiredBandwidths;
    this.selected = data.selected === undefined ? undefined : parsePlexBoolean(data.selected);
    this.size = data.size;
    this.optimizedForStreaming = parsePlexBoolean(data.optimizedForStreaming);
    this.syncItemId = data.syncItemId;
    this.syncState = data.syncState;
    this.videoProfile = data.videoProfile;
    this.exists = data.exists;
    this.streams = data.Stream?.map(stream => createMediaPartStream(this, stream)) ?? [];
  }
}

export class MediaPartStream extends PlexObject {
  static override TAG = 'Stream' as const;

  declare id: number;
  /** Stream download path, returned for sidecar streams such as lyrics. */
  declare key?: string;
  declare codec: string;
  declare bitrate?: number;
  declare decision?: string;
  declare default: boolean;
  declare index?: number;
  declare displayTitle?: string;
  declare extendedDisplayTitle?: string;
  declare title?: string;
  declare language?: string;
  declare languageTag?: string;
  declare languageCode?: string;
  declare location?: string;
  declare requiredBandwidths?: string;
  declare selected?: boolean;
  declare streamType: number;

  protected _loadData(data: MediaPartStreamData) {
    this.id = data.id;
    this.key = data.key;
    this.codec = data.codec;
    this.bitrate = data.bitrate;
    this.decision = data.decision;
    this.default = parsePlexBoolean(data.default);
    this.index = data.index;
    this.displayTitle = data.displayTitle;
    this.extendedDisplayTitle = data.extendedDisplayTitle;
    this.title = data.title;
    this.language = data.language;
    this.languageTag = data.languageTag;
    this.languageCode = data.languageCode;
    this.location = data.location;
    this.requiredBandwidths = data.requiredBandwidths;
    this.selected = data.selected === undefined ? undefined : parsePlexBoolean(data.selected);
    this.streamType = data.streamType;
  }
}

/** Represents the encoded video stream within a {@link MediaPart}. */
export class VideoStream extends MediaPartStream {
  static override TAG = 'Stream' as const;
  static STREAMTYPE = 1;

  declare anamorphic?: string;
  declare bitDepth?: number;
  declare cabac?: number;
  declare chromaLocation?: string;
  declare chromaSubsampling?: string;
  declare codecId?: string;
  declare codedHeight?: number;
  declare codedWidth?: number;
  declare colorPrimaries?: string;
  declare colorRange?: string;
  declare colorSpace?: string;
  declare colorTransfer?: string;
  declare dolbyVisionBaseLayerCompatibilityId?: number;
  declare dolbyVisionBaseLayerPresent?: boolean;
  declare dolbyVisionEnhancementLayerPresent?: boolean;
  declare dolbyVisionLevel?: number;
  declare dolbyVisionPresent?: boolean;
  declare dolbyVisionProfile?: number;
  declare dolbyVisionRpuPresent?: boolean;
  declare dolbyVisionVersion?: number;
  declare duration?: number;
  declare frameRate?: number;
  declare frameRateMode?: string;
  declare hasScalingMatrix?: boolean;
  declare height?: number;
  declare level?: number;
  declare pixelAspectRatio?: string;
  declare pixelFormat?: string;
  declare profile?: string;
  declare refFrames?: number;
  declare scanType?: string;
  declare streamIdentifier?: number;
  declare width?: number;

  protected override _loadData(data: VideoStreamData): void {
    super._loadData(data);
    this.anamorphic = data.anamorphic;
    this.bitDepth = data.bitDepth;
    this.cabac = data.cabac;
    this.chromaLocation = data.chromaLocation;
    this.chromaSubsampling = data.chromaSubsampling;
    this.codecId = data.codecID;
    this.codedHeight = data.codedHeight;
    this.codedWidth = data.codedWidth;
    this.colorPrimaries = data.colorPrimaries;
    this.colorRange = data.colorRange;
    this.colorSpace = data.colorSpace;
    this.colorTransfer = data.colorTrc;
    this.dolbyVisionBaseLayerCompatibilityId = data.DOVIBLCompatID;
    this.dolbyVisionBaseLayerPresent =
      data.DOVIBLPresent === undefined ? undefined : parsePlexBoolean(data.DOVIBLPresent);
    this.dolbyVisionEnhancementLayerPresent =
      data.DOVIELPresent === undefined ? undefined : parsePlexBoolean(data.DOVIELPresent);
    this.dolbyVisionLevel = data.DOVILevel;
    this.dolbyVisionPresent =
      data.DOVIPresent === undefined ? undefined : parsePlexBoolean(data.DOVIPresent);
    this.dolbyVisionProfile = data.DOVIProfile;
    this.dolbyVisionRpuPresent =
      data.DOVIRPUPresent === undefined ? undefined : parsePlexBoolean(data.DOVIRPUPresent);
    this.dolbyVisionVersion = data.DOVIVersion;
    this.duration = data.duration;
    this.frameRate = data.frameRate;
    this.frameRateMode = data.frameRateMode;
    this.hasScalingMatrix =
      data.hasScalingMatrix === undefined ? undefined : parsePlexBoolean(data.hasScalingMatrix);
    this.height = data.height;
    this.level = data.level;
    this.pixelAspectRatio = data.pixelAspectRatio;
    this.pixelFormat = data.pixelFormat;
    this.profile = data.profile;
    this.refFrames = data.refFrames;
    this.scanType = data.scanType;
    this.streamIdentifier = data.streamIdentifier
      ? Number.parseInt(data.streamIdentifier, 10)
      : undefined;
    this.width = data.width;
  }
}

/**
 * Represents a single Subtitle stream within a {@link MediaPart}.
 */
export class SubtitleStream extends MediaPartStream {
  static override TAG = 'Stream' as const;
  static STREAMTYPE = 3;
  /** True if the subtitle stream can be auto synced. */
  declare canAutoSync?: boolean;
  /** The container of the subtitle stream. */
  declare container?: string;
  /** True if this is a forced subtitle. */
  declare forced: boolean;
  /** The format of the subtitle stream (ex: srt). */
  declare format?: string;
  /** The header compression of the subtitle stream. */
  declare headerCompression?: string;
  /** True if this is a hearing impaired (SDH) subtitle. */
  declare hearingImpaired: boolean;
  /** True if the on-demand subtitle is a perfect match. */
  declare perfectMatch?: boolean;
  /** The provider title where the on-demand subtitle is downloaded from. */
  declare providerTitle?: string;
  /** The match score (download count) of the on-demand subtitle. */
  declare score?: number;
  /** The source key of the on-demand subtitle. */
  declare sourceKey?: string;
  /** Unknown. */
  declare transient?: string;
  /** The user id of the user that downloaded the on-demand subtitle. */
  declare userID?: number;

  /**
   * Sets this subtitle stream as the selected subtitle stream.
   * Alias for `MediaPart.setSelectedSubtitleStream`.
   */
  async setSelected(): Promise<void> {
    const parent = this.parent?.deref();
    if (!(parent instanceof MediaPart)) {
      throw new TypeError('SubtitleStream must have a parent MediaPart');
    }
    await parent.setSelectedSubtitleStream(this);
  }

  protected override _loadData(data: MediaPartStreamData): void {
    super._loadData(data);
    this.canAutoSync = parsePlexBoolean(data.canAutoSync);
    this.container = data.container;
    this.forced = parsePlexBoolean(data.forced);
    this.format = data.format;
    this.headerCompression = data.headerCompression;
    this.hearingImpaired = parsePlexBoolean(data.hearingImpaired);
    this.perfectMatch = parsePlexBoolean(data.perfectMatch);
    this.providerTitle = data.providerTitle;
    this.score = parseOptionalNumber(data.score);
    this.sourceKey = data.sourceKey;
    this.transient = data.transient;
    this.userID = parseOptionalNumber(data.userID);
  }
}

/**
 * Represents a single Lyric stream within a {@link MediaPart}.
 */
export class LyricStream extends MediaPartStream {
  static override TAG = 'Stream' as const;
  static STREAMTYPE = 4;
  /** The format of the lyric stream (ex: lrc). */
  declare format?: string;
  /** The minimum number of lines in the (timed) lyric stream. */
  declare minLines?: number;
  /** The provider of the lyric stream (ex: com.plexapp.agents.lyricfind). */
  declare provider?: string;
  /** True if the lyrics are timed to the track. */
  declare timed: boolean;

  protected override _loadData(data: LyricStreamData): void {
    super._loadData(data);
    this.format = data.format;
    this.minLines = parseOptionalNumber(data.minLines);
    this.provider = data.provider;
    this.timed = parsePlexBoolean(data.timed);
  }
}

/**
 * Represents a single Role (actor/actress) media tag.
 */
export class Role extends MediaTag {
  static override TAG = 'Role' as const;
  FILTER = 'role' as const;
}

/**
 * Represents a single Genre media tag.
 */
export class Genre extends MediaTag {
  static override TAG = 'Genre' as const;
  FILTER = 'genre' as const;
}

/**
 * Represents a single Country media tag.
 */
export class Country extends MediaTag {
  static override TAG = 'Country' as const;
  FILTER = 'country' as const;
}

/**
 * Represents a single Writer media tag.
 */
export class Writer extends MediaTag {
  static override TAG = 'Writer' as const;
  FILTER = 'writer' as const;
}

/**
 * Represents a single Director media tag.
 */
export class Director extends MediaTag {
  static override TAG = 'Director' as const;
  FILTER = 'director' as const;
}

export class Similar extends MediaTag {
  static override TAG = 'Similar' as const;
  FILTER = 'similar' as const;
}

export class Producer extends MediaTag {
  static override TAG = 'Producer' as const;
  FILTER = 'producer' as const;
}

export class Marker extends PlexObject {
  static override TAG = 'Marker' as const;

  declare id?: number;
  declare type: string;
  declare startTimeOffset: number;
  declare endTimeOffset: number;
  declare final?: boolean;
  declare version?: number;

  get first(): boolean | undefined {
    if (this.type !== 'credits') {
      return undefined;
    }
    const parent = this.parent?.deref();
    const markers: unknown = parent && 'markers' in parent ? parent.markers : undefined;
    const credits = Array.isArray(markers)
      ? markers.filter(
          (marker): marker is Marker => marker instanceof Marker && marker.type === 'credits',
        )
      : [];
    return (
      credits.length > 0 &&
      this.startTimeOffset === Math.min(...credits.map(marker => marker.startTimeOffset))
    );
  }

  protected _loadData(data: MarkerData) {
    this.id = data.id;
    this.final = data.final === undefined ? undefined : parsePlexBoolean(data.final);
    this.version = data.Attributes?.version;
    this.type = data.type;
    this.startTimeOffset = data.startTimeOffset;
    this.endTimeOffset = data.endTimeOffset;
  }
}

/**
 * Represents a single Chapter media tag.
 */
export class Chapter extends PlexObject {
  static override TAG = 'Chapter' as const;

  declare id?: number;
  declare filter?: string;
  declare index?: number;
  /** Chapter name, when the file provides one. */
  declare tag?: string;
  declare startTimeOffset: number;
  declare endTimeOffset: number;
  declare thumb?: string;

  protected _loadData(data: ChapterData) {
    this.id = data.id;
    this.filter = data.filter;
    this.index = data.index;
    this.tag = data.tag;
    this.startTimeOffset = data.startTimeOffset;
    this.endTimeOffset = data.endTimeOffset;
    this.thumb = data.thumb;
  }
}

/**
 * Represents a single Collection media tag.
 */
export class Collection extends MediaTag {
  static override TAG = 'Collection' as const;
  FILTER = 'collection' as const;
  async collection(): Promise<Collections> {
    const parent = this.parent?.deref();
    const sectionId = parent && 'librarySectionID' in parent ? parent.librarySectionID : undefined;
    if (typeof sectionId !== 'number') {
      throw new BadRequest('Collection tag is missing its library section.');
    }
    const library = await this.server.library();
    const section = await library.sectionByID(sectionId);
    return section.collection(this.tag);
  }
}

/** Represents a single Label media tag. */
export class Label extends MediaTag {
  static override TAG = 'Label' as const;
  FILTER = 'label' as const;
}

/** Represents a single Style media tag. */
export class Style extends MediaTag {
  static override TAG = 'Style' as const;
  FILTER = 'style' as const;
}

/** Represents a single Format media tag. */
export class Format extends MediaTag {
  static override TAG = 'Format' as const;
  FILTER = 'format' as const;
}

/** Represents a single Subformat media tag. */
export class Subformat extends MediaTag {
  static override TAG = 'Subformat' as const;
  FILTER = 'subformat' as const;
}

/** Represents a single Tag media tag. */
export class Tag extends MediaTag {
  static override TAG = 'Tag' as const;
  FILTER = 'tag' as const;
}

/**
 * Base class for guid tags used only for Guids, as they contain only a string identifier
 */
class GuidTag extends PlexObject {
  /**
   * The guid for external metadata sources (e.g. IMDB, TMDB, TVDB). ex - imdb://tt3222784
   */
  declare id: string;

  protected _loadData(data: GuidData): void {
    this.id = data.id;
  }
}

export class Guid extends GuidTag {
  static override TAG = 'Guid' as const;
}

/**
 * Represents a single Rating media tag.
 */
export class Rating extends PlexObject {
  static override TAG = 'Rating' as const;

  /**
   * The uri for the rating image
   * (e.g. ``imdb://image.rating``, ``rottentomatoes://image.rating.ripe``,
   * ``rottentomatoes://image.rating.upright``, ``themoviedb://image.rating``).
   */
  declare image: string;

  /**
   * The type of rating (e.g. audience or critic).
   */
  declare type: 'audience' | 'critic';

  /**
   * The rating value.
   */
  declare value: number;

  protected _loadData(data: RatingData): void {
    this.image = data.image;
    this.type = data.type;
    this.value = data.value;
  }
}

export class CommonSenseMedia extends PlexObject {
  static override TAG = 'CommonSenseMedia' as const;

  declare ageRatings: AgeRating[];
  declare anyGood?: string;
  declare id?: number;
  declare oneLiner?: string;
  declare parentalAdvisoryTopics: ParentalAdvisoryTopic[];
  declare parentsNeedToKnow?: string;
  declare talkingPoints: TalkingPoint[];

  override async reload(): Promise<void> {
    const parent = this.parent?.deref();
    const guid = parent && 'guid' in parent ? parent.guid : undefined;
    if (typeof guid !== 'string' || !guid.startsWith('plex://')) {
      return;
    }

    const ratingKey = guid.split('/').at(-1);
    const account = this.server.myPlexAccount();
    const data = await account.query<
      MediaContainer<{
        CommonSenseMedia?: CommonSenseMediaData | CommonSenseMediaData[];
      }>
    >({
      url: `https://metadata.provider.plex.tv/library/metadata/${ratingKey}/commonsensemedia`,
    });
    const commonSenseMedia = data.MediaContainer?.CommonSenseMedia;
    const item = Array.isArray(commonSenseMedia) ? commonSenseMedia[0] : commonSenseMedia;
    if (item) {
      this._loadData(item);
    }
  }

  protected _loadData(data: CommonSenseMediaData): void {
    this.ageRatings = (data.AgeRating ?? []).map(
      d => new AgeRating(this.server, d, undefined, this),
    );
    this.anyGood = data.anyGood;
    this.id = parseOptionalNumber(data.id);
    this.key = data.key;
    this.oneLiner = data.oneLiner;
    this.parentalAdvisoryTopics = (data.ParentalAdvisoryTopic ?? []).map(
      d => new ParentalAdvisoryTopic(this.server, d, undefined, this),
    );
    this.parentsNeedToKnow = data.parentsNeedToKnow;
    this.talkingPoints = (data.TalkingPoint ?? []).map(
      d => new TalkingPoint(this.server, d, undefined, this),
    );
  }
}

export class AgeRating extends PlexObject {
  static override TAG = 'AgeRating' as const;

  declare age?: number;
  declare ageGroup?: string;
  declare rating?: number;
  declare ratingCount?: number;
  declare type?: string;

  protected _loadData(data: AgeRatingData): void {
    this.age = parseOptionalNumber(data.age);
    this.ageGroup = data.ageGroup;
    this.rating = parseOptionalNumber(data.rating);
    this.ratingCount = parseOptionalNumber(data.ratingCount);
    this.type = data.type;
  }
}

export class TalkingPoint extends PlexObject {
  static override TAG = 'TalkingPoint' as const;

  declare tag?: string;

  protected _loadData(data: TalkingPointData): void {
    this.tag = data.tag;
  }
}

export class ParentalAdvisoryTopic extends PlexObject {
  static override TAG = 'ParentalAdvisoryTopic' as const;

  declare id?: string;
  declare label?: string;
  declare positive?: boolean;
  declare rating?: number;
  declare tag?: string;

  protected _loadData(data: ParentalAdvisoryTopicData): void {
    this.id = data.id;
    this.label = data.label;
    this.positive =
      data.positive === undefined
        ? undefined
        : data.positive === true ||
          data.positive === 1 ||
          data.positive === '1' ||
          data.positive === 'true';
    this.rating = data.rating ? Number.parseFloat(String(data.rating)) : undefined;
    this.tag = data.tag;
  }
}

/**
 * Base class for all Art, Poster, and Theme objects.
 */
export abstract class BaseResource extends PlexObject {
  declare key: string;
  /**
   * The source of the resource. 'local' for local files (e.g. theme.mp3),
   */
  declare provider?: string;

  /**
   * Unique key identifying the resource.
   */
  declare ratingKey: string;

  /**
   * True if the resource is currently selected.
   */
  declare selected: boolean;

  /**
   * The URL to retrieve the resource thumbnail.
   */
  declare thumb: string;

  async select(): Promise<void> {
    if (!this.initpath) {
      throw new BadRequest('Selecting artwork requires the list path it was loaded from.');
    }
    const key = this.initpath.slice(0, -1);
    const params = new URLSearchParams();
    params.append('url', this.ratingKey);
    await this.server.query({ path: `${key}?${params.toString()}`, method: 'put' });
  }

  /**
   * Path to this resource relative to the Plex data directory, or undefined when the
   * parent item's metadata directory is unknown.
   */
  resourceFilepath(): string | undefined {
    const [scheme, path] = this.ratingKey.split('://', 2);
    if (path === undefined) {
      return this.ratingKey;
    }

    if (scheme === 'media') {
      return `Media/localhost/${path}`;
    }

    if (scheme !== 'metadata' && scheme !== 'upload') {
      return this.ratingKey;
    }

    const parent = this.parent?.deref();
    const directory =
      parent && 'metadataDirectory' in parent ? parent.metadataDirectory : undefined;
    if (typeof directory !== 'string') {
      return undefined;
    }

    return scheme === 'metadata'
      ? `${directory}/Contents/_combined/${path}`
      : `${directory}/Uploads/${path}`;
  }

  protected _loadData(data: ArtworkResourceData): void {
    this.key = data.key;
    this.provider = data.provider;
    this.ratingKey = data.ratingKey;
    this.selected = parsePlexBoolean(data.selected);
    this.thumb = data.thumb;
  }
}

/**
 * Represents a single Art object.
 */
export class Art extends BaseResource {
  static override TAG = 'Metadata';
}

/**
 * Represents a single Logo object.
 */
export class Logo extends BaseResource {
  static override TAG = 'Metadata';
}

/**
 * Represents a single Poster object.
 */
export class Poster extends BaseResource {
  static override TAG = 'Metadata';
}

/**
 * Represents a single Square Art object.
 */
export class SquareArt extends BaseResource {
  static override TAG = 'Metadata';
}

/**
 * Represents a single Theme object.
 */
export class Theme extends BaseResource {
  static override TAG = 'Theme';
}

export interface AudioLevelsOptions {
  /** Number of evenly distributed loudness samples to request. Defaults to 128. */
  sampleCount?: number;
}

export interface AudioLevels {
  /** Subsampled loudness values. */
  loudness: number[];
  /** Total number of loudness samples available before subsampling. */
  totalSamples: number;
}

interface AudioLevelsData {
  Level?: Array<{ v: number }>;
  totalSamples: `${number}`;
}

/**
 * Represents a single Audio stream within a {@link MediaPart}.
 */
export class AudioStream extends MediaPartStream {
  static override TAG = 'Stream' as const;
  static STREAMTYPE = 2;
  /** The audio channel layout of the audio stream (ex: 5.1(side)). */
  declare audioChannelLayout?: string;
  /** The bit depth of the audio stream (ex: 16). */
  declare bitDepth?: number;
  /** The bitrate mode of the audio stream (ex: cbr). */
  declare bitrateMode?: string;
  /** True if the audio stream can be normalized for loudness. */
  declare canNormalizeLoudness: boolean;
  /** The number of audio channels of the audio stream (ex: 6). */
  declare channels?: number;
  /** The duration of audio stream in milliseconds. */
  declare duration?: number;
  /** The profile of the audio stream. */
  declare profile?: string;
  /** The sampling rate of the audio stream (ex: 48000) */
  declare samplingRate?: number;
  /** The stream identifier of the audio stream. */
  declare streamIdentifier?: number;
  /** True if this is a visually impaired (AD) audio stream. */
  declare visualImpaired: boolean;

  // Track only attributes
  /** The gain for the album. */
  declare albumGain?: number;
  /** The peak for the album. */
  declare albumPeak?: number;
  /** The range for the album. */
  declare albumRange?: number;
  /** The end ramp for the track. */
  declare endRamp?: string;
  /** The gain for the track. */
  declare gain?: number;
  /** The gain offset of the audio stream. */
  declare gainOffset?: number;
  /** The loudness for the track. */
  declare loudness?: number;
  /** The loudness analysis version of the audio stream. */
  declare loudnessAnalysisVersion?: number;
  /** The lra for the track. */
  declare lra?: number;
  /** The peak for the track. */
  declare peak?: number;
  /** The start ramp for the track. */
  declare startRamp?: string;
  /** The loudness threshold of the audio stream. */
  declare threshold?: number;

  /**
   * Returns evenly distributed loudness samples for this audio stream.
   */
  async levels({ sampleCount = 128 }: AudioLevelsOptions = {}): Promise<AudioLevels> {
    if (!Number.isInteger(sampleCount) || sampleCount < 1) {
      throw new BadRequest('Audio level sampleCount must be a positive integer.');
    }

    const params = new URLSearchParams({ subsample: sampleCount.toString() });
    const data = await this.server.query<MediaContainer<AudioLevelsData>>({
      path: `/library/streams/${this.id}/levels?${params.toString()}`,
    });
    const { Level = [], totalSamples } = data.MediaContainer;

    return {
      loudness: Level.map(level => level.v),
      totalSamples: Number.parseInt(totalSamples, 10),
    };
  }

  /**
   * Sets this audio stream as the selected audio stream.
   * Alias for {@link MediaPart.setSelectedAudioStream}.
   */
  async setSelected(): Promise<void> {
    const parent = this.parent?.deref();
    if (!(parent instanceof MediaPart)) {
      throw new TypeError('AudioStream must have a parent MediaPart');
    }
    await parent.setSelectedAudioStream(this);
  }

  protected override _loadData(data: AudioStreamData): void {
    super._loadData(data);
    this.audioChannelLayout = data.audioChannelLayout;
    this.bitDepth = parseOptionalNumber(data.bitDepth);
    this.bitrateMode = data.bitrateMode;
    this.canNormalizeLoudness = parsePlexBoolean(data.canNormalizeLoudness);
    this.channels = parseOptionalNumber(data.channels);
    this.duration = parseOptionalNumber(data.duration);
    this.profile = data.profile;
    this.samplingRate = parseOptionalNumber(data.samplingRate);
    this.streamIdentifier = parseOptionalNumber(data.streamIdentifier);
    this.visualImpaired = parsePlexBoolean(data.visualImpaired);

    // Track only attributes
    this.albumGain = parseOptionalNumber(data.albumGain);
    this.albumPeak = parseOptionalNumber(data.albumPeak);
    this.albumRange = parseOptionalNumber(data.albumRange);
    this.endRamp = data.endRamp;
    this.gain = parseOptionalNumber(data.gain);
    this.gainOffset = parseOptionalNumber(data.gainOffset);
    this.loudness = parseOptionalNumber(data.loudness);
    this.loudnessAnalysisVersion = parseOptionalNumber(data.loudnessAnalysisVersion);
    this.lra = parseOptionalNumber(data.lra);
    this.peak = parseOptionalNumber(data.peak);
    this.startRamp = data.startRamp;
    this.threshold = parseOptionalNumber(data.threshold);
  }
}

function createMediaPartStream(parent: MediaPart, data: MediaPartStreamData): MediaPartStream {
  if (data.streamType === VideoStream.STREAMTYPE) {
    return new VideoStream(parent.server, data, undefined, parent);
  }
  if (data.streamType === AudioStream.STREAMTYPE) {
    return new AudioStream(parent.server, data, undefined, parent);
  }
  if (data.streamType === SubtitleStream.STREAMTYPE) {
    return new SubtitleStream(parent.server, data, undefined, parent);
  }
  if (data.streamType === LyricStream.STREAMTYPE) {
    return new LyricStream(parent.server, data, undefined, parent);
  }
  return new MediaPartStream(parent.server, data, undefined, parent);
}

/** Represents a single Image media tag. */
export class Image extends PlexObject {
  static override TAG = 'Image' as const;

  /** The alt text for the image. */
  declare alt?: string;
  /** The type of image (e.g. coverPoster, background, snapshot). */
  declare type?: string;
  /** The API URL (/library/metadata/<ratingKey>/thumb/<thumbid>). */
  declare url?: string;

  protected _loadData(data: ImageData): void {
    this.alt = data.alt;
    this.type = data.type;
    this.url = data.url ? this.server.url(data.url, { includeToken: true })?.toString() : undefined;
  }
}

/** Represents a single Field. */
export class Field extends PlexObject {
  static override TAG = 'Field' as const;

  /** True if the field is locked. */
  declare locked: boolean;
  /** The name of the field. */
  declare name: string;

  protected _loadData(data: FieldData): void {
    this.locked = parsePlexBoolean(data.locked);
    this.name = data.name;
  }
}

/** Represents a single Mood media tag. */
export class Mood extends MediaTag {
  static override TAG = 'Mood' as const;
  override FILTER = 'mood' as const;
}

/** A critic review supplied by the movie's metadata provider. */
export class Review extends PlexObject {
  static override TAG = 'Review';
  declare filter?: string;
  declare id?: number;
  declare image?: string;
  declare link?: string;
  declare source?: string;
  declare tag?: string;
  declare text?: string;

  protected _loadData(data: ReviewData): void {
    this.filter = data.filter;
    this.id = data.id;
    this.image = data.image;
    this.link = data.link;
    this.source = data.source;
    this.tag = data.tag;
    this.text = data.text;
  }
}
