import { PlexObject } from './base/plexObject.ts';
import type { AgentMediaTypeData, AgentData, MatchSearchResult } from './search.types.ts';
import { Setting, type SettingResponse } from './settings.ts';
import {
  type MediaContainer,
  parseOptionalNumber,
  parsePlexBoolean,
  readMediaContainer,
  rsplit,
} from './util.ts';

export class SearchResult extends PlexObject {
  static override TAG = 'SearchResult';

  declare guid: string;
  declare name: string;
  /** Match confidence, returned for automatic matches. */
  declare score?: number;
  declare year?: number;
  declare lifespanEnded: boolean;

  protected _loadData(data: MatchSearchResult) {
    this.guid = data.guid;
    this.lifespanEnded = data.lifespanEnded;
    this.name = data.name;
    this.score = data.score;
    this.year = data.year;
  }
}

/**
 * Represents a single Agent
 */
export class Agent extends PlexObject {
  static override TAG = 'Agent';

  declare hasAttribution?: boolean;
  declare hasPrefs: boolean;
  declare identifier: string;
  declare primary?: boolean;
  declare shortIdentifier: string;
  declare name?: string;
  declare id?: number;
  declare mediaType?: number;
  /** @deprecated Use languageCodes to read all advertised languages. */
  declare languageCode?: string;
  declare languageCodes: string[];
  declare mediaTypes: AgentMediaType[];

  /** Built-in agents require a media type. Use server.agents('movie') or section.agents(). */
  async settings(): Promise<Setting[]> {
    let path: string;
    if (this.id !== undefined && this.id < 0) {
      path = `/:/plugins/${encodeURIComponent(this.identifier)}/prefs`;
    } else if (this.mediaType !== undefined) {
      const params = new URLSearchParams({ agent: this.identifier, type: String(this.mediaType) });
      path = `/library/sections/prefs?${params}`;
    } else {
      return [];
    }

    type AgentSettings = { Setting?: SettingResponse[] };
    const response = await this.server.query<MediaContainer<AgentSettings> | string>({ path });
    const data = readMediaContainer(response);
    return (data.Setting ?? []).map(row => new Setting(this.server, row, path, this));
  }

  protected _loadData(data: AgentData) {
    this.hasAttribution =
      data.hasAttribution === undefined ? undefined : parsePlexBoolean(data.hasAttribution);
    this.hasPrefs = parsePlexBoolean(data.hasPrefs);
    this.identifier = data.identifier;
    this.primary = data.primary === undefined ? undefined : parsePlexBoolean(data.primary);
    this.shortIdentifier = rsplit(this.identifier, '.', 1).at(-1) ?? this.identifier;
    const types = asArray(data.MediaType);
    this.mediaTypes = types.map(type => new AgentMediaType(this.server, type, undefined, this));
    this.languageCodes = asArray(data.Language).map(language => language.code);
    if (this.languageCodes.length === 0) {
      this.languageCodes = [...new Set(this.mediaTypes.flatMap(type => type.languageCodes))];
    }
    this.name = data.name ?? types[0]?.name;
    this.id = parseOptionalNumber(data.id);
    const params = new URLSearchParams(this.initpath?.split('?')[1]);
    this.mediaType = parseOptionalNumber(params.get('mediaType')) ?? this.mediaTypes[0]?.mediaType;
    this.languageCode = this.languageCodes[0];
  }
}

export class AgentMediaType extends PlexObject {
  static override TAG = 'MediaType';
  declare name?: string;
  declare mediaType?: number;
  declare languageCodes: string[];

  protected _loadData(data: AgentMediaTypeData): void {
    this.name = data.name;
    this.mediaType = parseOptionalNumber(data.mediaType);
    this.languageCodes = asArray(data.Language).map(language => language.code);
  }
}

function asArray<T>(value: T | T[] | undefined): T[] {
  return value === undefined ? [] : Array.isArray(value) ? value : [value];
}

export const SEARCHTYPES = {
  movie: 1,
  show: 2,
  season: 3,
  episode: 4,
  trailer: 5,
  comic: 6,
  person: 7,
  artist: 8,
  album: 9,
  track: 10,
  picture: 11,
  clip: 12,
  photo: 13,
  photoalbum: 14,
  playlist: 15,
  playlistFolder: 16,
  collection: 18,
  optimizedVersion: 42,
  userPlaylistItem: 1001,
} as const;

type SearchTypesValues = (typeof SEARCHTYPES)[keyof typeof SEARCHTYPES];

/**
 * Returns the integer value of the library string type.
 * @param libtype to lookup (movie, show, season, episode, artist, album, track, collection)
 */
export function searchType(
  libtype?: string | number | keyof typeof SEARCHTYPES | SearchTypesValues,
): SearchTypesValues {
  if (
    libtype &&
    Object.values(SEARCHTYPES)
      .map(num => num.toString())
      .includes(`${libtype}`)
  ) {
    return Number(libtype) as SearchTypesValues;
  }

  if (libtype && SEARCHTYPES[libtype as keyof typeof SEARCHTYPES] !== undefined) {
    return SEARCHTYPES[libtype as keyof typeof SEARCHTYPES];
  }

  throw new Error(`Unknown libtype: ${libtype}`);
}
