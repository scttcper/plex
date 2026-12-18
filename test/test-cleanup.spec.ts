// @module-tag unit

import { afterEach, expect, it, vi } from 'vitest';

import { cleanup } from '../scripts/test-cleanup.ts';

function server(clientIdentifier: string) {
  return { name: 'Plex', clientIdentifier, owned: true, provides: 'server', delete: vi.fn() };
}

afterEach(() => vi.restoreAllMocks());

it('only lists owned servers by default', async () => {
  const log = vi.spyOn(console, 'log').mockImplementation(() => {});
  const target = server('one');
  await cleanup([target, { ...server('two'), owned: false }]);
  expect(log).toHaveBeenCalledWith('Plex (one)');
  expect(log).not.toHaveBeenCalledWith('Plex (two)');
  expect(target.delete).not.toHaveBeenCalled();
});

it('unlinks just the requested server even when names match', async () => {
  vi.spyOn(console, 'log').mockImplementation(() => {});
  const other = server('one');
  const target = server('two');
  await cleanup([other, target], 'two');
  expect(target.delete).toHaveBeenCalledOnce();
  expect(other.delete).not.toHaveBeenCalled();
});

it('rejects shared servers and players', async () => {
  const shared = { ...server('one'), owned: false };
  const player = { ...server('two'), provides: 'player' };
  await expect(cleanup([shared], 'one')).rejects.toThrow('No owned Plex server');
  await expect(cleanup([player], 'two')).rejects.toThrow('No owned Plex server');
  expect(shared.delete).not.toHaveBeenCalled();
  expect(player.delete).not.toHaveBeenCalled();
});
