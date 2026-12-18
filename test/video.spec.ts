import { beforeAll, beforeEach, describe, expect, it } from 'vitest';

import {
  CommonSenseMedia,
  type Movie,
  type MovieSection,
  type PlexServer,
  type Show,
  type ShowSection,
} from '../src/index.ts';

import { assertDefined, first } from './assertions.ts';
import { createClient } from './test-client.ts';

describe('Shows', () => {
  let plex: PlexServer;
  /** Silicon Valley */
  let show: Show;
  let showSection: ShowSection;
  beforeAll(async () => {
    plex = await createClient();
    const library = await plex.library();
    showSection = await library.section<ShowSection>('TV Shows');
  });
  beforeEach(async () => {
    const results = await showSection.search({ title: 'Silicon Valley' });
    show = first(results);
  });

  it("should get a shows's episodes", async () => {
    const episodes = await show.episodes();
    // 2 seasons of Silicon Valley
    expect(episodes.length).toBe(18);
  });

  it('should return watched, unwatched, and on-deck episodes', async () => {
    const episodes = await show.episodes();
    const watched = await show.watched();
    const unwatched = await show.unwatched();
    const onDeck = await show.onDeck();
    const season = await show.season(1);

    expect(watched.length + unwatched.length).toBe(episodes.length);
    expect(watched.every(episode => episode.viewCount > 0)).toBe(true);
    expect(unwatched.every(episode => episode.viewCount === 0)).toBe(true);
    expect(onDeck?.ratingKey).toBe(first(episodes).ratingKey);
    expect((await season.onDeck())?.ratingKey).toBe(first(episodes).ratingKey);
    expect((await season.show()).ratingKey).toBe(show.ratingKey);
  });

  it('should expose inherited edition fields and find other show editions', async () => {
    const season = await show.season(1);
    const episode = await season.episode(1);

    expect(show.editionTitle).toBeUndefined();
    expect(season.editionTitle).toBeUndefined();
    expect(episode.editionTitle).toBeUndefined();
    await expect(show.editions()).resolves.toEqual([]);
  });

  it('should reload a season without dropping its metadata', async () => {
    const [season] = await show.seasons();
    assertDefined(season);
    const { ratingKey, key, title, index } = season;

    await season.reload();

    expect(season.ratingKey).toBe(ratingKey);
    expect(season.key).toBe(key);
    expect(season.title).toBe(title);
    expect(season.index).toBe(index);
    expect(season.parentRatingKey).toBe(show.ratingKey);
    expect((await season.episodes()).length).toBeGreaterThan(0);
  });

  it('should load show, season, and episode details', async () => {
    await show.reload();
    const season = await show.season(1);
    const episode = await season.episode(1);
    await episode.reload();

    expect(typeof show.slug).toBe('string');
    expect(show.seasonCount).toBe(2);
    expect(show.originallyAvailableAt).toBeInstanceOf(Date);
    expect(typeof season.guid).toBe('string');
    expect(season.parentSlug).toBe(show.slug);
    expect(season.parentThumb).toBe(show.thumb);
    expect(episode.grandparentSlug).toBe(show.slug);
    expect(episode.librarySectionTitle).toBe('TV Shows');
    expect(episode.skipParent).toBe(false);
    expect(episode.originallyAvailableAt).toBeInstanceOf(Date);
  });

  it('should find the library section of episodes listed from a season', async () => {
    const [season] = await show.seasons();
    assertDefined(season);
    const [episode] = await season.episodes();
    assertDefined(episode);

    expect(episode.librarySectionID).toBe(Number(showSection.key));
    expect((await episode.section()).key).toBe(showSection.key);
  });

  it("should get a season's episodes", async () => {
    const seasons = await show.seasons();
    const episodes = await first(seasons).episodes();
    // Season 1 of Silicon Valley
    expect(episodes.length).toBe(8);
  });

  it('should get a show season by title and number', async () => {
    const seasonByTitle = await show.season('Season 1');
    const seasonByNumber = await show.season(1);
    expect(seasonByTitle.key).toBe(seasonByNumber.key);
    expect(seasonByTitle.guids.length).toBeGreaterThan(0);
  });

  it('should get a show episode by title and season index', async () => {
    const episodeByTitle = await show.episode({ title: 'Minimum Viable Product' });
    const episodeByIndex = await show.episode({ season: 1, episode: 1 });
    expect(episodeByTitle.key).toBe(episodeByIndex.key);
    expect(episodeByTitle.guids.length).toBeGreaterThan(0);
  });

  it('should get a season episode by title and number', async () => {
    const season = await show.season(1);
    const episodeByTitle = await season.episode('Minimum Viable Product');
    const episodeByNumber = await season.episode(1);
    expect(episodeByTitle.key).toBe(episodeByNumber.key);
    expect(episodeByTitle.guids.length).toBeGreaterThan(0);
  });

  it("should get an episode's full data", async () => {
    const [season] = await show.seasons();
    assertDefined(season);
    const [episode] = await season.episodes();
    assertDefined(episode);
    expect(episode.isFullObject).toBeFalsy();
    expect(episode.isPartialObject).toBe(true);
    await episode.reload();
    expect(episode.isFullObject).toBeTruthy();
    expect(episode.isPartialObject).toBe(false);
  });

  it("should get a episode's season and show", async () => {
    const seasons = await show.seasons();
    const episodes = await first(seasons).episodes();
    const [episode] = episodes;
    assertDefined(episode);
    // Season 1 of Silicon Valley
    expect((await episode.season()).key).toBe(first(seasons).key);
    expect((await episode.show()).key).toBe(show.key);
    expect(episode.isWatched).toBe(false);
  });

  it('should edit an episode title', async () => {
    const seasons = await show.seasons();
    const episodes = await first(seasons).episodes();
    const [episode] = episodes;
    assertDefined(episode);
    const originalTitle = `${episode.title}`;
    await episode.edit({ 'title.value': 'hello' });
    await episode.reload();
    expect(episode.title).toBe('hello');
    await episode.edit({ 'title.value': originalTitle });
  });

  it('should edit a show title', async () => {
    const originalTitle = `${show.title}`;
    await show.edit({ 'title.value': 'hello' });
    await show.reload();
    expect(show.ratingKey).toBeDefined();
    expect(show.title).toBe('hello');
    await show.edit({ 'title.value': originalTitle });
  });

  // Markers don't seem to be available from json? Or in the test env
  it('should determine if an episode has makers', async () => {
    const seasons = await show.seasons();
    const episodes = await first(seasons).episodes();
    const [episode] = episodes;
    assertDefined(episode);
    expect(await episode.hasIntroMarker()).toBe(false);
  });

  it('should load all episode extra data', async () => {
    const episodes = await show.episodes();
    const [episode] = episodes;
    assertDefined(episode);
    await episode.reload();
    // expect(episode.writers.length).toBeGreaterThan(0);
    expect(episode.grandparentTitle).toContain('Silicon Valley');
    expect(await episode.seasonNumber()).toBe(1);
  });

  it('should get show locations', async () => {
    const episodes = await show.episodes();
    const [episode] = episodes;
    assertDefined(episode);
    expect(episode.locations()[0]).toContain('Silicon Valley/S01E01.mp4');
  });

  it('should get show hubs', async () => {
    const hubs = await showSection.hubs();
    expect(hubs.length).toBeDefined();
    expect(first(hubs).type).toBe('episode');
  });

  it('should get show folders', async () => {
    const folders = await showSection.folders();
    expect(folders.length).toBe(2);
    expect(first(folders).title).toBeDefined();
  });

  it('should get all nested show folders', async () => {
    const folders = await showSection.folders();
    const nested = await first(folders).allSubfolders();
    expect(nested).toEqual([]);
  });

  it('should search shows', async () => {
    const shows = await showSection.search({ title: 'Silicon Valley' });
    expect(first(shows).title).toContain('Silicon Valley');
  });

  it('should get common sense media data', async () => {
    await show.reload(undefined, { includeReviews: 1 });

    const commonSenseMedia = show.commonSenseMedia;
    assertDefined(commonSenseMedia);
    const [ageRating] = commonSenseMedia.ageRatings;
    assertDefined(ageRating);

    expect(commonSenseMedia).toBeInstanceOf(CommonSenseMedia);
    expect(typeof commonSenseMedia.id).toBe('number');
    expect(commonSenseMedia.oneLiner).toBeDefined();
    expect(ageRating.type).toBe('official');
    expect(typeof ageRating.age).toBe('number');
    expect(typeof ageRating.rating).toBe('number');
  });
});

describe('Movies', () => {
  let plex: PlexServer;
  let section: MovieSection;
  /** Big buck bunny */
  let movie: Movie;
  beforeAll(async () => {
    plex = await createClient();
    const library = await plex.library();
    section = await library.section<MovieSection>('Movies');
  });

  beforeEach(async () => {
    const results = await section.search({ title: 'Bunny' });
    movie = first(results);
  });

  // Takes forever
  it.skip('should analyze movie', async () => {
    await movie.analyze();
  });

  it('should load movie, media, and part details', async () => {
    await movie.reload();

    expect(movie.slug).toMatch(/^big-buck-bunny(?:-2008)?$/);
    expect(movie.librarySectionTitle).toBe('Movies');
    expect(movie.librarySectionKey).toBe(`/library/sections/${section.key}`);
    expect(movie.updatedAt).toBeInstanceOf(Date);
    const [media] = movie.media;
    assertDefined(media);
    expect(media.container).toBe('mp4');
    expect(media.videoResolution).toBe('1080');
    expect(typeof media.optimizedForStreaming).toBe('boolean');
    const [audio] = first(media.parts).audioStreams();
    assertDefined(audio);
    expect(audio.channels).toBe(2);
    expect(audio.samplingRate).toBe(44_100);
  });

  it('should reutrn roles as actors', () => {
    expect(movie.actors).toEqual(movie.roles);
  });

  it('should get movie locations', async () => {
    expect((await movie.locations())[0]).toContain('Big Buck Bunny (2008).mp4');
  });

  it('should add and remove movie from collection', async () => {
    await movie.addCollection(['Test']);
    expect(movie.collections.length).toBe(1);
    expect(first(movie.collections).tag).toBe('Test');
    const collections = await section.collections({ title: 'Test' });
    expect(collections.length).toBe(1);
    const myCollection = first(collections);
    expect(myCollection.title).toMatch(/^test$/i);
    expect(myCollection.childCount).toBe(1);
    const movies = await first(collections).items();
    expect(first(movies).title).toBe(movie.title);
    await movie.removeCollection(['Test']);
    expect(movie.collections.length).toBe(0);
    await myCollection.reload();
    expect(myCollection.childCount).toBe(0);
  });

  it('should get movie matches', async () => {
    const matches = await movie.matches();
    expect(first(matches).year).toBe(movie.year);
    expect(first(matches).name).toBe(movie.title);
  });

  it('should get movie plex web url', async () => {
    const url = movie.getWebURL();
    expect(url).toContain('https://app.plex.tv/desktop');
    expect(url).toContain(plex.machineIdentifier);
    expect(url).toContain('details');
  });

  it('should get movie extras', async () => {
    const [extra] = await movie.extras();
    assertDefined(extra);

    expect(extra.type).toBe('clip');
    expect(extra.subtype).toBe('trailer');
    expect(typeof extra.extraType).toBe('number');
    expect(typeof extra.duration).toBe('number');
    expect(extra.primaryGuid).toBe(movie.guid);
    expect(extra.media.length).toBeGreaterThan(0);
    expect((await extra.section()).title).toBe('Movies');
  });

  it('should get video posters', async () => {
    const posters = await movie.posters();
    expect(posters.length).toBeGreaterThan(0);
    expect(first(posters).provider).toBe('tmdb');
    expect(typeof first(posters).ratingKey).toBe('string');
    expect(typeof first(posters).selected).toBe('boolean');
  });
});
