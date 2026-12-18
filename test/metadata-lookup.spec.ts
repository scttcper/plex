// @module-tag unit

import { afterEach, expect, it, vi } from 'vitest';

import {
  BadRequest,
  Collections,
  Movie,
  NotFound,
  Photo,
  Photoalbum,
  PlexServer,
  Show,
} from '../src/index.ts';

import { first } from './assertions.ts';

const movie = {
  key: '/library/metadata/1',
  ratingKey: '1',
  title: 'Big Buck Bunny',
  type: 'movie',
  librarySectionID: 1,
};
const show = {
  key: '/library/metadata/2/children',
  ratingKey: '2',
  title: 'Silicon Valley',
  type: 'show',
  librarySectionID: 2,
};
const server = new PlexServer('http://plex.test', 'test-token');

afterEach(() => vi.restoreAllMocks());

it('hydrates mixed rating keys in one request and preserves duplicate rows', async () => {
  const query = vi.spyOn(server, 'query').mockResolvedValue({
    MediaContainer: { Metadata: [show, movie, show] },
  });
  const items = await server.fetchItems(['2', 1, 2]);
  expect(query).toHaveBeenCalledExactlyOnceWith({ path: '/library/metadata/2,1,2?includeGuids=1' });
  expect(items.map(item => item.ratingKey)).toEqual(['2', '1', '2']);
  expect(items[0]).toBeInstanceOf(Show);
  expect(items[1]).toBeInstanceOf(Movie);
});

it('checks the returned type before narrowing a lookup', async () => {
  vi.spyOn(server, 'query').mockResolvedValue({
    MediaContainer: { Metadata: [movie, show] },
  });
  const movies = await server.fetchItems([1, 2], { libtype: 'movie' });
  expect(movies).toHaveLength(1);
  expect(first(movies)).toBeInstanceOf(Movie);
  await expect(server.fetchItem(1, { libtype: 'track' })).rejects.toBeInstanceOf(NotFound);
});

it('distinguishes photo albums from photos and supports library collections', async () => {
  vi.spyOn(server, 'query').mockResolvedValue({
    MediaContainer: {
      Metadata: [
        { type: 'photo', key: '/library/metadata/3/children', ratingKey: '3' },
        { type: 'photo', key: '/library/metadata/4', ratingKey: '4' },
        { type: 'collection', key: '/library/metadata/5/children', ratingKey: '5' },
      ],
    },
  });
  const items = await server.fetchItems([3, 4, 5]);
  expect(items[0]).toBeInstanceOf(Photoalbum);
  expect(items[1]).toBeInstanceOf(Photo);
  expect(items[2]).toBeInstanceOf(Collections);
  const albums = await server.fetchItems([3, 4], { libtype: 'photoalbum' });
  expect(albums.map(album => album.ratingKey)).toEqual(['3']);
});

it('skips an all-missing batch but propagates other HTTP errors', async () => {
  const fetch = vi
    .spyOn(globalThis, 'fetch')
    .mockResolvedValueOnce(new Response(null, { status: 404 }))
    .mockResolvedValueOnce(Response.json({ MediaContainer: { Metadata: [movie] } }))
    .mockResolvedValueOnce(new Response(null, { status: 404 }))
    .mockResolvedValueOnce(new Response(null, { status: 403 }));
  const items = await server.fetchItems([...Array.from({ length: 100 }, (_, i) => i + 2), 1]);
  expect(first(items)).toBeInstanceOf(Movie);
  expect(fetch).toHaveBeenCalledTimes(2);
  await expect(server.fetchItem(222)).rejects.toBeInstanceOf(NotFound);
  await expect(server.fetchItems([1])).rejects.toMatchObject({ statusCode: 403 });
});

it('handles empty lists and rejects invalid keys before requesting any batches', async () => {
  const query = vi.spyOn(server, 'query').mockRejectedValue(new Error('unexpected request'));
  expect(await server.fetchItems([])).toEqual([]);
  await expect(
    server.fetchItems([...Array.from({ length: 100 }, () => 1), '2,3']),
  ).rejects.toBeInstanceOf(BadRequest);
  await expect(server.fetchItem('1/children')).rejects.toBeInstanceOf(BadRequest);
  await expect(server.fetchItem(1.5)).rejects.toBeInstanceOf(BadRequest);
  expect(query).not.toHaveBeenCalled();
});

it('keeps raw Continue Watching data by default and hydrates models on request', async () => {
  const query = vi.spyOn(server, 'query').mockResolvedValue({
    MediaContainer: { Metadata: [movie] },
  });
  expect(await server.continueWatching()).toEqual([movie]);
  expect(first(await server.continueWatching({ hydrate: true }))).toBeInstanceOf(Movie);
  expect(query).toHaveBeenNthCalledWith(1, { path: '/hubs/continueWatching/items' });
  expect(query).toHaveBeenNthCalledWith(2, { path: '/hubs/continueWatching/items?includeGuids=1' });
});

it('scopes search previews and expanded hubs even when Plex ignores sectionId', async () => {
  const elsewhere = { ...movie, ratingKey: '3', librarySectionID: 3 };
  const query = vi
    .spyOn(server, 'query')
    .mockResolvedValueOnce({
      MediaContainer: {
        Hub: [
          { type: 'show', Metadata: [show] },
          {
            type: 'movie',
            key: '/hubs/movies',
            more: true,
            size: 2,
            Metadata: [elsewhere, movie],
            Directory: [{ librarySectionID: 3 }],
          },
        ],
      },
    })
    .mockResolvedValueOnce({
      MediaContainer: { Metadata: [elsewhere, movie], size: 2, totalSize: 3 },
    })
    .mockResolvedValueOnce({
      MediaContainer: { Metadata: [{ ...movie, ratingKey: '4' }], size: 1, totalSize: 3 },
    });
  const hubs = await server.search('Bunny & Co', { sectionId: '1', mediatype: 'movie', limit: 2 });
  expect(query).toHaveBeenCalledExactlyOnceWith({
    path: '/hubs/search?includeCollections=1&includeExternalMedia=1&query=Bunny+%26+Co&sectionId=1&limit=2&section=1',
  });
  expect(hubs).toHaveLength(1);
  const hub = first(hubs);
  expect(hub.Metadata).toEqual([movie]);
  expect(hub.Directory).toEqual([]);
  expect(hub.size).toBe(1);
  expect((await hub.items()).map(item => item.ratingKey)).toEqual(['1', '4']);
  expect(hub.size).toBe(2);
  expect(hub.more).toBe(false);
  expect(query).toHaveBeenCalledTimes(3);
});
