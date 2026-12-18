// @module-tag unit

import { describe, expect, it, vi } from 'vitest';

import { Artist, Track } from '../src/audio.ts';
import { CommonSenseMedia } from '../src/media.ts';
import { Playlist } from '../src/playlist.ts';
import { PlayQueue } from '../src/playqueue.ts';
import { PlexServer } from '../src/server.ts';
import { Movie } from '../src/video.ts';

import { assertDefined, itemAt } from './assertions.ts';

const server = {} as PlexServer;

class CountingTrack extends Track {
  static loadCount = 0;

  override _loadData(data: Parameters<Track['_loadData']>[0]): void {
    CountingTrack.loadCount += 1;
    super._loadData(data);
  }
}

describe('model hydration', () => {
  it('keeps partial metadata eligible for retry after a failed or empty reload', async () => {
    const plex = new PlexServer('http://localhost:32400', 'test');
    const data = { key: '/library/metadata/1', type: 'movie' };
    const item = new Movie(plex, data, '/library/sections/1/all');
    const query = vi
      .spyOn(plex, 'query')
      .mockRejectedValueOnce(new Error('offline'))
      .mockResolvedValueOnce({ MediaContainer: { Metadata: [] } })
      .mockResolvedValueOnce({ MediaContainer: { Metadata: [data] } });
    await expect(item.reload()).rejects.toThrow('offline');
    expect(item.isPartialObject).toBe(true);
    await expect(item.reload()).rejects.toThrow('No metadata');
    expect(item.isPartialObject).toBe(true);
    expect(await item.hasCreditsMarker()).toBe(false);
    expect(item.isFullObject).toBe(true);
    expect(query).toHaveBeenCalledTimes(3);
  });

  it('accepts reordered detail parameters with extras but requires the requested values', async () => {
    const plex = new PlexServer('http://localhost:32400', 'test');
    const data = { key: '/library/metadata/1', type: 'movie' };
    const query = vi
      .spyOn(plex, 'query')
      .mockResolvedValue({ MediaContainer: { Metadata: [data] } });
    await new Movie(plex, data).reload();
    const url = plex.url(itemAt(query.mock.calls, 0)[0].path);
    url.searchParams.append('includeGuids', '1');
    url.searchParams.sort();
    const full = new Movie(plex, data, url.toString());
    expect(full.isFullObject).toBe(true);
    expect(await full.hasCreditsMarker()).toBe(false);
    expect(query).toHaveBeenCalledTimes(1);
    url.searchParams.set('includeMarkers', '0');
    expect(new Movie(plex, data, url.toString()).isPartialObject).toBe(true);
  });

  it('preserves newest-first album sorting and defaults only missing or invalid values', () => {
    const data = { key: '/library/metadata/1', type: 'artist' };
    expect(new Artist(server, { ...data, albumSort: 0 }).albumSort).toBe(0);
    expect(new Artist(server, { ...data, albumSort: '0' }).albumSort).toBe(0);
    expect(new Artist(server, data).albumSort).toBe(-1);
    expect(new Artist(server, { ...data, albumSort: '' }).albumSort).toBe(-1);
  });

  it('preserves zero values in Common Sense Media ratings', () => {
    const media = new CommonSenseMedia(server, {
      id: '42',
      AgeRating: [{ age: '8', rating: 0, ratingCount: 0 }, {}],
    });
    expect(media.id).toBe(42);
    expect(media.ageRatings[0]).toMatchObject({ age: 8, rating: 0, ratingCount: 0 });
    expect(itemAt(media.ageRatings, 1).ratingCount).toBeUndefined();
  });

  it('loads an audio model exactly once during construction', () => {
    CountingTrack.loadCount = 0;

    new CountingTrack(server, {
      key: '/library/metadata/1',
      ratingKey: '1',
      title: 'Track',
      type: 'track',
    });

    expect(CountingTrack.loadCount).toBe(1);
  });

  it('hydrates PlayQueue metadata as playable models', () => {
    const playQueue = new PlayQueue(
      server,
      {
        identifier: 'com.plexapp.plugins.library',
        mediaTagPrefix: '/system/bundle/media/flags/',
        mediaTagVersion: 1,
        playQueueID: 1,
        playQueueSelectedItemID: 10,
        playQueueSelectedItemOffset: 0,
        playQueueSelectedMetadataItemID: '20',
        playQueueShuffled: false,
        playQueueSourceURI: 'library://item',
        playQueueTotalCount: 1,
        playQueueVersion: 1,
        size: 1,
        Metadata: [
          {
            addedAt: 1,
            key: '/library/metadata/20',
            playQueueItemID: 10,
            ratingKey: '20',
            summary: '',
            thumb: '',
            title: 'Movie',
            type: 'movie',
          },
        ],
      },
      '/playQueues/1',
    );

    const [item] = playQueue.items;
    assertDefined(item);
    expect(item).toBeInstanceOf(Movie);
    expect(item.playQueueItemID).toBe(10);
    expect(typeof item.createPlayQueue).toBe('function');
  });

  it('hydrates playlist metadata through the shared factory', async () => {
    const query = vi.fn().mockResolvedValue({
      MediaContainer: {
        Metadata: [
          {
            addedAt: 1,
            key: '/library/metadata/20',
            playlistItemID: 10,
            ratingKey: '20',
            summary: '',
            thumb: '',
            title: 'Movie',
            type: 'movie',
          },
        ],
        size: 1,
        totalSize: 1,
      },
    });
    const playlistServer = { query } as unknown as PlexServer;
    const playlist = new Playlist(playlistServer, {
      addedAt: 1,
      composite: '/playlists/1/composite',
      guid: 'playlist://1',
      key: '/playlists/1/items',
      leafCount: 1,
      playlistType: 'video',
      ratingKey: '1',
      smart: false,
      summary: '',
      title: 'Playlist',
      type: 'playlist',
      updatedAt: 1,
    });

    const [item] = await playlist.items();

    expect(item).toBeInstanceOf(Movie);
    expect(item).toMatchObject({ playlistItemID: 10 });
  });

  it('parses analyzed media, part, and stream values from Plex payloads', () => {
    const movie = new Movie(server, {
      ratingKey: '1',
      key: '/library/metadata/1',
      guid: 'plex://movie/5d7768352e80df001ebde4c9',
      type: 'movie',
      title: 'Big Buck Bunny',
      year: 2008,
      addedAt: 1_760_236_778,
      updatedAt: 1_786_325_163,
      Media: [
        {
          id: 1,
          duration: 300_299,
          container: 'mp4',
          videoResolution: '1080',
          audioProfile: 'lc',
          optimizedForStreaming: 1,
          has64bitOffsets: false,
          Part: [
            {
              id: 1,
              key: '/library/parts/1/1760236778/file.mp4',
              container: 'mp4',
              duration: 300_299,
              size: 18_184_197,
              accessible: true,
              audioProfile: 'lc',
              has64bitOffsets: false,
              hasThumbnail: '1',
              optimizedForStreaming: true,
              Stream: [
                {
                  id: 247,
                  streamType: 2,
                  codec: 'mp3',
                  displayTitle: 'MP3 (Stereo)',
                  channels: 2,
                  samplingRate: 48_000,
                  audioChannelLayout: 'stereo',
                  albumGain: '-7.19',
                  gain: '0',
                  loudness: '-10.81',
                  lra: '14.18',
                  peak: '1.000000',
                  canNormalizeLoudness: '1',
                },
              ],
            },
          ],
        },
      ],
    } as never);

    const [media] = movie.media;
    assertDefined(media);
    expect(media.container).toBe('mp4');
    expect(media.videoResolution).toBe('1080');
    expect(media.audioProfile).toBe('lc');
    expect(media.optimizedForStreaming).toBe(true);
    expect(media.has64bitOffsets).toBe(false);
    const [part] = media.parts;
    assertDefined(part);
    expect(part.accessible).toBe(true);
    expect(part.audioProfile).toBe('lc');
    expect(part.hasThumbnail).toBe(true);
    expect(part.optimizedForStreaming).toBe(true);
    const [stream] = part.audioStreams();
    assertDefined(stream);
    expect(stream.channels).toBe(2);
    expect(stream.samplingRate).toBe(48_000);
    expect(stream.albumGain).toBe(-7.19);
    expect(stream.gain).toBe(0);
    expect(stream.loudness).toBe(-10.81);
    expect(stream.peak).toBe(1);
    expect(stream.canNormalizeLoudness).toBe(true);
    expect(movie.updatedAt).toEqual(new Date(1_786_325_163_000));
  });
});
