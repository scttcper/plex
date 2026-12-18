import assert from 'node:assert/strict';

import { beforeAll, expect, it } from 'vitest';

import {
  AgentMediaType,
  GeoLocation,
  Movie,
  NotFound,
  Show,
  type MovieSection,
  type MyPlexAccount,
  type PlexServer,
} from '../src/index.ts';

import { assertDefined, first } from './assertions.ts';
import { createAccount, createClient } from './test-client.ts';

let server: PlexServer;
let account: MyPlexAccount;
let movie: Movie;

beforeAll(async () => {
  server = await createClient();
  account = await createAccount();
  const library = await server.library();
  const section = await library.section<MovieSection>('Movies');
  movie = first(await section.all());
  await movie.reload();
});

it('reads typed server identity, account, and updater status', async () => {
  const identity = await server.identity();
  const localAccount = await server.account();
  expect(identity.machineIdentifier).toBe(server.machineIdentifier);
  expect(typeof identity.claimed).toBe('boolean');
  expect(typeof localAccount.signInState).toBe('string');
  expect(typeof (await server.canInstallUpdate())).toBe('boolean');
  await server.checkForUpdate({ force: false });
});

it('finds system accounts and devices by ID', async () => {
  const [systemAccount] = await server.systemAccounts();
  assertDefined(systemAccount);
  const [device] = await server.systemDevices();
  assertDefined(device);
  expect((await server.systemAccount(systemAccount.accountID)).accountID).toBe(
    systemAccount.accountID,
  );
  expect((await server.systemDevice(device.deviceID)).deviceID).toBe(device.deviceID);
});

it('looks up mixed library models by rating key and omits missing keys', async () => {
  const library = await server.library();
  const show = first(await library.search({ title: 'Silicon Valley', libtype: 'show' }));
  assertDefined(show.ratingKey);
  assertDefined(movie.ratingKey);
  const match = await server.fetchItem(movie.ratingKey, { libtype: 'movie' });
  expect(match).toBeInstanceOf(Movie);
  expect(match.title).toBe(movie.title);
  const items = await server.fetchItems([show.ratingKey, 2_147_483_647, Number(movie.ratingKey)]);
  expect(items).toHaveLength(2);
  expect(items[0]).toBeInstanceOf(Show);
  expect(items[1]).toBeInstanceOf(Movie);
  await expect(server.fetchItem(2_147_483_647)).rejects.toBeInstanceOf(NotFound);
});

it('keeps hub search results inside the requested library', async () => {
  const library = await server.library();
  const movies = await library.section('Movies');
  const shows = await library.section('TV Shows');
  const results = await server.search('Bunny', { sectionId: movies.key, mediatype: 'movie' });
  expect(results).toHaveLength(1);
  expect(first(await first(results).items())).toBeInstanceOf(Movie);
  const other = await shows.hubSearch('Bunny', { mediatype: 'movie' });
  expect((await Promise.all(other.map(hub => hub.items()))).flat()).toEqual([]);
});

it('reads metadata preferences and loaded optional flags', async () => {
  const preferences = await movie.preferences();
  expect(preferences.length).toBeGreaterThan(0);
  const preference = first(preferences);
  expect((await movie.preference(preference.id)).value).toEqual(preference.value);
  expect(typeof movie.hasPreviewThumbnails).toBe('boolean');
  expect(typeof movie.hasVoiceActivity).toBe('boolean');
  expect(typeof movie.ultraBlurColors?.topLeft).toBe('string');
  expect(Array.isArray(await movie.reviews())).toBe(true);
  expect((await server.source(movie))?.ratingKey).toBe(movie.ratingKey);
  expect(movie.metadataDirectory).toMatch(/^Metadata\/Movies\/[a-f0-9]\/[a-f0-9]+\.bundle$/);
});

it('streams an original file and stops without downloading the entire video', async () => {
  const downloads = movie.download();
  const next = await downloads.next();
  assert(next.done === false);
  const file = next.value;
  expect(file.filename).not.toContain('/');
  const reader = file.body.getReader();
  try {
    const chunk = await reader.read();
    expect(chunk.done).toBe(false);
    expect(chunk.value!.byteLength).toBeGreaterThan(0);
  } finally {
    await reader.cancel();
    reader.releaseLock();
    await downloads.return();
  }
});

it('streams a selected version and individual part without saving the movie', async () => {
  const version = first(movie.media);
  const part = first(version.parts);
  const downloads = version.download();
  try {
    const next = await downloads.next();
    assert(next.done === false);
    expect(next.value.key).toBe(movie.key);
    expect(next.value.filename).toBe(part.file?.split('/').at(-1));
  } finally {
    await downloads.return();
  }
  const file = await part.download();
  const reader = file.body.getReader();
  try {
    expect(file.key).toBe(movie.key);
    expect((await reader.read()).value?.byteLength).toBeGreaterThan(0);
  } finally {
    await reader.cancel();
    reader.releaseLock();
  }
});

it('reads account ping, IP, location, and online-source preferences', async () => {
  expect(await account.ping()).toBe(true);
  expect(typeof (await account.publicIP())).toBe('string');
  const location = await account.geoip('8.8.8.8');
  expect(location).toBeInstanceOf(GeoLocation);
  expect(typeof location.code).toBe('string');
  const sources = await account.onlineMediaSources();
  expect(Array.isArray(sources)).toBe(true);
});

it('retains all agent media types when advertised', async () => {
  const agents = await server.agents();
  expect(agents.length).toBeGreaterThan(0);
  expect(Array.isArray(first(agents).mediaTypes)).toBe(true);
  expect(
    agents.flatMap(agent => agent.mediaTypes).every(type => type instanceof AgentMediaType),
  ).toBe(true);
});
