import { beforeAll, describe, expect, it } from 'vitest';

import {
  Agent,
  Setting,
  ServerFile,
  ServerPath,
  type PlexServer,
  type ServerWalkEntry,
} from '../src/index.ts';

import { assertDefined, first } from './assertions.ts';
import { createClient } from './test-client.ts';

let plex: PlexServer;
beforeAll(async () => {
  plex = await createClient();
});

describe('Server Admin Methods', () => {
  it('should get activities (may be empty)', async () => {
    const activities = await plex.activities();
    expect(Array.isArray(activities)).toBe(true);
  });

  it('should get butler tasks', async () => {
    const tasks = await plex.butlerTasks();
    expect(tasks.length).toBeGreaterThan(0);
    const task = tasks[0];
    assertDefined(task);
    expect(task.name).toBeTruthy();
    expect(typeof task.enabled).toBe('boolean');
    expect(typeof task.interval).toBe('number');
  });

  it('should get system accounts', async () => {
    const accounts = await plex.systemAccounts();
    expect(accounts.length).toBeGreaterThan(0);
    const account = accounts[0];
    assertDefined(account);
    expect(typeof account.accountID).toBe('number');
  });

  it('should get system devices', async () => {
    const devices = await plex.systemDevices();
    expect(devices.length).toBeGreaterThan(0);
    const device = devices[0];
    assertDefined(device);
    expect(typeof device.deviceID).toBe('number');
    expect(typeof device.name).toBe('string');
  });

  it('should get bandwidth stats (may be empty)', async () => {
    const stats = await plex.bandwidth();
    expect(Array.isArray(stats)).toBe(true);
  });

  it('should get resource stats (may be empty)', async () => {
    const stats = await plex.resources();
    expect(Array.isArray(stats)).toBe(true);
  });

  it('should build a transcode image URL', () => {
    const url = plex.transcodeImage({
      url: '/library/metadata/1/thumb/12345',
      width: 300,
      height: 200,
    });
    const urlStr = url.toString();
    expect(urlStr).toContain('/photo/:/transcode');
    expect(urlStr).toContain('width=300');
    expect(urlStr).toContain('height=200');
    expect(urlStr).toContain('X-Plex-Token=');
  });

  it('should build a transcode image URL with opacity', () => {
    const url = plex.transcodeImage({
      url: '/library/metadata/1/thumb/12345',
      width: 100,
      height: 100,
      opacity: 50,
    });
    expect(url.toString()).toContain('opacity=50');
  });

  it('should get continueWatching (may be empty)', async () => {
    const items = await plex.continueWatching();
    expect(Array.isArray(items)).toBe(true);
    const models = await plex.continueWatching({ hydrate: true });
    expect(models.map(item => item.ratingKey)).toEqual(items.map(item => item.ratingKey));
  });

  it('should get server agents', async () => {
    const agents = await plex.agents();
    const photoAgents = await plex.agents(13);

    expect(agents.find(agent => agent.identifier === 'tv.plex.agents.movie')).toBeInstanceOf(Agent);
    expect(photoAgents[0]).toBeInstanceOf(Agent);
    expect(photoAgents.map(agent => agent.identifier)).toContain('tv.plex.agents.none');
    expect(first(photoAgents).name).toBe('Plex Personal Media');
    expect(typeof first(first(photoAgents).languageCodes)).toBe('string');
  });

  it('reads country choices from the built-in movie agent', async () => {
    const agents = await plex.agents('movie');
    const movie = agents.find(agent => agent.identifier === 'tv.plex.agents.movie');
    assertDefined(movie);
    expect(movie.mediaType).toBe(1);
    expect(movie.languageCodes.length).toBeGreaterThan(1);
    const country = (await movie.settings()).find(setting => setting.id === 'country');
    assertDefined(country);
    expect(country).toBeInstanceOf(Setting);
    expect(country.enumValues).toBeDefined();
  });

  it('should browse server folders and files', async () => {
    const folders = await plex.browse({ path: '/data', includeFiles: false });
    expect(folders.map(folder => folder.path)).toContain('/data/Movies');
    expect(folders.find(folder => folder.path === '/data/Movies')).toBeInstanceOf(ServerPath);

    const files = await plex.browse({ path: '/data/Movies' });
    expect(files.map(file => file.path)).toContain('/data/Movies/Big Buck Bunny (2008).mp4');
    expect(
      files.find(file => file.path === '/data/Movies/Big Buck Bunny (2008).mp4'),
    ).toBeInstanceOf(ServerFile);
  });

  it('should check browsable server paths', async () => {
    const browsable = await plex.isBrowsable('/data/Movies');
    expect(browsable).toBe(true);
  });

  it('should walk server paths', async () => {
    const entries: ServerWalkEntry[] = [];
    for await (const entry of plex.walk('/data/Movies')) {
      entries.push(entry);
    }
    const movieDirectory = entries.find(entry => entry.path === '/data/Movies');
    expect(movieDirectory).toBeDefined();
    expect(movieDirectory!.files.map(file => file.path)).toContain(
      '/data/Movies/Big Buck Bunny (2008).mp4',
    );
  });
});
