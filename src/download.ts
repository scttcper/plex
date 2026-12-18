import { win32 } from 'node:path';

import type { PartialPlexObject } from './base/partialPlexObject.ts';
import { BadRequest } from './exceptions.ts';
import type { PlexServer } from './server.ts';

export interface DownloadOptions {
  signal?: AbortSignal;
  /** Download all media versions. Defaults to the first version only. */
  allVersions?: boolean;
}

export interface MediaDownload {
  /** Basename, numbered when a name repeats within the same download. */
  filename: string;
  /** Metadata key, or the part key when downloading a detached part. */
  key: string;
  /** Consume or cancel this stream before requesting the next file. */
  body: ReadableStream<Uint8Array>;
}

interface DownloadPart {
  key?: string;
  file?: string;
}

interface DownloadMetadata {
  key?: string;
  title?: string;
  type?: string;
  Media?: Array<{ Part?: DownloadPart[] }>;
}

interface DownloadContainer {
  totalSize?: number;
  size?: number;
  Metadata?: DownloadMetadata[];
  Directory?: DownloadMetadata[];
  Video?: DownloadMetadata[];
  Track?: DownloadMetadata[];
  Photo?: DownloadMetadata[];
}

interface PartOptions {
  metadataKey?: string;
  signal?: AbortSignal;
}

/** Open one original file. The caller owns the stream. */
export async function downloadPart(
  server: PlexServer,
  part: DownloadPart,
  { metadataKey, signal }: PartOptions,
): Promise<MediaDownload> {
  signal?.throwIfAborted();
  if (!part.key) {
    throw new BadRequest('Downloading a media part requires a part key.');
  }
  const url = server.url(part.key);
  if (url.origin !== new URL(server.baseurl).origin) {
    throw new BadRequest('Download URL must belong to the Plex server.');
  }
  url.searchParams.set('download', '1');
  const basename = win32.basename(part.file ?? '');
  const filename =
    !basename || basename === '.' || basename === '..'
      ? win32.basename(url.pathname) || 'download'
      : basename;
  return {
    filename,
    key: metadataKey ?? part.key,
    body: await server.stream(url.toString(), { signal }),
  };
}

function uniqueFilename(filename: string, filenames: Set<string>): string {
  const { name, ext } = win32.parse(filename);
  let candidate = filename;
  for (let i = 2; filenames.has(candidate); i++) {
    candidate = `${name} - ${i}${ext}`;
  }
  filenames.add(candidate);
  return candidate;
}

export async function* downloadParts(
  server: PlexServer,
  parts: readonly DownloadPart[],
  { metadataKey, signal, filenames = new Set<string>() }: PartOptions & { filenames?: Set<string> },
): AsyncGenerator<MediaDownload, void> {
  signal?.throwIfAborted();
  for (const part of parts) {
    if (!part.key) {
      continue;
    }
    const controller = new AbortController();
    let file: MediaDownload | undefined;
    try {
      file = await downloadPart(server, part, {
        metadataKey,
        signal: signal ? AbortSignal.any([signal, controller.signal]) : controller.signal,
      });
      file.filename = uniqueFilename(file.filename, filenames);
      yield file;
    } finally {
      // Also stop a fetch when the caller still holds a reader lock.
      controller.abort();
      if (file && !file.body.locked) {
        // An errored/aborted body can reject cancellation during cleanup.
        await file.body.cancel().catch(() => {});
      }
    }
  }
}

/** Stream original files for an item or its descendants without buffering them in memory. */
export async function* downloadMedia(
  item: PartialPlexObject,
  options: DownloadOptions = {},
): AsyncGenerator<MediaDownload, void> {
  const visited = new Set<string>();
  const filenames = new Set<string>();
  const server = item.server;
  async function* visit(path: string): AsyncGenerator<MediaDownload, void> {
    options.signal?.throwIfAborted();
    if (visited.has(path)) {
      return;
    }
    visited.add(path);
    for await (const metadata of downloadMetadata(server, path, options.signal)) {
      if (metadata.Media?.length) {
        const media = options.allVersions ? metadata.Media : metadata.Media.slice(0, 1);
        yield* downloadParts(
          server,
          media.flatMap(version => version.Part ?? []),
          {
            metadataKey: metadata.key ?? path,
            signal: options.signal,
            filenames,
          },
        );
      } else if (metadata.key) {
        const base = metadata.key.replace(/\/(?:children|items)$/, '');
        const suffix = metadata.type === 'playlist' ? 'items' : 'children';
        yield* visit(`${base}/${suffix}`);
      }
    }
  }
  yield* visit(item.key);
}

async function* downloadMetadata(
  server: PlexServer,
  path: string,
  signal?: AbortSignal,
): AsyncGenerator<DownloadMetadata> {
  let offset = 0;
  while (true) {
    signal?.throwIfAborted();
    const url = server.url(path);
    url.searchParams.set('X-Plex-Container-Start', String(offset));
    url.searchParams.set('X-Plex-Container-Size', '100');
    const { MediaContainer: data } = await server.query<{ MediaContainer: DownloadContainer }>({
      path: url.toString(),
      signal,
    });
    const items = [
      ...(data.Metadata ?? []),
      ...(data.Directory ?? []),
      ...(data.Video ?? []),
      ...(data.Track ?? []),
      ...(data.Photo ?? []),
    ];
    yield* items;
    offset += items.length;
    if (items.length === 0 || data.totalSize === undefined || offset >= data.totalSize) {
      return;
    }
  }
}
