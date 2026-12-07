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

### Storage and privacy

- The base is encrypted (`encryptionKey`), stored under `userData/sync` (RocksDB).
- The encryption key is kept in `userData/sync`, encrypted with Electron `safeStorage` where the OS offers it
  (Keychain, DPAPI, libsecret). (Builder's call.)
- Data in transit is encrypted by Hyperswarm (Noise).
- The DHT and peers see the device's IP address and the topic hash, not chat contents. The README says so.

### Demo profile

`LOCAL_AI_PROFILE=b` gives a second instance its own data folder (`userData` with a `-b` suffix), so two
instances run side by side on one computer. Every other path is unchanged.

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
