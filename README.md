# web-offline-queue

Persistent browser mutation queue with exponential backoff, dedupe keys, and auto-flush on reconnect.
A TypeScript package for browser-first web applications and edge runtimes that runs locally, with a test suite designed to pass completely offline.

## Problem

Offline writes need ordering, deduplication, and backoff instead of immediate retry storms. This queue persists actions and retries failures on an exponential schedule.

## Quickstart

1. Install:

```bash
npm install
```

2. Queue mutations:

```ts
import { OfflineQueue } from 'web-offline-queue';

const queue = new OfflineQueue();
queue.enqueue('note.create', { text: 'hi' }, { dedupeKey: 'note-1' });
await queue.flush(async (a) => fetch('/api/notes', { method: 'POST', body: JSON.stringify(a.payload) }));
```

3. Run checks:

```bash
npm run lint && npm test && npm run build
```

## Architecture

Actions persist through pluggable storage. Dedupe keys replace queued payloads in place. Failures increment attempts and set `nextRetryAt` via exponential backoff; `flush` skips not-yet-due actions while continuing with later due work.

## Usage

```ts
queue.attachOnlineListener(() => void queue.flush(executor));
```

Exports are `OfflineQueue`, `MemoryQueueStorage`, `LocalStorageQueueStorage`, and `backoffDelay`.

## License

Apache-2.0. See [LICENSE](LICENSE).
