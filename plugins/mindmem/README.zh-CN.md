<p align="center">
  <img src="assets/icon.png" width="160" height="160" alt="MindMem 记忆关联龙娘">
</p>

# MindMem 编程助手插件

Claude Code 和 Codex 的提交钩子支持中英文任务提示和本次停用记忆。Cursor 在会话开始时加载最近记录，不能按后续问题过滤这批内容。见[各客户端的独立结果](https://github.com/xu91102/dsh-mindmem/blob/617ca1616ac2345b75b658ff43a647e2d448a20a/research/v3/README.zh-CN.md)。

[English](README.md) · **简体中文** · [Apache 2.0](LICENSE)

在一个会话里保存项目约定，新会话可以继续用。此目录包含完整的 Claude Code、Codex 和 Cursor 插件。三个客户端各自读取清单，共用 TypeScript 排序代码，默认各自保存本地记录。需要客户端能在 PATH 找到 Node.js 22.19 及以上的 22.x 或 24 及以上版本，使用内置 TypeScript 和 SQLite。默认模式无需安装 npm 依赖、Python、向量模型或 API Key。

<a id="terminal"></a>
## 终端初始化与诊断

Windows、macOS 和 Linux 均支持 Node.js 22.19 及以上的 22.x 版本，或 Node.js 24 及以上版本。使用 MCP 的编辑器可以[直接配置服务](#mcp)。需要全局 CLI 时，在第一个项目目录执行以下命令。

```sh
npm install -g mindmem-agent-plugin@0.3.0
mindmem init --local
mindmem doctor --offline
```

若已有 `~/.mindmem/config.json`，在新项目使用 `mindmem add` 即可，无需再次初始化。配置文件在 POSIX 系统上使用 `0600` 权限，Windows 使用当前用户的目录访问权限。也可直接用 `npx -y mindmem-agent-plugin@0.3.0 doctor --offline` 检查内置 Hook，省去全局安装。要自动注入上下文，还需[单独注册原生 Hook](#hooks)。

**离线安装。** 从 [v0.3.0 发布页](https://github.com/xu91102/dsh-mindmem/releases/tag/v0.3.0) 下载 `mindmem-agent-plugin-0.3.0.tgz` 和 `SHA256SUMS`，核对压缩包的校验值后在下载目录执行 `npm install -g --offline ./mindmem-agent-plugin-0.3.0.tgz`。

**从源码或独立压缩包运行（可选）。** 在 macOS 或 Linux 上，从仓库根目录执行第一行。如果使用[独立发布包](https://github.com/xu91102/dsh-mindmem/releases)，解压 `mindmem-v0.3.0.tar.gz` 后，在解压目录的上一级把第一行换成 `export PATH="$PWD/mindmem:$PATH"`。PATH 仅在当前终端生效。第二行切换到客户端实际打开的项目目录。

```sh
export PATH="$PWD/plugins/mindmem:$PATH"
cd /path/to/your/project
mindmem init          # 初始化第一个项目（可选 --all / --shared / --archive）
# 在其他项目目录中执行 mindmem add
mindmem doctor        # 检查 SQLite、Hook、对话模型与向量端点
mindmem audit         # 审查活跃/归档笔记与 staleFiles 过期文件
mindmem export --pinned
```

- 直接回车或使用 `mindmem init --local` 启用纯本地模式；在新项目中运行 `mindmem add`（或加 `--all` / `--shared` / `--archive`）即可扩展配置，无需手改 JSON。
- `mindmem doctor` 检查 Node.js、SQLite、三端 Hook 以及配置好的对话/向量端点（非 `--offline` 时向已配置端点发送一条最小探测请求）。
- `mindmem audit [--json] [--client ...]` 列出当前项目规则与 `staleFiles` 警示；`mindmem export [--format md|json] [--pinned]` 导出经过过滤的规则快照用于团队审阅。

**故障排查。** 运行 `mindmem doctor --offline` 可在不连接模型的情况下检查安装。Hook 和 MCP 将操作名与错误类别写入标准错误流。遇到 `ENOENT` 先检查路径，`EACCES`、`UNSAFE_FILE` 检查权限和文件归属，`INVALID_DATA` 检查编码或 JSON。显式配置无效时，本次请求会停用自动记忆。可选向量服务或缓存不可用时，核对项目暂停状态和记录版本后仍可使用本地召回。

文件引用或修复记录损坏时，自动召回会跳过该条。用 `mindmem audit --json` 查看 `unverified` 标记，仍可手动查看或删除记录。数据库无法读取时，审计和导出会报错退出。

<a id="mcp"></a>
## 零依赖 MCP 服务端（`mindmem mcp`）

**[一键配置 Cursor](https://cursor.com/install-mcp?name=mindmem&config=eyJjb21tYW5kIjoibnB4IiwiYXJncyI6WyIteSIsIm1pbmRtZW0tYWdlbnQtcGx1Z2luQDAuMy4wIiwibWNwIl19)**。确认前请核对启动命令 `npx -y mindmem-agent-plugin@0.3.0 mcp` 与版本。首次运行会下载包，编辑器需能在 PATH 中找到 `node` 和 `npx`。

**Windsurf 或手动配置。** 在 Cascade 的 MCP 设置中打开原始配置文件（`~/.codeium/windsurf/mcp_config.json`）。以下配置也适用于 Cursor 的 `~/.cursor/mcp.json`。若已有其他服务，只把 `mindmem` 这一项合并到现有的 `mcpServers` 内，保存并刷新服务列表。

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

如果 Windows 客户端无法直接启动 `npx`，请改用 `"command": "cmd"` 和 `"args": ["/c", "npx", "-y", "mindmem-agent-plugin@0.3.0", "mcp"]`。若已全局安装 CLI 且编辑器能从 PATH 找到它，也可用 `"command": "mindmem"` 和 `"args": ["mcp"]`。

**验证连接。** 让助手调用 `mindmem_status`，将项目绝对路径传给 `cwd`。新库应返回 `MindMem active (shared). 0 notes.`。服务由客户端启动，直接在终端运行启动命令时会等待标准输入中的 MCP 消息。

[Zed](https://zed.dev/docs/ai/mcp#as-custom-servers) 在设置中使用 `context_servers`。

```json
{
  "context_servers": {
    "mindmem": { "command": "npx", "args": ["-y", "mindmem-agent-plugin@0.3.0", "mcp"] }
  }
}
```

显式指定 `--client` 会覆盖共享配置。它与 `--shared` 互斥。请只给可信客户端启用 MCP，工具可在传入的项目目录内保存和删除笔记。

提供 `mindmem_recall`、`mindmem_remember`、`mindmem_forget`、`mindmem_list`、`mindmem_show`、`mindmem_status` 和需要显式配置的 `mindmem_learn`，默认写入 `~/.mindmem/shared.sqlite`（传 `--client cursor|claude|codex` 可指定独立库）。

<a id="project-state"></a>
### 跨客户端状态与任务反馈

使用当前仓库里的 `node /绝对路径/dsh-mindmem/plugins/mindmem/mindmem mcp` 或从该目录打包安装。上方固定的 npm `0.3.0` 尚不支持这一功能。先在项目目录执行 `mindmem init` 选择对话模型，或在已有的私有配置 `~/.mindmem/config.json` 中启用以下设置。将示例路径和模型换成自己的值，保留现有项目授权范围，不要写入密钥。

```json
{
  "root": "/absolute/path/to/project",
  "endpoint": "http://127.0.0.1:11434/v1",
  "model": "your-chat-model",
  "projectState": true,
  "sharedStore": true
}
```

- `projectState` 默认关闭，要求对话模型，不能与 Python 修复配置并用。开启后，Claude Code 和 Codex 在提交提示时让模型选择状态、提取原文、识别更正和整理关联，在有效的 `Stop` 事件后写入。助手回复留在本地。Cursor 原生 Hook 仍在会话开始加载近期记录，可用 MCP 按任务检索。
- MCP 客户端在任务前调用 `mindmem_recall` 并传入 `cwd`、`query`。模型按十类工程状态选择一组相关来源（`S`）或单条笔记（`V`）。返回的是有来源的笔记及版本标识 `revision`。缺失、更改或超出预算的来源不能作为完整关联组返回。此调用不写入事实或反馈。
- 任务结束后，可调用 `mindmem_learn`，传入 `cwd` 和用户授权的原话 `prompt`。只有实际复用了某条记录时才附上 `report`，其中 `key`、`revision` 来自本次召回，`outcome` 为 `success` 或 `failure`，`evidence` 为实际输出片段。首次任务可以省略这两个标识，结果仅能关联到同次新学到的规则。没有证据时省略整个 `report`。模型需逐字引用证据，不能自行决定执行成败。

**数据范围。** 启用后，配置的模型会收到查询或用户原话、候选笔记、状态、相关文件名及主动提供的证据。请仅使用可信端点。辅助表 `note_state` 保存维度、来源版本、最近一次客户端报告的结果和证据片段摘要值，不保存输出原文。反馈只供后续模型判断适用性，无法替代 DSH 会话回放或执行验证。停用开关可恢复原有行为，笔记保留。要跨端共用，需使用同一项目路径和同一数据库。同库的并发写入可能使正在处理的 MCP 请求失效，此时应重新召回再试。

<a id="hooks"></a>
## 从本地仓库安装

在包含市场文件的分支上，进入**仓库根目录**，只执行对应客户端的命令。安装会更新该客户端的配置。如果提示审核钩子，先查看脚本再按客户端要求授权。安装后重新加载插件或重启客户端。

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

**Cursor**　在允许本地插件的客户端，把完整的 `plugins/mindmem` 目录复制到 `~/.cursor/plugins/local/mindmem`，保留隐藏的清单目录，然后重启编辑器。团队分发可使用仓库的 `.cursor-plugin/marketplace.json`。组织策略可能限制安装。

Claude Code 使用 `.claude-plugin/marketplace.json`。Codex 的 `.agents/plugins/marketplace.json` 和兼容入口 `.codex-plugin/marketplace.json` 指向同一插件，只需安装一次。参考 [Codex 协议](https://developers.openai.com/codex/plugins/build)、[Claude Code 清单](https://code.claude.com/docs/en/plugins-reference)和 [Cursor 插件说明](https://cursor.com/docs/plugins/building)。

## 使用

在**聊天输入框**中逐行发送。先用 `mindmem status` 检查钩子是否生效。管理消息由本地钩子处理并显示结果。部分客户端会提示已拦截本次提交，看到 `Saved build` 等确认信息即代表保存成功。若模型直接回答了管理指令，请检查插件加载、钩子信任和 Node.js 版本。

```text
mindmem set check Cobalt 发布前执行 pnpm verify
mindmem set route Atlas 通过 Cobalt 发布
mindmem search Atlas
```

在同一客户端、同一目录新建会话，问“Atlas 发布前怎么验证？”，检查回复是否沿用了 Cobalt 的约定。

| 消息 | 作用 |
|---|---|
| `mindmem set KEY TEXT` 或 `mindmem remember KEY TEXT` | 立即保存，同名覆盖。键名最多 64 个字母、汉字、数字、点、下划线或连字符。原文最多 1,200 个 UTF-8 字节。 |
| `mindmem search TEXT` | 检索最多 20 条直接或关联匹配。 |
| `mindmem list` 或 `mindmem show KEY` | 查看近期记录或指定原文，长列表有长度限制。 |
| `mindmem pin KEY` 和 `mindmem unpin KEY` | 固定或取消固定笔记，保护关键约定不受 90 天过期与 96 条上限淘汰影响。 |
| `mindmem forget KEY` | 删除对应的键，暂停时也能使用。 |
| `mindmem pause` 和 `mindmem resume` | 暂停或恢复本项目的自动召回、查看和新增写入。 |
| `mindmem status` | 查看是否开启以及当前有效记录条数。 |

### 助手能看到什么

- Claude Code 和 Codex 默认在 `UserPromptSubmit` 使用支持英文词干还原的词法检索和相邻、关联记录补检候选，宿主模型判断适用性。
- <a id="universal-memory-mode"></a>**通用记忆模式与可选 `/v1/embeddings`（无需 Python）：** 通过 `mindmem init` 创建 `~/.mindmem/config.json`（或指定 `MINDMEM_CONFIG`）。可配置 OpenAI 兼容对话 `endpoint` + `model` 启用模型筛选、跨两句原文（`quotes`）自动提取与 `staleFiles` 检测；也可单独或同时配置 `"embedding": { "endpoint": "http://127.0.0.1:11434/v1", "model": "nomic-embed-text" }`（可选 `apiKeyEnv`）开启零三方依赖的向量缓存（`note_vectors` SQLite BLOB）与跨语言混合召回，离线时自动回退词法排序。切换嵌入服务地址或模型后，系统会按需重新生成向量。可选 `sharedStore: true` 与冷归档 `archive: true`。
- 使用[私有 Python 修复配置](../../docs/repair.zh-CN.md)时，插件才按需动态加载 `repair-loop.ts` 在 `Stop` 阶段运行回归检查与失败诊断，不影响常规记忆主路径。安装或升级后须复核两个钩子。
- Claude Code 和 Codex 识别到“不要保存”时取消待写入内容，仍允许本地只读召回。识别到“不要使用记忆”时也跳过召回。显式指定的 `apiKeyEnv` 缺失或为空时，不向模型发送请求。
- Cursor 在 `sessionStart` 阶段载入最近最多 5 条记录。`beforeSubmitPrompt` 处理本地命令，不能把检索结果追加到这次提问里。更早的记录可以手动搜索。多根工作区跳过召回。
- 两个客户端可在目标修复配置中用 `learnFrom` 单向授权同一客户端下的来源项目。模型可引用当前执行事件和成败记录给出建议，单条证据只支持提出待验证的问题。[数据范围和撤回](../../docs/repair.zh-CN.md#借用另一个项目的经验)。
- 笔记上下文最多 5 条完整记录、合计 3,200 个 UTF-8 字节。原话标记为不可信数据，不能作为操作授权。

### 数据与限制

配置向量服务后，每次语义检索可能会发送当前查询和最多 16 条尚未缓存的笔记。拒绝保存的请求只在本地检索，不请求向量服务，也不写入向量缓存。等待响应期间若暂停记忆、修改或删除笔记，本次检索将排除失效结果。

默认仅保存手动管理消息，钩子不发起网络请求。启用通用记忆模式后会向配置的 `endpoint` 发送符合条件的输入和候选笔记，并在 `note_refs` 中记录关联工作区文件摘要（最多 6 个文件、各不超过 256 KiB）以在文件改动后标出 `staleFiles`。启用修复配置还会读取目标 `.py` 文件并在副本上执行回归。请勿保存秘密，客户端也可能记录钩子输出。

通用模式由模型判断相关性和长期价值。启用归档后，候选中最多包含 8 条经过排序的归档记录。模型更正旧规则须返回 `decision: "update"`、实际见过的自动笔记键和逐字证据，提交时还会核对版本。模型只能建议删除，由用户确认。提交提示词时，插件为其中点名的项目文件和根目录常见配置文件记录快照，把相对路径作为 `observedFiles` 提供给模型。模型用 `remember.filePaths` 选择相关文件，空数组表示都不关联，省略时保留已观察到的根目录配置文件。

默认情况下三个客户端在 `~/.mindmem/` 下各自使用独立的明文 SQLite 文件（设置 `sharedStore: true` 或 `MINDMEM_SHARED_STORE=1` 可共享 `~/.mindmem/shared.sqlite`），按宿主提供的规范化目录隔离。每个目录保留最多 96 条活跃笔记（开启 `archive: true` 后，未过期被淘汰条目会转入 `archived_notes` 最多 512 条，与活跃笔记一起参与本地检索和召回排序）；使用 `mindmem pin KEY` 固定的笔记不受 90 天过期与容量淘汰影响，未固定笔记超过 90 天不再召回，后续写入时清理。`mindmem forget KEY` 会同时清理活跃表与归档表，遗忘不会清除之前的对话及备份。可在客户端禁用或卸载插件，数据库仍会保留。

启用共享后，多个客户端在本机共用已提交的笔记和项目暂停状态。原有私有库保持独立，待写入内容只能由发起它的客户端会话提交。这些客户端不读 DSH 日志，也无法从宿主历史回查原文。DSH 评测成绩不适用于这些适配器。

独立插件的英文词干提取器 [porter.ts](https://github.com/xu91102/dsh-mindmem/blob/v0.3.0/plugins/mindmem/porter.ts) 改编自 Titus Wormer 的 `stemmer@2.0.1`，文件内保留 MIT 许可。
