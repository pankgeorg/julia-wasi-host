# JavaScript host for Julia on WASI

Node and browser adapters run Julia WebAssembly commands using WASI preview1
and JS Promise Integration (JSPI). The portable core shares memory, descriptor
and task handling. The package-image loader, optional builder and service
have separate entry points.

Julia pins a Git commit of this repository in `deps/wasi-host.version`.
The WASI build fetches the snapshot by SHA. Set `WASI_HOST_DIR` to an
absolute checkout path for development. Julia owns `cli/wasm-host.json`.
It specifies imports, command and compiler exports, pointer widths, JSPI,
I/O numbers and error codes. The build checks the version. After an ABI
change review the implementation and refresh its constants with
`node tools/contract.mjs "$JULIA_SOURCE/cli/wasm-host.json" --update`.
The static imports reachable from run.mjs are listed in node-inputs.
Reproducible image builds skip both dynamic package-image imports.

With Node 24 on PATH and JULIA_SOURCE set to Julia's checkout, run
`./check unit` for the host's modules, or `./check` for every test whose
inputs are given. See [the tests](TESTS.md) for the inputs and for one test.

## Distribution

Julia's WASI install stages the launcher and modules and calls this
repository's install-receipt target to collect component licences.
Finish the distribution here with

```sh
make distribution JULIA_SOURCE=/path/to/julia prefix=/path/to/install
```

Use the same SRCCACHE as Julia to reuse the notices.version snapshot.
WASI_NOTICES_GIT_URL selects a mirror. WASI_NOTICES_DIR selects a local
checkout and works without Julia sources when rendering an installed receipt.
Pass share=/path/to/share for a custom data root. The command writes
THIRD-PARTY-NOTICES.txt, .json and .html under share/julia. Publish the
HTML directly or distribute the JSON with its sibling licence directory.

## Browser storage

Use `boot`'s `persist: [{ path, name, temporary }]` to mount a browser
home. `path` names a guest directory and `name` is the IndexedDB database
name within the document's origin. Keep the same origin and name across
site updates to reopen a saved home. With `temporary: '/tmp'`, set the
guest's `TMPDIR` to `/tmp` to stage atomic renames on the same filesystem.
A Web Lock admits one writer. Another tab can read a snapshot and export
its current contents, including private in-memory changes.

To give the guest a writable installation, add
`seed: { path: "/opt/app", name: ".app-v1" }` to a mount with a temporary
directory. The first boot stages all individual packaged and configured
files below `/opt/app/` on the temporary device, then renames that tree
to `.app-v1` in the mount root. The guest sees `/opt/app` as a symlink.
Reserve this absolute path outside the mounts and tar bundles. Choose
a single directory name inside the home. A saved directory replaces the
entire seed on later boots so deletions persist too. A new name installs
a separate version and leaves previous versions in the home export.
Allow enough space for the whole tree in addition to the startup cache.

Pages with a split image and packaged guest files can use one host
interface for both the home and the startup cache. The browser host sets
`JULIA_WASI_NO_SPAWN=1`, so Julia defaults to `--compiled-modules=existing`.
It can use compatible `.ji` caches and load uncached packages from source.
An explicit `--compiled-modules` option takes precedence.

```js
import { browserStorage } from "./host/web-store.mjs";

const store = browserStorage({
    packaging: "./packaging.json",
    cacheName: "command-cache",
    onError: console.error,
});
const worker = store.openWorker();
worker.addEventListener("message", ({ data }) => {
    if (data.type === "loader-ready") {
        worker.postMessage({ type: "start", config: {
            args: ["/julia/bin/julia"],
            env: { HOME: "/home/user", TMPDIR: "/tmp" },
            persist: [{ path: "/home/user", name: "command-home", temporary: "/tmp" }],
        } });
    }
    // Handle "progress", "out", "started", "exit" and "error" in the page UI.
});
```

`packaging.json` describes the virtual module URL (`module`), its
streamed code (`code.size` and `code.pieces`), split image data
(`chunks`, keyed by manifest chunk name), and guest files (`fs.parts`
and `fs.files`). A piece, chunk or part gives a carrier `file`,
`offset` and `length` in decoded bytes. Each part also gives its
`sha256`. Entries in `fs.files` are arrays of guest path, part index,
offset and length. The `carriers` map records each file's decoded size
and SHA-256. URLs resolve relative to the packaging file. The worker
requests streams from the startup cache or loads the carriers over HTTP.
It checks cached lengths and hashes before reuse. Cache reads and writes
are best effort. `cacheName` selects
a Cache API namespace, or can be left out for uncached loads. Use a
distinct namespace per package on one origin. For a sandboxed page
that needs a blob-backed classic worker, call `store.openWorker({ blobWorker: true })`.
The host uses the page's SHA-256 implementation if the worker has no
`crypto.subtle`. Browser storage restrictions still apply.

For memory sampling, pass `reportMemory: true` to `openWorker`. The
worker sends a `guest-memory` message with `sample: 'startup'` and
`bytes` at instantiation. Send `{ type: 'sample-guest-memory' }` for a
current size with `sample: 'after'`.

Home operations can be requested as soon as `openWorker()` returns. The
worker handles them after boot mounts the home and sends `started`.
Startup failure or `stop()` rejects pending requests. Automatic
visibility and page-hide checkpoints follow the same queue and are best
effort if the page closes. Cache controls and `estimate()` can be called
without an active worker.

- `await store.stats()` returns one entry per mount, with its logical
  byte count, space budget, and whether it is the persistent writer.
  `await store.estimate()` reports the browser's origin-wide usage and
  quota estimate when available.
- `await store.cacheBytes()` adds the decoded sizes of the current
  package's cached carriers. `await store.clearCache()` deletes the
  configured cache. For a reset and reload, flush a writable home and
  stop its worker first so a starting worker cannot reopen the cache.
- `await store.packageCacheUsage(runtime)` and
  `await store.clearPackageCache(runtime)` manage the separate
  [pinned package image cache](pkgimage-web.md) for a runtime digest.
- `await store.flush()` waits for durable writes. Guest `fsync` only
  schedules a write. `await store.clear()` clears every configured
  home and waits for the commits. Stop the worker and reload after
  clearing to discard the guest's open state.
- `await store.exportTar(index)` returns a `Uint8Array` snapshot of
  the selected mount, including private changes in that tab.
  `await store.downloadHome(filename, index)` starts a browser
  download of the same archive. The default index is zero.
- `store.stop()` terminates the worker and rejects pending store
  requests. Await `flush()` beforehand when stopping a writable guest.

For a plain dedicated worker (`web-worker.mjs`) with no packaged
carriers, use `connectStore(worker, onError)` for the home operations.
