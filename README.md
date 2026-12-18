# @ctrl/plex [![npm](https://badgen.net/npm/v/@ctrl/plex)](https://www.npmjs.com/package/@ctrl/plex)

> A TypeScript [Plex](https://www.plex.tv/) API client using [ofetch](https://github.com/unjs/ofetch) based on [pkkid/python-plexapi](https://github.com/pushingkarmaorg/python-plexapi)

### Install

```console
npm install @ctrl/plex
```

### Docs

https://plex.ep.workers.dev

### Use

Create a plex connection

```ts
import { MyPlexAccount } from '@ctrl/plex';

const account = await new MyPlexAccount({
  baseUrl: 'http://localhost:32400',
  // Use username and password based auth
  username: 'username',
  password: 'password',
  // OR Token based auth
  token: 'token',
}).connect();

// List all available servers (resources) attached to your account
const resources = await account.resources();

// Connect to a specific server by name
// You can find the server name in the Plex Web UI settings or by listing resources above
const resource = await account.resource('<SERVERNAME>');
const plex = await resource.connect();
const library = await plex.library();

// List all libraries (Movies, TV Shows, Music, etc.)
const sections = await library.sections();
```

Identify your app. Plex lists every client by its product name and client identifier, so set
your own before connecting and persist the identifier so Plex keeps seeing the same device.

```ts
import { setPlexHeaders } from '@ctrl/plex';

setPlexHeaders({
  product: 'My App',
  version: '1.0.0',
  identifier: 'replace-with-a-persisted-client-identifier',
});
```

Authenticate without collecting a Plex username or password. Persist the client identifier so it
stays stable across logins.

```ts
import { MyPlexAccount, MyPlexPinLogin } from '@ctrl/plex';

const clientIdentifier = 'replace-with-a-persisted-client-identifier';
const login = await MyPlexPinLogin.create({ clientIdentifier, mode: 'oauth' });

console.log(`Open ${login.oauthUrl()} to sign in`);

const authentication = await login.wait({ timeout: 120_000 });
const account = await new MyPlexAccount({ token: authentication.token }).connect();
```

Create and refresh a signed Plex JWT. The bootstrap token must have been issued for the same
client identifier. Store the returned credentials securely; they contain the private signing key.

```ts
import { MyPlexAccount, refreshPlexJwt, registerPlexJwt } from '@ctrl/plex';

let credentials = await registerPlexJwt({
  token: authentication.token,
  clientIdentifier,
  scopes: ['username', 'email', 'friendly_name'],
});

credentials = await refreshPlexJwt({ credentials });
const jwtAccount = await new MyPlexAccount({ token: credentials.token }).connect();
```

###### Example 1: List all unwatched movies.

```ts
import { MovieSection } from '@ctrl/plex';

// Pass MovieSection generic because the section title doesn't imply a section type.
const section = await library.section<MovieSection>('Movies');
// Get an array of Movie objects
const results = await section.search({ unwatched: true });
```

###### Example 2: Search for a list of movies containing a title

```ts
const library = await plex.library();
const section = await library.section<MovieSection>('Movies');
const results = await section.search({ title: 'Rush Hour' });
```

###### Example 3: List all content containing a specific query

```ts
const hubs = await plex.search('Arnold');
// Each hub is one category of results (movies, episodes, actors, ...)
for (const hub of hubs) {
  const [first] = await hub.items();
  console.log(hub.title, first?.title);
}
```

To restrict the results to movies in one library, use
`plex.search('Arnold', { sectionId: section.key, mediatype: 'movie' })`.
The same section filter applies when `hub.items()` loads additional pages.

###### Example 4: List all episodes of a tv show.

```ts
import { ShowSection } from '@ctrl/plex';

// Pass ShowSection generic because the section title doesn't imply a section type.
const section = await library.section<ShowSection>('TV Shows');
// Get an array of Show objects
const results = await section.search({ title: 'Silicon Valley' });
const episodes = await results[0].episodes();
```

###### Example 5: Create a playlist from search results

```ts
import { Playlist } from '@ctrl/plex';

// The ten highest rated movies
const topMovies = await section.search({ sort: 'rating:desc', maxresults: 10 });

// Create a new playlist
const bestMovies = await Playlist.create(plex, 'Best Movies', { items: topMovies });
```

###### Example 6: Read and update a Plex watchlist

The watchlist belongs to your Plex account. You can use it without connecting to a media server.

```ts
const movies = await account.watchlist({ type: 'movie', sort: 'watchlistedAt:desc' });
const [movie] = await account.searchDiscover({ query: 'Dune', type: 'movie', limit: 1 });
if (movie && !(await movie.onWatchlist())) {
  await movie.addToWatchlist();
}
```

Use `await movie.removeFromWatchlist()` to remove an item. The account methods
`addToWatchlist()` and `removeFromWatchlist()` also accept arrays of movies or shows.

###### Example 7: Handle a webhook

Use `PlexWebhookPayload` for the decoded JSON in the `payload` field of a
[Plex webhook](https://support.plex.tv/articles/115002267687-webhooks/).
Your HTTP handler is responsible for parsing and validating the multipart request.

```ts
import type { PlexWebhookPayload } from '@ctrl/plex';

function handleWebhook({ event, Metadata, Player }: PlexWebhookPayload) {
  if (event === 'media.play' && Metadata) {
    console.log(Metadata.title, Player?.title);
  }
}
```

###### Example 8: Look up library items by rating key

Use numeric rating keys from your server, either as numbers or decimal strings.
Pass `libtype` to check the returned type and narrow the TypeScript result.

```ts
const movie = await plex.fetchItem('42', { libtype: 'movie' });
const items = await plex.fetchItems([42, '73']);
const movies = await plex.fetchItems([42, '73'], { libtype: 'movie' });
```

`fetchItem()` throws `NotFound` for a missing key or a type mismatch.
`fetchItems()` skips those entries and groups large requests into batches.

To get library models directly from Continue Watching, use
`await plex.continueWatching({ hydrate: true })`. Calling
`await plex.continueWatching()` returns the raw Plex rows.

###### Example 9: Download one version or one part

`movie.download()` streams the first version by default. Pass `{ allVersions: true }`
to include every version, or choose a specific entry from `movie.media`.
Consume each stream before advancing the iterator. Repeated filenames within
one download get a numeric suffix.

```ts
import { createWriteStream } from 'node:fs';
import { pipeline } from 'node:stream/promises';

const movie = await plex.fetchItem('42', { libtype: 'movie' });
const version = movie.media.find(media => media.videoResolution === '1080');
if (version) {
  for await (const { filename, body } of version.download()) {
    await pipeline(body, createWriteStream(filename, { flags: 'wx' }));
  }
}
```

For a single file, `await part.download()` returns one `MediaDownload`.
Consume its `body` or call `await body.cancel()` to release the connection.
Both forms accept an `AbortSignal` through `{ signal }`.

###### Example 10: Read metadata agent settings

Plex scopes built-in agent settings to a media type. Use `plex.agents('movie')`
or `section.agents()` to supply it. An unscoped built-in agent returns an empty
settings list.

```ts
const agents = await plex.agents('movie');
const agent = agents.find(item => item.identifier === 'tv.plex.agents.movie');
if (agent) {
  console.log(agent.languageCodes);
  const settings = await agent.settings();
  console.log(settings.find(setting => setting.id === 'country')?.enumValues);
}
```

### Upgrading from v7

v8 is a large release. The full list is in the release notes, the changes most likely to affect you:

- Node.js 24 or newer is required.
- Types are strict: fields Plex can omit are optional, and `PlexServer.query()` /
  `MyPlexAccount.query()` return `unknown` unless you pass a type argument.
- Positional arguments became options objects, for example `connect({ timeout })`,
  `removeItem(item, { refresh })`, `updateProgress({ time })` and `account.device({ name })`.
- `PlexClient` commands take `{ type }` instead of a positional `mtype`, and
  `proxyThroughServer({ server })` replaces the `_server` / `_proxyThroughServer` fields.
- Music sections list artists by default and `onDeck()` returns episodes and tracks.
- Audio `art` and `thumb` are server paths, use `artUrl` / `thumbUrl` for token URLs.
- plex.tv devices come from the JSON API, `MyPlexDevice.id` is a number.

### Differences from the Python Plex client

Methods that make requests return promises or async iterators. Reading a
property never fetches metadata. Check `item.isPartialObject` and call
`await item.reload()` when you need the full record. Methods use options
objects for named arguments. The client generally requests JSON and uses XML
for agent discovery to preserve all language codes.

### Testing

Run the build, public declaration checks and unit tests without Plex credentials.

```sh
node --run build
node --run test:types
node --run test:unit
```

Mark new test files that run without Plex with `// @module-tag unit`. CI runs these
tests on Node.js 24 and 26 for every pull request, including forks.

The full suite modifies a real Plex server. Use a dedicated test account and server.
Put the account token in a `.env` file at the repo root. Tests and scripts load it automatically.
Tests use the server at `http://localhost:32400` by default. Set `PLEXAPI_AUTH_SERVER_BASEURL`
to use a different fixture. The test account must own that server.

```sh
PLEXAPI_AUTH_SERVER_TOKEN=token
```

Once the test server is set up as described below, run the suite.

```sh
pnpm test
```

Keep the server linked for repeat runs. To retire a test server, list the owned servers
and pass the exact identifier of the one you want to unlink.

```sh
pnpm run test-cleanup
pnpm run test-cleanup -- --server-id 'replace-with-server-identifier'
```

### Running tests locally

#### Step 1

get a claim token from https://www.plex.tv/claim/
export PLEX_CLAIM_TOKEN=claim-token

#### Step 2

Start the plex container for testing. Replace `/Users/scooper/gh/plex` with the path to this repo's directory.

```console
docker run -d \
  --name=plex \
  --net=host \
  -h orbstack \
  -p 32400:32400/tcp \
  -p 32400:32400 \
  -p 1900:1900/udp \
  -p 5353:5353/udp \
  -p 8324:8324 \
  -p 32410:32410/udp \
  -p 32412:32412/udp \
  -p 32413:32413/udp \
  -p 32414:32414/udp \
  -p 32469:32469 \
  -e PUID=1000 \
  -e PGID=1000 \
  -e TZ=Etc/UTC \
  -e VERSION=docker \
  -e PLEX_CLAIM=$PLEX_CLAIM_TOKEN \
  -v /Users/scooper/gh/plex/plex/media/db:/config \
  -v /Users/scooper/gh/plex/plex/media/transcode:/transcode \
  -v /Users/scooper/gh/plex/plex/media:/data \
  --restart unless-stopped \
  lscr.io/linuxserver/plex:latest
```

Pull latest plex container if needed

```console
docker pull lscr.io/linuxserver/plex:latest
```

bootstrap plex server with test media. This uses `PLEXAPI_AUTH_SERVER_TOKEN` from `.env`.

```console
pnpm run bootstraptest -- --no-docker --server-name=orbstack
```
