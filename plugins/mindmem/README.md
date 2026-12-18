<p align="center">
  <img src="assets/icon.png" width="160" height="160" alt="MindMem dragon linking memories">
</p>

# MindMem for coding agents

Claude Code and Codex recognize English and Chinese task cues and explicit per-request memory opt-outs. Cursor loads recent notes at session start before the task is available. See [individual client results](https://github.com/xu91102/dsh-mindmem/blob/617ca1616ac2345b75b658ff43a647e2d448a20a/research/v3/README.md).

**English** · [简体中文](README.zh-CN.md) · [Apache 2.0](LICENSE)

Save a project decision once and recall it in a fresh session. This folder is the complete plugin. Claude Code, Codex and Cursor read their own manifests, use a shared TypeScript ranker and keep separate local records by default. These adapters run on Node.js 22.19+ (22.x) or 24+ with built-in TypeScript and SQLite. Ensure `node` is on the client's PATH. Default mode needs no package install, Python, embedding download or API key.

<a id="terminal"></a>
## Terminal setup and diagnostics

Use Node.js 22.19+ on the 22.x line or Node.js 24+ on Windows, macOS or Linux. For an editor that uses MCP, [configure the server directly](#mcp). For a global CLI, run these commands in your first project.

```sh
npm install -g mindmem-agent-plugin@0.3.0
mindmem init --local
mindmem doctor --offline
```

If `~/.mindmem/config.json` already exists, use `mindmem add` in the new project instead of initializing again. The file uses mode `0600` on POSIX and the current user’s directory permissions on Windows. Run `npx -y mindmem-agent-plugin@0.3.0 doctor --offline` to check the bundled hooks without installing globally. [Register native hooks](#hooks) separately for automatic context.

**Offline alternative.** Download `mindmem-agent-plugin-0.3.0.tgz` and `SHA256SUMS` from the [v0.3.0 release](https://github.com/xu91102/dsh-mindmem/releases/tag/v0.3.0). Verify the archive against its checksum, then use `npm install -g --offline ./mindmem-agent-plugin-0.3.0.tgz` in the download directory.

**From a checkout or standalone archive (optional).** On macOS or Linux, run the first line from the repository root. For the standalone [release archive](https://github.com/xu91102/dsh-mindmem/releases), extract `mindmem-v0.3.0.tar.gz` and use `export PATH="$PWD/mindmem:$PATH"` from its parent directory instead. The PATH change lasts for the current shell. Use the project directory where your client will run.

```sh
export PATH="$PWD/plugins/mindmem:$PATH"
cd /path/to/your/project
mindmem init          # First project (add --all, --shared, or --archive as needed)
# Run mindmem add from each additional project
mindmem doctor        # Verify SQLite, hooks, model, and embedding endpoints
mindmem audit         # Review saved notes, pinned state, and staleFiles
mindmem export --pinned
```

- Press Enter for local use or run `mindmem init --local` to skip the prompt. Pass `--all`, `--shared`, or `--archive` to `init` or run `mindmem add` inside additional repositories to expand your config without manual JSON editing.
- `mindmem doctor` checks Node.js, SQLite, the active configuration, each bundled hook in a disposable home, and any configured chat or embedding endpoint (sending one synthetic probe per configured endpoint; use `mindmem doctor --offline` to skip network requests).
- `mindmem audit [--json] [--client ...]` inspects saved active and archived rules with `staleFiles` flags, while `mindmem export [--format md|json] [--pinned]` exports non-sensitive active rules for human review.

**Troubleshooting.** Run `mindmem doctor --offline` to check the installation without contacting a model. Hook and MCP diagnostics go to stderr with the operation and a short category. Check the configured path for `ENOENT`, permissions for `EACCES` or `UNSAFE_FILE`, and encoding or JSON for `INVALID_DATA`. A broken explicit configuration blocks automatic memory access for that request. Optional embedding failures still allow local retrieval after checking pause state and note revisions.

If stored file references or a checked repair cannot be decoded, automatic recall skips the record. Use `mindmem audit --json` to find the `unverified` flag. You can still inspect or remove the note manually. An unreadable database causes audit and export to exit with an error.

<a id="mcp"></a>
## Zero-dependency MCP server (`mindmem mcp`)

**[Install in Cursor](https://cursor.com/install-mcp?name=mindmem&config=eyJjb21tYW5kIjoibnB4IiwiYXJncyI6WyIteSIsIm1pbmRtZW0tYWdlbnQtcGx1Z2luQDAuMy4wIiwibWNwIl19)** opens a confirmation for `npx -y mindmem-agent-plugin@0.3.0 mcp`. Check the command and version before you approve. The first run downloads the package. The editor must be able to find `node` and `npx` on its PATH.

**Windsurf and manual setup.** In Cascade, open the MCP settings and edit the raw configuration (`~/.codeium/windsurf/mcp_config.json`). The same block works in Cursor’s `~/.cursor/mcp.json`. If you have other servers, merge only the `mindmem` entry into the existing `mcpServers` object. Save and reload the server list.

```json
{
  "mcpServers": {
    "mindmem": {
      "command": "npx",
      "args": ["-y", "mindmem-agent-plugin@0.3.0", "mcp"]
    }
  }
}
```

If the client cannot launch `npx` directly on Windows, use `"command": "cmd"` and `"args": ["/c", "npx", "-y", "mindmem-agent-plugin@0.3.0", "mcp"]`. With a global CLI on your PATH you can instead use `"command": "mindmem"` and `"args": ["mcp"]`.

**Verify the connection.** Ask the assistant to run `mindmem_status` with your project’s absolute path as `cwd`. A new store reports `MindMem active (shared). 0 notes.` The client starts the server. Running the same command in a shell waits for MCP messages on stdin.

[Zed](https://zed.dev/docs/ai/mcp#as-custom-servers) uses `context_servers` in its settings.

```json
{
  "context_servers": {
    "mindmem": { "command": "npx", "args": ["-y", "mindmem-agent-plugin@0.3.0", "mcp"] }
  }
}
```

An explicit `--client` takes precedence over sharing preferences. Use it on its own without `--shared`. Connect only trusted clients. MCP tools can save and delete notes for the supplied project directory.

The server exposes `mindmem_recall`, `mindmem_remember`, `mindmem_forget`, `mindmem_list`, `mindmem_show`, `mindmem_status` and the opt-in `mindmem_learn`. By default `mindmem mcp` reads and writes `~/.mindmem/shared.sqlite` (pass `--client cursor|claude|codex` to target an isolated store).

<a id="project-state"></a>
### Shared state and task feedback

Use `node /absolute/path/to/dsh-mindmem/plugins/mindmem/mindmem mcp` from the current checkout or install a tarball built from that directory. The pinned npm release `0.3.0` above predates this feature. Choose a chat model in `mindmem init` from your project, or update your private `~/.mindmem/config.json`. Replace the sample path and model, preserve your existing project scope and keep credentials out of the file.

```json
{
  "root": "/absolute/path/to/project",
  "endpoint": "http://127.0.0.1:11434/v1",
  "model": "your-chat-model",
  "projectState": true,
  "sharedStore": true
}
```

- `projectState` defaults to off. It requires a chat model and a profile without Python repair settings. Claude Code and Codex request selection, verbatim extraction, corrections and consolidation on prompt submission. They commit on a valid `Stop` event. Assistant replies stay local. Cursor's native hook still loads recent notes at session start. Use MCP for task-specific selection.
- Before a task, call `mindmem_recall` with `cwd` and `query`. The model chooses linked groups across ten engineering dimensions (`S`) or individual notes (`V`). The response includes the source notes and their `revision` identifiers. A group with missing, changed or oversized sources cannot be returned as a complete group. Recall cannot write facts or feedback.
- After a task, call `mindmem_learn` with `cwd` and the authorized verbatim user `prompt`. For a rule you actually reused, include a `report` with the returned `key` and `revision`, an `outcome` of `success` or `failure` and an exact output excerpt in `evidence`. For a first attempt, omit both identifiers to bind the report only to a newly learned rule in that call. Omit the entire report without evidence. The model must cite the evidence verbatim and cannot assign the outcome.

**Data scope.** The configured model receives the query or prompt, candidate notes, state, relevant file names and any evidence supplied. Only enable this for trusted endpoints. The auxiliary `note_state` table keeps dimensions, source revisions, the last host-reported outcome and an excerpt digest. It excludes raw output. Host reports inform future selection. Only DSH can independently replay its sessions and check execution events. Disable the option to restore previous behavior and retain notes. For cross-client reuse, use the same project path and database. A concurrent write in the same database can invalidate an in-flight MCP request. Recall again before retrying.

<a id="hooks"></a>
## Install from a checkout

Run the command pair for your client from the **repository root**, in a checkout that contains the marketplace files. Review the hooks and approve them in the host if prompted. Local registration changes that client's settings. Restart or reload the client after installation.

**Claude Code**

```sh
claude plugin marketplace add ./
claude plugin install mindmem@mindmem-plugins
```

**Codex**

```sh
codex plugin marketplace add .
codex plugin add mindmem@mindmem-plugins
```

**Cursor** · Copy the entire `plugins/mindmem` folder, including hidden manifest directories, into `~/.cursor/plugins/local/mindmem` on clients that allow local plugins. Restart the editor. For managed distribution, the repository includes `.cursor-plugin/marketplace.json`. Organization policy may limit installation.

Claude Code discovers `.claude-plugin/marketplace.json`. The current Codex catalog at `.agents/plugins/marketplace.json` and the compatibility entry at `.codex-plugin/marketplace.json` point to the same plugin. Install it only once. See the [Codex plugin guide](https://developers.openai.com/codex/plugins/build), [Claude Code manifests](https://code.claude.com/docs/en/plugins-reference) and [Cursor plugin reference](https://cursor.com/docs/plugins/building).

## Use it

Send each command as a separate, single-line **chat message**. Start with `mindmem status` to verify the hook is active. An active hook consumes management messages locally and displays the result. Some clients display this as a blocked prompt. A confirmation such as `Saved build` means the local write succeeded. If the command reaches a model instead, check plugin installation, hook trust and the Node.js version.

```text
mindmem set check Cobalt requires pnpm verify
mindmem set route Atlas ships through Cobalt
mindmem search Atlas
```

Start a new session in the same client and directory. Ask “How do I verify Atlas?” Check that the answer uses the Cobalt rule before relying on it.

| Message | Behavior |
|---|---|
| `mindmem set KEY TEXT` or `mindmem remember KEY TEXT` | Save a note or replace the same key immediately. Keys allow up to 64 letters, digits, dots, underscores or hyphens. A note fits in 1,200 UTF-8 bytes. |
| `mindmem search TEXT` | Return up to 20 direct and linked matches. |
| `mindmem list` or `mindmem show KEY` | Inspect recent notes or one exact record. Long results are capped. |
| `mindmem pin KEY` and `mindmem unpin KEY` | Protect or unprotect a note from 90-day expiry and 96-note eviction. |
| `mindmem forget KEY` | Remove a key, even when paused. |
| `mindmem pause` and `mindmem resume` | Suspend and restore automatic recall, inspection and new writes in this project. |
| `mindmem status` | Show whether memory is active and the number of usable notes. |

### What the assistant can see

- By default Claude Code and Codex use English-stemmed lexical search at `UserPromptSubmit` and expand to adjacent and linked notes. The host model decides applicability.
- <a id="universal-memory-mode"></a>**Universal memory mode & optional `/v1/embeddings` (no Python required):** Create `~/.mindmem/config.json` via `mindmem init` (or `MINDMEM_CONFIG`). Configure an OpenAI-compatible chat `endpoint` + `model` for language-agnostic model selection, single- or dual-span (`quotes`) auto-extraction, and `staleFiles` checks; and/or add `"embedding": { "endpoint": "http://127.0.0.1:11434/v1", "model": "nomic-embed-text" }` (optional `apiKeyEnv`) to enable zero-dependency semantic vector caching (`note_vectors` SQLite BLOBs) and cross-language hybrid recall with graceful lexical fallback when offline. Switching the embedding endpoint or model refreshes cached vectors on demand. Optional `sharedStore: true` shares `~/.mindmem/shared.sqlite`, and `archive: true` preserves evicted notes in `archived_notes`.
- When Claude Code or Codex recognizes a request to skip saving, it still allows local read-only recall and cancels the pending write. An explicit refusal of memory use also suppresses recall. If a configured `apiKeyEnv` is empty or missing, the hook sends no model request.
- With a [private Python repair profile](../../docs/repair.md), a configured model dynamically loads `repair-loop.ts` to diagnose checked edits and propose corrections at `Stop`. Non-repair users keep Python repair code unloaded from the recall/learning path. Review both hooks, including after updates.
- Cursor loads up to five recent notes at `sessionStart`. `beforeSubmitPrompt` handles local commands. Its prompt hook cannot attach search results as extra context. Use `mindmem search` for older notes. Workspaces with multiple roots are skipped.
- Claude Code and Codex support [one-way sources](../../docs/repair.md#using-experience-from-another-project) via `learnFrom` in the target repair profile. The model must cite a current event. A single past case supports a question only.
- Note context fits up to five whole notes in 3,200 UTF-8 bytes. It marks text as untrusted. A note never grants permission to act.

### Data and limits

With an embedding endpoint configured, semantic search may send the query and up to 16 uncached notes to that endpoint. Requests that decline saving stay local and skip vector cache writes. A pause, edit or deletion during the request invalidates affected results.

In universal mode, the model decides relevance and retention. Candidate notes include up to eight ranked archive entries when enabled. The model can correct a previously learned rule only with `decision: "update"`, an offered key, verbatim evidence and an unchanged revision at Stop. It can suggest deletion for confirmation. The hook snapshots project files named in the prompt and known root manifests at submission. It sends their relative paths as `observedFiles`. The model selects dependencies with `remember.filePaths`. An empty list skips them. If omitted, observed root manifests are retained.

The default mode saves only explicit management messages and makes no network requests. Universal memory mode sends eligible prompts and candidate notes to the configured model `endpoint`, and hashes referenced workspace files (max 6 files, 256 KiB each) in `note_refs` to flag `staleFiles` when files change. The optional repair profile additionally runs the target Python regression on a copy. Never store secrets. A client can log hook output.

By default each client uses a separate plaintext SQLite file under `~/.mindmem/` (`sharedStore: true` or `MINDMEM_SHARED_STORE=1` shares `~/.mindmem/shared.sqlite`). Records are keyed by the canonical directory supplied by the host. Each directory keeps up to 96 active notes (with `archive: true`, non-expired evicted notes spill to `archived_notes`, up to 512 entries, ranked alongside active notes in local search and recall). Pinned notes (`mindmem pin KEY`) are exempt from 90-day expiry and capacity eviction; unpinned notes drop out of recall after 90 days and are removed on a later write. Forgetting removes a key from both active and archived tables and leaves previous conversations and backups intact. Disable or uninstall the plugin in the client to stop loading hooks. Local databases remain.

Sharing uses the same local file for committed notes and project pause state. It leaves existing private files in place. Only the originating client session can complete a pending write. These adapters cannot access DSH logs or recheck original transcript events. The DSH study does not measure the client adapters.

The standalone English stemmer in [porter.ts](https://github.com/xu91102/dsh-mindmem/blob/v0.3.0/plugins/mindmem/porter.ts) is adapted from `stemmer@2.0.1` by Titus Wormer under the MIT license included in the file.
