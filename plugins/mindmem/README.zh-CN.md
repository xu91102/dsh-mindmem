<p align="center">
  <img src="assets/icon.png" width="160" height="160" alt="MindMem 记忆关联龙娘">
</p>

# MindMem 编程助手插件

Claude Code 和 Codex 的提交钩子支持中英文任务提示和本次停用记忆。Cursor 在会话开始时加载最近记录，不能按后续问题过滤这批内容。见[各客户端的独立结果](https://github.com/xu91102/dsh-mindmem/blob/617ca1616ac2345b75b658ff43a647e2d448a20a/research/v3/README.zh-CN.md)。

[English](README.md) · **简体中文** · [Apache 2.0](LICENSE)

在一个会话里保存项目约定，新会话可以继续用。此目录包含完整的 Claude Code、Codex 和 Cursor 插件。三个客户端各自读取清单，共用 TypeScript 排序代码，各自保存本地记录。需要客户端能在 PATH 找到 Node.js 22.19 及以上的 22.x 或 24 及以上版本，使用内置 TypeScript 和 SQLite。默认模式无需安装 npm 依赖、Python、向量模型或 API Key。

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

- Claude Code 和 Codex 默认在 `UserPromptSubmit` 通过词法搜索和相邻、关联记录补检候选，宿主模型判断适用性。使用[私有学习配置](../../docs/repair.zh-CN.md)后，由配置的模型筛选记录、提出原文写入建议，并在 `Stop` 阶段诊断已检查的修改。安装或升级后须复核两个钩子。
- Cursor 在 `sessionStart` 阶段载入最近最多 5 条记录。`beforeSubmitPrompt` 处理本地命令，不能把检索结果追加到这次提问里。更早的记录可以手动搜索。多根工作区跳过召回。
- 两个客户端可在目标配置中用 `learnFrom` 单向授权同一客户端下的来源项目。模型可引用当前执行事件和成败记录给出建议，单条证据只支持提出待验证的问题。[数据范围和撤回](../../docs/repair.zh-CN.md#借用另一个项目的经验)。
- 笔记上下文最多 5 条完整记录、合计 3,200 个 UTF-8 字节。原话标记为不可信数据，不能作为操作授权。

### 数据与限制

默认仅保存手动管理消息，钩子不发起网络请求。启用检查后会读取目标文件，配置链接时还会读取已授权的来源配置和文件，在副本上执行已批准的回归，并向本机模型服务发送符合条件的输入、候选笔记、指定源码窗口、补丁和观测。服务可能转发数据。请勿保存秘密，客户端也可能记录钩子输出。

三个客户端在 `~/.mindmem/` 下各用一个明文 SQLite 文件，按宿主提供的规范化目录隔离。每个目录最多 96 条；使用 `mindmem pin KEY` 固定的笔记不受 90 天过期与容量淘汰影响，未固定笔记超过 90 天不再召回，后续写入时清理。遗忘不会清除之前的对话及备份。可在客户端禁用或卸载插件，数据库仍会保留。

这些客户端不读 DSH 日志，不从宿主历史回查原文，也不跨客户端同步笔记。DSH 评测成绩不适用于这些适配器。
