# Protecting a client-synced remote index from being wiped

A portable guide for any project that keeps this kind of library: data lives in
local storage on each client, and is synchronized to a dumb file server
(WebDAV, S3 and similar) as **one index file plus content-addressed blobs**.

```text
<remote folder>/
├── library.json          the index: names, folders, revisions, blob hashes
└── blobs/<sha256>.<ext>  immutable payloads
```

The index is the only thing that gives the blobs a meaning. Lose it and the
library is unusable, even though every blob is still on the server.

Origin: jsA8E, 2026-12-10. The reference implementation is at the end.

## 1. Symptom

- `library.json` is suddenly a valid but empty manifest.
- The blobs are still on the server.
- It tends to be noticed when a new client connects and shows nothing.

## 2. Root cause

The local library loads asynchronously (IndexedDB, files, a database), but the
function that describes it to the synchronizer did not wait for the load. While
loading, "not read yet" and "empty" look exactly the same.

```mermaid
sequenceDiagram
    participant DB as Local storage
    participant App as Client (synced before)
    participant S as Server
    App->>DB: start loading (slow with a large library)
    App->>App: auto-reconnect and sync
    App->>App: getManifest() returns 0 entries
    App->>S: GET library.json (If-None-Match last ETag)
    S-->>App: 304 not modified
    App->>App: 0 entries differs from last sync, so "local changes"
    App->>S: PUT empty library.json (If-Match last ETag)
    S-->>App: 200, wiped
    DB-->>App: loaded, too late
```

All of these have to line up, which is why it happens only now and then:

1. The client has synchronized before (it holds the last ETag and a sync date).
2. Nobody else changed the remote since.
3. Sync runs before the load ends, or the load failed, or local storage was
   cleared while the sync settings survived.

ETag preconditions do **not** help: the client holds the correct ETag. They
protect against concurrent writers, not against a writer with wrong content.

A client that never synced does not cause this. It has no "previous state" to
differ from, so it only downloads. The new client is usually where the damage is
**seen**, not where it was done.

## 3. The solution: five independent layers

Apply all five. Each one covers a failure of the others.

### Layer 1: never describe a library that is not loaded

Every operation that serializes the library (manifest, export, backup) waits for
one shared load promise, and **fails** if the load failed.

```js
let loading = null;
let loadFailed = false;

function init() {
  if (!loading) loading = load(); // one load, shared by every caller
  return loading;
}

function whenLoaded() {
  return init().then(function () {
    if (loadFailed) throw new Error("The library could not be loaded");
  });
}

function getManifest() {
  return whenLoaded().then(buildManifest);
}
```

Rules:

- Set `loadFailed` on **every** error path of the load (open, transaction,
  each request). An error handler that logs and resolves is the same bug.
- "Loaded" includes any later step that changes what an export contains. In
  jsA8E, restoring mounted disks happens after the load and temporarily unmounts
  them, so exports wait for that too. The simplest design is one `ready` promise
  that covers every startup step.
- "No storage available at all" (an intentional in-memory mode) is not a failed
  load. Layer 2 covers it.
- With a worker or other proxy, put the wait on the side that owns the data.

### Layer 2: a blank library never publishes over a remote one

```js
// No entries and no deletion records: nothing was deleted on purpose.
function isBlank(manifest) {
  return !manifest.library.length && !(manifest.tombstones || []).length;
}

// In the sync cycle:
const blank = isBlank(local);
// A blank client asks for the full remote (no If-None-Match) ...
const remote = await getFile("library.json", blank ? "" : state.lastEtag);
// ... and always treats it as new, so it downloads and merges first.
const remoteChanged = remote.status === "ok" &&
  (blank || remote.etag !== state.lastEtag);
```

This needs **tombstones**: a record of each deletion kept in the index. Without
them, "the user deleted everything" and "the data is gone" cannot be told apart.
If your project has no tombstones, add them first, or require an explicit user
confirmation before publishing an empty index.

### Layer 3: back up the index before replacing it

Back up the **old** version, before the write. Copying the new one afterwards
only duplicates the damage.

```js
// Only when replacing an existing index.
async function backupIndex() {
  const current = await getFile("library.json", "");
  if (current.status !== "ok") return;
  const manifest = JSON.parse(decode(current.bytes));
  if (!manifest.library.length) return;         // never overwrite a good backup with nothing

  const last = await putFile("library.bak.json", current.bytes);
  if (last.status !== "ok") throw new Error("Backup failed");  // abort the publish

  const day = new Date().toISOString().slice(0, 10);
  // If-None-Match: * keeps the first copy of the day; "already exists" is fine.
  await putFile("library." + day + ".bak.json", current.bytes, { ifNoneMatch: "*" });
}
```

Why two kinds of copy: `library.bak.json` is overwritten on each publish, so two
bad publishes in a row destroy it. The daily copy survives that.

`putFile` here reports a refused precondition as a result and throws on any
other error.

### Layer 4: make blob cleanup distrust an empty index

Garbage collection deletes the blobs that no index references. After a wipe
that is **all of them**, which turns a recoverable accident into a permanent one.

```js
if (isBlank(remoteManifest)) return; // damage, not intent: delete nothing
```

### Layer 5: an entry only leaves the index with a deletion record

Layer 2 only sees a completely empty library. A **partial** one (records skipped
as corrupt, a half-finished load, a merge that drops items) still publishes and
loses entries. So compare the index about to be replaced with the new one, entry
by entry:

```js
function lostEntries(previous, next) {
  const kept = new Set(next.library.map((e) => e.id));
  (next.tombstones || []).forEach((t) => kept.add(t.id));
  return previous.library.filter((entry) =>
    !kept.has(entry.id) && !next.library.some((other) => isRedundantCopy(other, entry)));
}
```

On a loss, do not write. First try to **heal**: forget the ETag, download the
index and merge it, which brings the missing entries back. If the same entries
are still missing after that, stop with an error that names them. Fail closed:
a sync that refuses is recoverable, an overwritten index may not be.

```js
const missed = new Set(); // per sync run
// ... when publish reports lost entries:
const again = lost.filter((e) => missed.has(e.id));
if (again.length) throw new Error("Nothing was published: " + again.map((e) => e.name));
lost.forEach((e) => missed.add(e.id));
state.lastEtag = ""; // next attempt downloads, merges, publishes
```

Remembering ids, not just counting attempts, keeps other clients' concurrent
publishes from being mistaken for a failure.

#### Check your deduplication first

This rule exposed a second bug in jsA8E. The importer skipped any remote entry
whose **content** already existed locally, even under another name or folder. A
new client received only one of two copies of a disk, and its next publish
removed the other from the server, with no tombstone.

If your merge deduplicates by hash, during synchronization it may only treat an
entry as redundant when nothing would be lost:

```js
function isRedundantCopy(held, entry) {
  // all of its content and history
  if (!entry.shas.every((sha) => held.shas.includes(sha))) return false;
  if (held.folderId !== entry.folderId) return false;
  const name = held.name.toUpperCase();
  const other = entry.name.toUpperCase();
  if (name === other) return true;
  // the automatic conflict copy of an entry this side still holds
  return entry.id.startsWith(held.id + "-import-") &&
    name === other.replace(/\(\d+\)(?=\.[^.]*$)/, "");
}
```

Use the **same function** in the merge and in the publish check. If the two
disagree, the client refuses to publish forever.

## 4. Auditing another project

Answer these for each project. Any "no" is a hole.

| # | Question |
|---|---|
| 1 | Do manifest, export and backup wait for the local load to finish? |
| 2 | Does a failed or partial load raise an error instead of returning empty? |
| 3 | Do all startup steps that change the content (restore, migration, mounts) finish before an export? |
| 4 | Can automatic sync (on page load, on focus, on a timer) start only after that? |
| 5 | Does a client with an empty library and no deletion records download instead of publishing? |
| 6 | Is the previous index copied before each overwrite, never from an empty one? |
| 7 | Does cleanup refuse to run against an empty index? |
| 8 | Is every other writer of the index (a second sync mode, a CLI, an import) covered by the same rules? |
| 9 | Is the index written with a precondition (`If-Match` / `If-None-Match`)? |
| 10 | Can a database version downgrade or a blocked open end up as "empty"? |
| 11 | Before overwriting, is every previous entry still present, tombstoned or redundant? |
| 12 | Does deduplication keep copies that differ in name, folder or history? |

## 5. Tests to write

Each should fail before the fix.

1. Ask for the manifest while the load is held back: it returns the stored
   entries. A fake storage that answers after a timer is enough.
2. Make the load fail: manifest and export reject.
3. Sync a client that keeps its sync state but has an empty library: the remote
   keeps its entries and the client downloads them.
4. Delete everything on purpose and sync: the deletion still propagates.
5. Publish three times: the last-version backup holds the second state and the
   daily copy holds the first.
6. Replace the remote index with an empty one: sync does not copy it over the
   backup, and cleanup deletes nothing.
7. Remove an entry locally without a tombstone and sync: it comes back. If the
   client cannot take it back, sync fails and nothing is written.
8. Put the same content in two folders, sync a new client, change something and
   sync again: both copies survive.
9. Edit the same entry on two clients: sync converges without a refusal.

## 6. Recovering an already wiped library

1. **Do not run any blob cleanup.**
2. Update or close every client running the old code, or one may wipe it again.
3. Restore, in this order of preference:
   - a backup (`library.bak.json` or a daily copy): upload it as `library.json`;
   - the server's own file versioning (Nextcloud keeps versions if enabled);
   - a client that still has the data: make a small change and sync, which
     publishes its full index again.

If a restored index names blobs that were cleaned up since, sync will report
them as missing; a client that still has those files has to re-add them.

## 7. What this does not cover

- **Losses inside an entry.** Layer 5 compares entries. A revision or a folder
  record that was silently skipped is not detected.
- **Unsynchronized entries.** A record that was never published and cannot be
  read has no remote copy to restore it.
- **Expired tombstones.** jsA8E drops them after 90 days. A deletion that was
  not published within that time is undone by layer 5 (the entry comes back).
- **Old backups.** Daily copies are never pruned, and cleanup does not look at
  backups, so a blob used only by an old copy can be deleted.
- **Server loss.** The backups sit next to the original. They protect against
  client bugs, not against losing the server or the folder.

## 8. Reference implementation (jsA8E)

| Layer | Where |
|---|---|
| 1 | `jsA8E/js/core/disk_library.js`: `init`, `whenLoaded`, `load`, `restoreMounts`, `getManifest`, `exportPackage` |
| 2 | `jsA8E/js/app/remote_library.js`: `isBlank`, `sync` |
| 3 | `jsA8E/js/app/remote_library.js`: `backupManifest`, `publish` |
| 4 | `jsA8E/js/app/remote_library.js`: `collectGarbage` |
| 5 | `jsA8E/js/app/remote_library.js`: `lostEntries`, `publish`, `sync`; `jsA8E/js/core/library_package.js`: `isRedundantCopy`, `planImport` (`keepCopies`) |
| Tests | `jsA8E/tests/remote_library_safety.test.js` |

The failure was reproduced with the project's simulated WebDAV server by syncing
a library that had not been loaded. It was not captured live in a browser, so
the exact trigger of the original incident is an inference.
