<p align="center">
  <img src="assets/icon.png" width="160" height="160" alt="MindMem 记忆关联龙娘">
</p>

# MindMem 编程助手插件

Claude Code 和 Codex 的提交钩子支持中英文任务提示和本次停用记忆。Cursor 在会话开始时加载最近记录，不能按后续问题过滤这批内容。见[各客户端的独立结果](https://github.com/xu91102/dsh-mindmem/blob/617ca1616ac2345b75b658ff43a647e2d448a20a/research/v3/README.zh-CN.md)。

[English](README.md) · **简体中文** · [Apache 2.0](LICENSE)

在一个会话里保存项目约定，新会话可以继续用。此目录包含完整的 Claude Code、Codex 和 Cursor 插件。三个客户端各自读取清单，共用 TypeScript 排序代码，默认各自保存本地记录。需要客户端能在 PATH 找到 Node.js 22.19 及以上的 22.x 或 24 及以上版本，使用内置 TypeScript 和 SQLite。默认模式无需安装 npm 依赖、Python、向量模型或 API Key。

<a id="terminal"></a>
## 终端初始化与诊断

在 macOS 或 Linux 上，从仓库根目录执行第一行。如果使用[独立发布包](https://github.com/xu91102/dsh-mindmem/releases)，解压 `mindmem-v0.2.0.tar.gz` 后，在解压目录的上一级把第一行换成 `export PATH="$PWD/mindmem:$PATH"`。PATH 仅在当前终端生效。第二行切换到客户端实际打开的项目目录。

```sh
export PATH="$PWD/plugins/mindmem:$PATH"
cd /path/to/your/project
mindmem init
mindmem doctor
```

- 直接回车即可在本地使用，也可执行 `mindmem init --local` 跳过交互。启用模型时，依次输入兼容 OpenAI 的 HTTPS 或回环 HTTP 地址、模型名和可选的环境变量名，例如 `OPENAI_API_KEY`。地址中不要带凭据或查询参数。密钥值只在客户端和终端的环境中设置。
- 初始化仅为当前目录创建权限为 `0600` 的 `~/.mindmem/config.json`，保留已有文件。多个项目共用配置时参见[通用记忆模式](#universal-memory-mode)。命令不会更改客户端安装和信任设置。
- `mindmem doctor` 检查 Node.js、SQLite、当前配置，并在临时主目录中实际运行三个客户端的内置 Hook。配置模型后还会发送一次可能计费的固定 JSON 测试请求，不含项目内容或记忆。用 `mindmem doctor --offline` 可跳过网络请求。检查失败时返回非零退出码。
- 安装后，在客户端聊天框单独发送 `mindmem status`，确认客户端确实启用了 Hook。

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
- <a id="universal-memory-mode"></a>**通用记忆模式（无需 Python）：** 创建仅自己可读写的（`chmod 600`）`~/.mindmem/config.json`（或通过 `MINDMEM_CONFIG` 指定路径），配置 OpenAI 兼容的 `endpoint`（HTTPS 或回环 HTTP）、`model`、可选 `apiKeyEnv`（环境变量名，禁止明文写密钥）以及作用域（`root`、`projects` 或 `scope: "all"`）。即可在任意语言仓库启用模型筛选、跨两句原文（`quotes`）的自动提取、基于 `note_refs` 的工作区文件变更过期检测（`staleFiles`），以及可选的 `sharedStore` 与冷归档 `archive`。
- 使用[私有 Python 修复配置](../../docs/repair.zh-CN.md)时，还会在 `Stop` 阶段运行回归检查与失败诊断。安装或升级后须复核两个钩子。
- Claude Code 和 Codex 识别到“不要保存”时取消待写入内容，仍允许本地只读召回。识别到“不要使用记忆”时也跳过召回。显式指定的 `apiKeyEnv` 缺失或为空时，不向模型发送请求。
- Cursor 在 `sessionStart` 阶段载入最近最多 5 条记录。`beforeSubmitPrompt` 处理本地命令，不能把检索结果追加到这次提问里。更早的记录可以手动搜索。多根工作区跳过召回。
- 两个客户端可在目标修复配置中用 `learnFrom` 单向授权同一客户端下的来源项目。模型可引用当前执行事件和成败记录给出建议，单条证据只支持提出待验证的问题。[数据范围和撤回](../../docs/repair.zh-CN.md#借用另一个项目的经验)。
- 笔记上下文最多 5 条完整记录、合计 3,200 个 UTF-8 字节。原话标记为不可信数据，不能作为操作授权。

### 数据与限制

默认仅保存手动管理消息，钩子不发起网络请求。启用通用记忆模式后会向配置的 `endpoint` 发送符合条件的输入和候选笔记，并在 `note_refs` 中记录关联工作区文件摘要（最多 6 个文件、各不超过 256 KiB）以在文件改动后标出 `staleFiles`。启用修复配置还会读取目标 `.py` 文件并在副本上执行回归。请勿保存秘密，客户端也可能记录钩子输出。

通用模式由模型判断相关性和长期价值。启用归档后，候选中最多包含 8 条经过排序的归档记录。模型更正旧规则须返回 `decision: "update"`、实际见过的自动笔记键和逐字证据，提交时还会核对版本。模型只能建议删除，由用户确认。提交提示词时，插件为其中点名的项目文件和根目录常见配置文件记录快照，把相对路径作为 `observedFiles` 提供给模型。模型用 `remember.filePaths` 选择相关文件，空数组表示都不关联，省略时保留已观察到的根目录配置文件。

默认情况下三个客户端在 `~/.mindmem/` 下各自使用独立的明文 SQLite 文件（设置 `sharedStore: true` 或 `MINDMEM_SHARED_STORE=1` 可共享 `~/.mindmem/shared.sqlite`），按宿主提供的规范化目录隔离。每个目录保留最多 96 条活跃笔记（开启 `archive: true` 后，未过期被淘汰条目会转入 `archived_notes` 最多 512 条，与活跃笔记一起参与本地检索和召回排序）；使用 `mindmem pin KEY` 固定的笔记不受 90 天过期与容量淘汰影响，未固定笔记超过 90 天不再召回，后续写入时清理。`mindmem forget KEY` 会同时清理活跃表与归档表，遗忘不会清除之前的对话及备份。可在客户端禁用或卸载插件，数据库仍会保留。

启用共享后，多个客户端在本机共用已提交的笔记和项目暂停状态。原有私有库保持独立，待写入内容只能由发起它的客户端会话提交。这些客户端不读 DSH 日志，也无法从宿主历史回查原文。DSH 评测成绩不适用于这些适配器。

独立插件的英文词干提取器 [porter.ts](porter.ts) 改编自 Titus Wormer 的 `stemmer@2.0.1`，文件内保留 MIT 许可。
