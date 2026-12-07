# local-ai-desktop — P2P sync between your own devices (Milestone 7)

Date: 2026-12-07. Status: waiting for the author's approval.

## Intent and why

Your chats on every computer you own, synced directly between those computers. There's no server and no
account. Off until you turn it on.

Why: to learn, by building it, how several devices write to the same data and how those writes merge,
with no server in between (Hyperswarm, Autobase).

Success: on two computers, or two app instances on one computer, you pair with a one-time code. A chat started
on one shows up on the other, and a delete on one removes it on both. Messages written on both while apart all
show up after reconnecting. The device list shows which devices are online, and removing a device stops it
syncing. Tests cover merging, deleting and removing a device, and run in CI on all three systems.

## Goals

1. **Turn on sync** on one device. This creates the shared chat base, with this device as its first writer. The
   chats already on the device go into the base.
2. **Invite a device** shows a one-time code. On the other device, **Join with code** adds it as a writer and
   both devices merge their chats, including chats the joining device had before.
3. Chats sync while both devices run: a new chat, then each question together with its answer when the answer
   finishes. Nothing arrives word by word. These are the points where the app already saves (`chatCreated`
   and `assistantFinished`), so the save points stay as they are.
4. Deleting a chat deletes it on every device, and it never comes back.
5. Messages written on two devices while apart merge in time order. Nothing is lost and nothing conflicts.
6. **Devices** panel: each device's name, "this device", an online or offline dot, and Remove. A sync status
   line such as "Synced · 1 other device online" or "No other device online".
7. **Remove** a device: it can no longer write, and other devices stop connecting to it. This must also work
   for a device that is offline and never comes back, such as a lost laptop (the author, 2026-12-07). After that
   the remaining devices keep syncing with each other, and a new device can be invited. The spike checks how
   Autobase's indexers have to be set up for this. With two indexers, confirming a change needs both, so a lost
   one would block confirmation.
8. **Turn off sync** on a device means leaving, not pausing. If another device is online, it appends
   `remove-device` for itself. Then it closes the base and deletes `userData/sync`. Its chat files stay. Joining
   again needs a new code. (Builder's call, 2026-12-07: a pause would need a log of local deletes made while
   off, or deleted chats would come back from the base.)
9. Tests for merging, deleting, removing a device and pairing, run in CI on macOS, Windows and Linux. The
   installers still build.
10. Two instances on one computer for the demo: a second profile with its own data folder.

## Non-goals (later milestones, if ever)

Recovery phrase and account identity; blind peers or relays (an always-on peer for when your devices are
offline); running a chat on another device; sharing chats with other people; syncing settings or model files;
answers streaming word by word to the other device; mobile.

## Anti-goals (failure even if it works)

- Any network traffic while sync is off.
- A merge that silently drops a message, or a deleted chat that comes back.
- The renderer getting network or Node access. All P2P code runs outside the window.
- Code or structure copied from any closed-source product.
- A README that claims more than this, such as "secure" or "works behind any network".

## Constraints

- Versions (npm, 2026-12-07): autobase 7.28, corestore 7.16, hyperswarm 4.17, hyperbee 2.27, blind-pairing 2.3,
  hypercore 11.41. Check the current docs before using each API.
- Native modules come with them: rocksdb-native (Corestore 7 storage), sodium-native and udx-native. They must
  load in a packaged Electron app on all three systems and stay out of the asar archive (`asarUnpack`), like
  node-llama-cpp.
- Autobase's `apply` must be deterministic and may only change the view, because Autobase can reorder writes and
  apply them again.
- Hand-testing is possible on Windows (and on a Mac for a packaged build if one is at hand). Linux: CI only.
- Hole punching can fail on some networks, such as strict corporate NAT. Without relays, those devices just stay
  "offline", and the README says so.

## Approaches considered

- **A. Hyperswarm and our own sync messages.** Devices swap lists of what they have and send what is missing,
  checked with zod. The least new code to learn and chats stay in JSON files, but we write the sync logic
  ourselves (the job Hypercore exists for), and it teaches only Hyperswarm.
- **B. A Hypercore log per device.** Each device appends to its own signed log, Hypercore copies the logs, and
  the app merges them. Merging is easy because chat data only grows. It uses the stack well, but pairing and
  removing a device are ours to invent.
- **C. Autobase (chosen).** Each device is a writer. Autobase orders all writers' changes into one view, and
  adding and removing writers is part of it. It is the hardest to learn and brings the most native modules,
  but it is the Holepunch stack's own answer to many writers, and adding and removing writers is exactly the device-list feature. The author
  chose C on 2026-12-07.

A throwaway spike comes first (see Milestones). If the native modules can't run in a packaged app, the milestone
stops and the author decides again.

## Architecture

```
Renderer (React + RTK)  ─ipc invoke / events─►  Main  ─parentPort (zod)─►  Sync utility process
  Devices panel, sync slice                       chat files (JSON)         Corestore (userData/sync)
                                                  forwards local changes,   Autobase + Hyperbee view
                                                  writes remote ones        Hyperswarm, blind-pairing
```

- **Sync process.** A second `utilityProcess`, like the LLM one, for the same reason: native code that crashes
  takes down only that process. Main restarts it, and the window shows "Sync stopped, restart". It's only
  started when sync is on.
- **Protocol** (`src/shared/sync-protocol.ts`): discriminated unions, parsed with zod on both sides.
  - Main → sync: `start {deviceName}`, `create-invite`, `join {code}`, `remove-device {key}`, `local-chat {chat}`,
    `local-delete {chatId}`, `leave`.
  - Sync → main: `status {state, devices, online}`, `invite {code, expiresAt}`, `chat {chat}`,
    `chat-deleted {chatId}`, `error {message}`.
- **Chat files stay the app's local store.** With sync off, nothing changes. With sync on:
  - A local save also goes to the sync process.
  - Every remote change is written to the chat file by main and pushed to the window.
  - Main never sends a change that came from the sync process back to it, so changes don't echo.
- **Window.** A new main → renderer event `chats:remote-change`. A new reducer merges a remote chat into the
  store by message id. It doesn't fire the save listener, so a remote change isn't written back. A chat that is
  streaming keeps its streaming message.

### Data in the base

Writers append operations: JSON, checked with zod inside `apply`. An invalid operation is skipped, the same way
on every device.

| Operation                                    | Effect in the view (a Hyperbee)                                                             |
| -------------------------------------------- | ------------------------------------------------------------------------------------------- |
| `add-device {writerKey, name, swarmKey}`     | `host.addWriter(writerKey, {indexer})`, indexer setup from the spike; `devices/<writerKey>` |
| `remove-device {writerKey}`                  | `host.removeWriter`, if `host.removeable`; deletes `devices/<writerKey>`                    |
| `put-chat {id, title, createdAt, updatedAt}` | `chats/<id>`; title is last writer wins by `updatedAt`, ties by writer key                  |
| `add-message {chatId, message}`              | `messages/<chatId>/<createdAt>/<messageId>`, if new; never overwritten                      |
| `delete-chat {chatId, at}`                   | `deleted/<chatId>`; removes the chat and its messages                                       |

Rules:

- A deleted chat id is final: any later `put-chat` or `add-message` for it is ignored.
- A message is written once. The app already saves an assistant message only when it ends, so there's nothing
  to update.
- Messages are read back sorted by `createdAt`, then user before assistant, then id. So two devices that wrote
  while apart show one timeline, and a question never comes after its own answer, even when both have the same
  time.
- A delete that arrives while that chat is answering stops the answer and removes the chat. Main ignores any
  later save for a deleted chat id, so the answer finishing can't bring the file back.
- The sync process turns a local chat into operations by comparing it with the view: `put-chat` if the title
  changed, and `add-message` for each message id the view doesn't have yet.

### Pairing and devices

- **Pairing** uses `blind-pairing` (Holepunch, Apache-2.0).
  - The inviting device makes an invite for the base key and shows it as a code.
  - The joining device sends its writer key, swarm key and name.
  - The inviting device appends `add-device` and confirms with the base key and the encryption key.
- An invite works once, only while the inviting app is open, and for 10 minutes.
- **Connections:** devices join the base's discovery key on Hyperswarm and replicate the Corestore over each
  connection. A firewall accepts only peers whose swarm key is in `devices/`. Pairing connections are the only
  exception.
- **Online** means a live connection to a device's swarm key.
- **Removing a device:** if the removed device is online, it gets Autobase's `unwritable` event once the
  removal reaches it. Its window says it was removed, and it turns sync off there. Its chat files stay. The
  remover keeps the connection open until the removal has replicated, then drops it.
- **A device removed while offline** can't connect again, because the firewall now rejects it. It never
  learns it was removed and just shows "No other device online". There's no firewall exception for telling
  it. The README says so. (Builder's call.)
- **Limit:** a removed device keeps what it already synced and still knows the encryption key. The firewall
  keeps it from getting new data, but there's no key rotation. The README says so.
- **Removal is two steps in `apply`** (the author, 2026-12-07, after the spike):
  1. `remove-device` always deletes `devices/<writerKey>`. From then on the firewall rejects that device, and
     `apply` ignores any operation whose writer isn't in `devices/`.
  2. `host.removeWriter` is called only when `host.removeable(key)` is true.
- **When the first of two devices is lost**, Autobase can't remove it. It stays a writer inside Autobase, and
  confirmation (`signedLength`) stops. It is blocked all the same: it's off the device list, its connections
  are refused, and its operations are ignored. Chats keep syncing, and a new device can still join. There's no
  `host.fork` recovery in Milestone 7. The README states this limit.

### Storage and privacy

- The base is encrypted (`encryptionKey`), stored under `userData/sync` (RocksDB).
- The encryption key is kept in `userData/sync`, encrypted with Electron `safeStorage` where the OS offers it
  (Keychain, DPAPI, libsecret). (Builder's call.)
- Data in transit is encrypted by Hyperswarm (Noise).
- The DHT and peers see the device's IP address and the topic hash, not chat contents. The README says so.

### Demo profile

`LOCAL_AI_PROFILE=b` gives a second instance its own data folder (`userData` with a `-b` suffix), so two
instances run side by side on one computer. Every other path is unchanged.

## Spike result (2026-12-07)

Throwaway code, not committed. Windows 11, x64. The packaging result covers Windows x64 only: macOS arm64
and Linux x64 were not packaged or tested, though the repo builds all three.

**Versions used:** autobase 7.28.2, corestore 7.16.1, hyperswarm 4.17.2, hyperbee 2.27.3, blind-pairing 2.3.1
(blind-pairing-core 2.10.1), hypercore 11.41.1, z32 1.1.0. Native: rocksdb-native 3.21.0, sodium-native 5.2.2,
udx-native 1.22.3, fs-native-extensions 1.6.0, quickbit-native 2.4.9, simdle-native 1.3.10. Electron 45.6.1
(Node 24.23.0 in the utility process), electron-builder 26.18.0.

**Pass or fail:**

- PASS: a packaged Windows build (`electron-builder --dir`) runs Corestore, Autobase with a Hyperbee view,
  Hyperswarm and blind-pairing in an ESM utility process loaded from inside `app.asar`.
- PASS: two packaged instances with their own data folders paired with a code over the public DHT in about
  5 seconds, and each logged the other's entry.
- PASS: removing a device that is gone for good, with indexers kept odd (below): three devices with any one
  lost, and two devices with the second one lost. With the other two setups more cases stall.
- FAIL (limit): two devices where the first device is lost, likely the common laptop and desktop case. No
  setup handles it. Writes still apply and a new device still joins, but confirmation stops for good. Only
  `host.fork` recovers it (below).

**asarUnpack list** (with `asar.smartUnpack: false`, so nothing else gets unpacked):

```yaml
- node_modules/rocksdb-native/prebuilds
- node_modules/sodium-native/prebuilds
- node_modules/udx-native/prebuilds
- node_modules/fs-native-extensions/prebuilds
- node_modules/quickbit-native/prebuilds
- node_modules/simdle-native/prebuilds
```

- The packages ship prebuilds for every system plus `.bare` files for the Bare runtime: 173 MB unpacked. The
  `files` filter `'!node_modules/*/prebuilds/**'` followed by `'node_modules/*/prebuilds/${platform}-${arch}/*.node'`
  keeps only this system's six `.node` files (9.7 MB).
- `${platform}` is deliberately different from the `${os}` in the repo's existing node-llama-cpp lines.
  `${platform}` expands to `win32`, `darwin` or `linux`, which matches the prebuild folder names (`win32-x64`),
  while `${os}` gives `win`, `mac` or `linux`.
- `smartUnpack: false` applies to the whole app, not only these modules. The repo currently relies on the
  default smart unpack, so turning it off means checking that node-llama-cpp and any other native module are
  still covered by `asarUnpack`.
- No loading problems. electron-builder's default smart unpack already unpacks all `.node` files. With nothing
  unpacked at all, the app still started, because Electron copies a `.node` file out of the archive to a temp
  folder on every start. The build still lists them, like node-llama-cpp.

**Lost device.** Node, no network. Bases linked by direct replication streams, `ackInterval` 100 ms. Every case:
all devices write, one closes for good, another appends `remove-device`, the survivors write again, then device
D is added and must get everything and write. Same result on two runs.

| Case                         | All indexers | First device only       | Indexers kept odd       |
| ---------------------------- | ------------ | ----------------------- | ----------------------- |
| 3 devices, C lost, B removes | pass         | pass                    | pass                    |
| 3 devices, A lost, B removes | pass         | stalls: A not removable | pass                    |
| 2 devices, B lost, A removes | stalls       | pass                    | pass                    |
| 2 devices, A lost, B removes | stalls       | stalls: A not removable | stalls: A not removable |

- "Stalls" means `signedLength` never moves past the removal. Writes still apply to the view in every stalled
  case, and D still joins, catches up and writes. Only confirmation stops, so the unconfirmed part keeps growing.
- With all indexers on two devices, the removal shows in the view but is never confirmed, because confirming
  needs both indexers.
- The last indexer can't be removed (`host.removeable(key)` is false).
- Escape hatch, from the source only (not in the README): `host.fork(indexerKeys, { key: base.core.key, length })`
  in `apply` moves the base to new indexers from a confirmed length. In the "not removable" cases it worked on
  every try: the base forked to the survivors, the removal then went through, `signedLength` moved again, and D
  caught up. With all indexers on two devices it failed 7 times out of 8 (`BLOCK_NOT_AVAILABLE`).

**Indexer choice: indexers kept odd.** The indexers are the first k devices by join order, where k is the
largest odd number up to the number of devices: 1 of 2, 3 of 3, 3 of 4. `apply` works this out from `devices/`
after every `add-device` and `remove-device`, using `host.addWriter(key, { indexer })` to promote or demote. Why:

- It passes every case that either other setup passes.
- With three devices, losing any one of them didn't block confirmation. Only three were tested; four or more
  (3 indexers of 4) were not run.
- The one case it can't handle on its own is two devices where the first device is lost, and no setup handles
  that. Writes still apply there. The build can recover it with `host.fork`, as a separate step once it has been
  reviewed, because fork isn't documented.

**API facts for the build:**

- **Invite:** `BlindPairing.createInvite(base.key, { expires })` returns `{ id, invite, publicKey }`. `invite`
  is 70 bytes (version, flags, seed, discovery key, expiry in seconds) and is 112 characters in z32, so it has to
  be copied, not typed.
- **Expiry and one use are up to the inviter.** blind-pairing checks neither. The member's `onadd(request)`
  checks `request.inviteId` against `id`, calls `request.open(publicKey)` to get the joiner's `userData`, appends
  `add-device`, then calls `request.confirm({ key: base.key, encryptionKey: base.encryptionKey })`.
  `request.deny({ status: 3 })` means expired and `{ status: 2 }` means already used.
- **The member's `onadd` can run twice for one joiner.** The request comes once through the DHT and once over
  the connection. So `add-device` has to do nothing when the device is already there.
- **The candidate's `onadd(result)` must return quickly.** It runs while protomux handles a batch of messages,
  and that connection stays corked until it returns. Awaiting replication there (`waitForWritable`) deadlocks.
  Open the base after it returns, with `result.key` and `result.encryptionKey`.
- The joining device gets its writer key before it has the base key, with `Autobase.getLocalCore(store)`
  (ready, read `.key`, close). It is the same key as `base.local.key` later.
- **Replication:** `store.replicate(conn)` on every connection, and `base.wakeupProtocol.addStream(stream)` once
  the base exists. The swarm key pair comes from `store.createKeyPair('hyperswarm')`, so it stays the same across
  restarts and can be the swarm key in `devices/`.
- `encrypt: true` on the first device creates the encryption key, readable afterwards as `base.encryptionKey`.
- `host.addWriter(key, { indexer })` makes the writer an indexer unless you pass `indexer: false`. Calling it
  again with a different `indexer` value promotes or demotes that writer.
- Autobase acks every 10 s by default (`ackInterval`). That is how long confirmation can lag.

## Tests

- **The base (no network).** Two or three Autobase instances in temp folders, connected with direct
  replication streams. Cases:
  - Offline writes on both, then connect: same view.
  - Delete wins, and a late `add-message` doesn't bring the chat back.
  - Title is last writer wins.
  - An invalid operation is skipped.
  - After `remove-device`, that writer's new operations are ignored.
  - A lost device: three devices, one goes away for good, another removes it. The two left keep syncing, and a
    fourth device can be added and gets everything.
- **Pairing.** `blind-pairing` over a local `hyperdht/testnet` (no internet): invite, join, an expired or used
  invite is refused, and the firewall drops an unknown peer.
- **Protocol.** zod rejects bad messages in both directions.
- **Main wiring with a fake sync process.** A local save is forwarded. A remote change is written to file and
  pushed to the window, and not echoed back.
- **Renderer.** The sync slice, merging a remote chat by message id (including while one streams), and the
  Devices panel with React Testing Library.
- **CI.** All of the above on three systems. Installers still build with the new native modules unpacked. A job
  like `model-smoke` checks that the native modules load from the unpacked app. (Builder's call.)

## Milestones (each ends with a review stop)

7a. **Spike (throwaway).**

- A packaged Windows build runs Corestore, Autobase, Hyperswarm and blind-pairing in a utility process.
- Two instances (two profiles) pair with a code and sync one entry.
- In a test with direct streams (no network), check the indexer setup that lets a device be removed
  while it is gone for good, and record the choice and why in this document.
- Pass: go on to 7b. Fail: write down why and stop for the author.

7b. **Build.** Sync process and protocol, base and apply rules, pairing, main wiring, sync slice and Devices
panel, profile, packaging, tests, README section. Then the walkthrough page `learn/m7-sync.html`, backed up
to `pet-projects/local-ai-desktop-learn/` in the author's private notes repo, committed and pushed there.

## Left to the builder

- Exact Hyperbee key encoding.
- How the code looks (the invite's z32 text, maybe split into groups).
- The device name (the OS hostname, editable later).
- The UI layout, within the app's existing style.
- How the sync process waits for its first connection.
