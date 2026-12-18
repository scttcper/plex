// @module-tag unit

import { describe, expect, it, vi } from 'vitest';

import type { MediaDownload } from '../src/download.ts';
import { MediaPart } from '../src/media.ts';
import { Photo, PhotoPart } from '../src/photo.ts';
import { PlexServer } from '../src/server.ts';
import { Movie } from '../src/video.ts';

import { first, itemAt } from './assertions.ts';

describe('streamed downloads', () => {
  it('paginates descendants and cancels a body when iteration stops', async () => {
    const server = new PlexServer('http://localhost:32400', 'test');
    const item = new Movie(server, { key: '/library/metadata/10', ratingKey: '10' });
    const query = vi
      .spyOn(server, 'query')
      .mockResolvedValueOnce({
        MediaContainer: { Metadata: [{ key: '/library/metadata/10', type: 'show' }] },
      })
      .mockResolvedValueOnce({
        MediaContainer: {
          totalSize: 2,
          Metadata: [
            {
              key: '/library/metadata/11',
              Media: [{ Part: [{ key: '/parts/1', file: '/media/one.mkv' }] }],
            },
          ],
        },
      })
      .mockResolvedValueOnce({
        MediaContainer: {
          totalSize: 2,
          Metadata: [
            {
              key: '/library/metadata/12',
              Media: [{ Part: [{ key: '/parts/2', file: 'C:\\media\\two.mkv' }] }],
            },
          ],
        },
      });
    const cancel = vi.fn();
    const stream = vi
      .spyOn(server, 'stream')
      .mockImplementation(async () => new ReadableStream({ cancel }));
    const downloads = item.download();
    const firstDownload = await downloads.next();
    expect(firstDownload.value).toMatchObject({ filename: 'one.mkv', key: '/library/metadata/11' });
    const secondDownload = await downloads.next();
    expect(secondDownload.value).toMatchObject({
      filename: 'two.mkv',
      key: '/library/metadata/12',
    });
    expect(cancel).toHaveBeenCalledTimes(1);
    await downloads.return();
    expect(cancel).toHaveBeenCalledTimes(2);
    expect(
      new URL(itemAt(query.mock.calls, 2)[0].path).searchParams.get('X-Plex-Container-Start'),
    ).toBe('1');
    expect(new URL(first(stream.mock.calls)[0]).searchParams.get('download')).toBe('1');
  });

  it('rejects media URLs on a different origin before streaming', async () => {
    const server = new PlexServer('http://localhost:32400', 'test');
    const item = new Movie(server, { key: '/library/metadata/10', ratingKey: '10' });
    vi.spyOn(server, 'query').mockResolvedValue({
      MediaContainer: {
        Metadata: [{ Media: [{ Part: [{ key: 'https://other.example/file' }] }] }],
      },
    });
    const stream = vi.spyOn(server, 'stream');
    await expect(item.download().next()).rejects.toThrow('Download URL must belong');
    expect(stream).not.toHaveBeenCalled();
  });
});

const multipart = {
  MediaContainer: {
    Metadata: [
      {
        key: '/library/metadata/10',
        Media: [
          {
            Part: [
              { key: '/parts/1', file: '/media/one.mkv' },
              { key: '/parts/2', file: '/media/two.mkv' },
            ],
          },
          { Part: [{ key: '/parts/3', file: '/media/three.mp4' }] },
        ],
      },
    ],
  },
};

describe('download cancellation and media versions', () => {
  it('streams only the selected version without reloading the item', async () => {
    const server = new PlexServer('http://localhost:32400', 'test');
    const item = new Movie(server, first(multipart.MediaContainer.Metadata));
    const query = vi.spyOn(server, 'query').mockRejectedValue(new Error('unexpected reload'));
    const stream = vi.spyOn(server, 'stream').mockImplementation(async () => new ReadableStream());
    expect(await downloadNames(itemAt(item.media, 1).download())).toEqual(['three.mp4']);
    expect(stream).toHaveBeenCalledExactlyOnceWith('http://localhost:32400/parts/3?download=1', {
      signal: expect.any(AbortSignal),
    });
    expect(query).not.toHaveBeenCalled();
    expect(await downloadNames(first(item.media).download())).toEqual(['one.mkv', 'two.mkv']);
  });

  it('lets the caller consume a single part and keeps the parent metadata key', async () => {
    const server = new PlexServer('http://localhost:32400', 'test');
    const item = new Movie(server, first(multipart.MediaContainer.Metadata));
    const stream = vi.spyOn(server, 'stream').mockResolvedValue(
      new ReadableStream<Uint8Array>({
        start(controller) {
          controller.enqueue(Uint8Array.of(42));
          controller.close();
        },
      }),
    );
    const { signal } = new AbortController();
    const file = await itemAt(first(item.media).parts, 1).download({ signal });
    expect(file.filename).toBe('two.mkv');
    expect(file.key).toBe('/library/metadata/10');
    expect(await new Response(file.body).bytes()).toEqual(Uint8Array.of(42));
    expect(stream).toHaveBeenCalledExactlyOnceWith('http://localhost:32400/parts/2?download=1', {
      signal,
    });
  });

  it('preserves Unicode names and disambiguates collisions across versions and parts', async () => {
    const server = new PlexServer('http://localhost:32400', 'test');
    const item = new Movie(server, { key: '/library/metadata/10' });
    vi.spyOn(server, 'query').mockResolvedValue({
      MediaContainer: {
        Metadata: [
          {
            Media: [
              {
                Part: [
                  { key: '/parts/1', file: '/a/映画.mp4' },
                  { key: '/parts/2', file: '/a/映画 - 2.mp4' },
                ],
              },
              {
                Part: [
                  { key: '/parts/3', file: '/b/映画.mp4' },
                  { key: '/parts/4', file: '/c/映画.mp4' },
                ],
              },
            ],
          },
        ],
      },
    });
    vi.spyOn(server, 'stream').mockImplementation(async () => new ReadableStream());
    expect(await downloadNames(item.download({ allVersions: true }))).toEqual([
      '映画.mp4',
      '映画 - 2.mp4',
      '映画 - 3.mp4',
      '映画 - 4.mp4',
    ]);
  });

  it('supports photo versions and uses the part path when no filename is provided', async () => {
    const server = new PlexServer('http://localhost:32400', 'test');
    const item = new Photo(server, {
      key: '/library/metadata/30',
      Media: [{ Part: [{ key: '/parts/3/photo.jpg?size=large' }] }],
    });
    const stream = vi.spyOn(server, 'stream').mockImplementation(async () => new ReadableStream());
    const version = first(item.media);
    expect(await downloadNames(version.download())).toEqual(['photo.jpg']);
    const file = await first(version.parts).download();
    await file.body.cancel();
    expect(file.key).toBe('/library/metadata/30');
    expect(file.filename).toBe('photo.jpg');
    expect(first(stream.mock.calls)[0]).toBe(
      'http://localhost:32400/parts/3/photo.jpg?size=large&download=1',
    );
  });

  it('rejects missing, foreign, and cancelled parts before opening a stream', async () => {
    const server = new PlexServer('http://localhost:32400', 'test');
    const stream = vi.spyOn(server, 'stream');
    await expect(new PhotoPart(server, {}).download()).rejects.toThrow('part key');
    const foreign = new MediaPart(server, { key: '//other.example/file' });
    await expect(foreign.download()).rejects.toThrow('Download URL must belong');
    const part = new MediaPart(server, { key: '/parts/1' });
    await expect(
      part.download({ signal: AbortSignal.abort(new Error('cancelled')) }),
    ).rejects.toThrow('cancelled');
    expect(stream).not.toHaveBeenCalled();
  });

  it('downloads every part of the first version by default', async () => {
    const server = new PlexServer('http://localhost:32400', 'test');
    const item = new Movie(server, { key: '/library/metadata/10', ratingKey: '10' });
    vi.spyOn(server, 'query').mockResolvedValue(multipart);
    const stream = vi.spyOn(server, 'stream').mockImplementation(async () => new ReadableStream());
    const names = await downloadNames(item.download());
    expect(names).toEqual(['one.mkv', 'two.mkv']);
    expect(stream).toHaveBeenCalledTimes(2);
  });

  it('includes every version when requested', async () => {
    const server = new PlexServer('http://localhost:32400', 'test');
    const item = new Movie(server, { key: '/library/metadata/10', ratingKey: '10' });
    vi.spyOn(server, 'query').mockResolvedValue(multipart);
    vi.spyOn(server, 'stream').mockImplementation(async () => new ReadableStream());
    const names = await downloadNames(item.download({ allVersions: true }));
    expect(names).toEqual(['one.mkv', 'two.mkv', 'three.mp4']);
  });

  it('aborts a transfer on iterator return even while a reader holds the lock', async () => {
    const server = new PlexServer('http://localhost:32400', 'test');
    const item = new Movie(server, { key: '/library/metadata/10', ratingKey: '10' });
    vi.spyOn(server, 'query').mockResolvedValue(multipart);
    const body = new ReadableStream<Uint8Array>();
    const stream = vi.spyOn(server, 'stream').mockResolvedValue(body);
    const downloads = item.download();
    await downloads.next();
    const reader = body.getReader();
    await downloads.return();
    expect(first(stream.mock.calls)[1]?.signal?.aborted).toBe(true);
    reader.releaseLock();
    await body.cancel();
  });

  it('propagates cancellation during a transfer and never opens the next part', async () => {
    const server = new PlexServer('http://localhost:32400', 'test');
    const item = new Movie(server, { key: '/library/metadata/10', ratingKey: '10' });
    vi.spyOn(server, 'query').mockResolvedValue(multipart);
    const stream = vi.spyOn(server, 'stream').mockImplementation(async () => new ReadableStream());
    const controller = new AbortController();
    const downloads = item.download({ signal: controller.signal });
    await downloads.next();
    controller.abort(new Error('stop download'));
    expect(first(stream.mock.calls)[1]?.signal?.aborted).toBe(true);
    await expect(downloads.next()).rejects.toThrow('stop download');
    expect(stream).toHaveBeenCalledTimes(1);
  });

  it('preserves a consumer failure when cancellation also fails', async () => {
    const server = new PlexServer('http://localhost:32400', 'test');
    const item = new Movie(server, { key: '/library/metadata/10', ratingKey: '10' });
    vi.spyOn(server, 'query').mockResolvedValue(multipart);
    vi.spyOn(server, 'stream').mockResolvedValue(
      new ReadableStream({
        cancel() {
          throw new Error('cleanup failed');
        },
      }),
    );
    const downloads = item.download();
    await downloads.next();
    const failure = new Error('consumer failed');
    await expect(downloads.throw(failure)).rejects.toBe(failure);
  });

  it('releases the request when opening a stream fails', async () => {
    const server = new PlexServer('http://localhost:32400', 'test');
    const item = new Movie(server, { key: '/library/metadata/10', ratingKey: '10' });
    vi.spyOn(server, 'query').mockResolvedValue(multipart);
    const failure = new Error('connection failed');
    const stream = vi.spyOn(server, 'stream').mockRejectedValue(failure);
    await expect(item.download().next()).rejects.toBe(failure);
    expect(first(stream.mock.calls)[1]?.signal?.aborted).toBe(true);
  });
});

async function downloadNames(downloads: AsyncIterable<MediaDownload>): Promise<string[]> {
  const names: string[] = [];
  for await (const file of downloads) {
    names.push(file.filename);
  }
  return names;
}
