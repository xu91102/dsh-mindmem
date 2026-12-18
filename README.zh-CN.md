<p align="center">
  <img src="plugins/mindmem/assets/icon.png" width="160" height="160" alt="MindMem 记忆关联龙娘">
</p>

# MindMem

[![CI](https://github.com/xu91102/dsh-mindmem/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/xu91102/dsh-mindmem/actions/workflows/ci.yml) · [Releases](https://github.com/xu91102/dsh-mindmem/releases)

[English](README.md) · **简体中文**

**零三方依赖、原文可溯源的 AI 编程助手本地项目记忆插件。** 支持 Claude Code、Codex、Cursor、Windsurf、Cline、Zed 与 DeepSeek Harness。只靠 Node.js 22.19+ / 24+ 与内置 SQLite 即可保存测试命令、发布流程和排障经验，自动检测工作区关联文件变更（`staleFiles`），并支持审计、导出与可选跨语言向量召回。

[快速上手](#quick-start) · [支持的客户端](#clients) · [与 Mem0 实测对比](#comparison) · [论文与实现](#paper) · [Apache 2.0](LICENSE)

<a id="quick-start"></a>
## 快速上手

需要 Node.js 22.19 及以上的 22.x 版本，或 Node.js 24 及以上版本。本地 MCP 工具无需 API Key、Python 或 DeepSeek Harness（DSH）。每个客户端选择一种接入方式即可。

**[一键配置 Cursor](https://cursor.com/install-mcp?name=mindmem&config=eyJjb21tYW5kIjoibnB4IiwiYXJncyI6WyIteSIsIm1pbmRtZW0tYWdlbnQtcGx1Z2luQDAuMy4wIiwibWNwIl19)** · [Windsurf 和其他 MCP 客户端](plugins/mindmem/README.zh-CN.md#mcp) · [原生 Hook](plugins/mindmem/README.zh-CN.md#hooks) · [DSH](#dsh-quick-start)

Cursor 会提示确认运行 `npx -y mindmem-agent-plugin@0.3.0 mcp`。在项目目录运行下方对应的一条命令即可。Codex 按用户全局注册，Claude Code 默认仅对当前用户的当前项目生效。若工具没有出现，请重启客户端。

```sh
# Codex
codex mcp add mindmem -- npx -y mindmem-agent-plugin@0.3.0 mcp
```

```sh
# Claude Code
claude mcp add --transport stdio mindmem -- npx -y mindmem-agent-plugin@0.3.0 mcp
```

**跨会话验证。** 在临时项目中，让助手调用 `mindmem_remember`，把项目绝对路径传给 `cwd`，键名用 `mindmem-demo-030`，原文填 `Atlas uses pnpm verify`。在同一目录新开会话，让助手用相同的 `cwd` 和查询词 `Atlas` 调用 `mindmem_recall`，应能看到 `pnpm verify`。验证后用相同键名调用 `mindmem_forget` 删除示例。

**全局安装 CLI（可选）。** 在第一个项目目录执行以下命令。已有配置时，把初始化命令换成 `mindmem add`。

```sh
npm install -g mindmem-agent-plugin@0.3.0
mindmem init --local
mindmem doctor --offline
```

CLI 可检查内置 Hook。要自动注入上下文，还需单独注册 Hook。MCP 客户端默认共享本地数据库，按项目路径区分笔记。请只在可信客户端启用。[存储和配置说明](plugins/mindmem/README.zh-CN.md#terminal)

### 历史对照

**[V13 历史基准](#comparison)** · [实测结果](https://github.com/xu91102/dsh-mindmem/blob/617ca1616ac2345b75b658ff43a647e2d448a20a/research/v13/summary.json) · [证据标注](https://github.com/xu91102/dsh-mindmem/blob/617ca1616ac2345b75b658ff43a647e2d448a20a/research/v9/tasks.ts#L103-L115)

| 历史版本 | 证据召回率 ↑ | 答案准确率 ↑ | 候选噪音率 ↓ | 检索 p95 ↓ |
|---|---:|---:|---:|---:|
| MindMem V13 | 99.43% | 94.8% | 20% | 8.13 ms |
| Mem0 OSS 3.3.1 | 97.79% | 88.4% | 90% | 310.45 ms |

召回率、答案准确率和检索耗时统计了 500 道题。噪音率只统计其中 300 道合成时间与更新题，每题标注两条证据，双方都找全了 600 条。MindMem 返回的 750 条中有 150 条未被标注，Mem0 返回的 6,000 条中有 5,400 条未被标注。这些额外结果也可能有用。双方都固定返回 20 条时，总体召回率为 **97.56% 和 97.79%**。表中数据来自 V13 历史配置。[代码修复评测](#comparison)暂未显示稳定领先。

## 换个会话，接着做同一个项目

Atlas 通过 Cobalt 发布，团队把验证命令写在 Cobalt 的说明里。新会话里只提 Atlas，助手能找到那条命令吗？

| 在 DeepSeek Harness（DSH）中 | 你可以做什么 |
|---|---|
| 第一次会话 | 分别输入 `/memory set route Atlas 通过 Cobalt 发布` 和 `/memory set check Cobalt 发布前需要运行 pnpm verify`。 |
| 同一目录下的新会话 | 问「Atlas 发布前怎么验证？」助手可以沿着 Cobalt 找到第二条约定，回答「运行 `pnpm verify`」。 |
| 想核实出处 | 输入 `/memory show check`，查看原话和来源。 |
| 约定变了或需常驻 | 用 `/memory set check` 加上新内容覆盖旧值，用 `/memory pin check` 常驻防淘汰，或用 `/memory forget check` 删除。 |

记忆不能授权助手执行命令。DSH 默认按目录隔离项目，手动设置的 `global:` 偏好可跨目录使用。可选的 [`lessonLinks`](docs/dsh.zh-CN.md#在可信项目之间复用) 允许指定项目单向借用执行经验。

<a id="clients"></a>
## 选择你的客户端

| 客户端 | 召回与提取能力 | 存储与同步 | 安装与使用 |
|---|---|---|---|
| Claude Code、Codex（Hooks） | 默认支持英文 Porter 词干词法召回；可选 OpenAI 兼容对话 `endpoint`（自动学习 + 双片段 `quotes`）与可选 `/v1/embeddings` 跨语言检索，自动标出 `staleFiles`。可选 [Python 补丁验证](docs/repair.zh-CN.md)按需动态加载。 | `~/.mindmem/<client>.sqlite`（或可选 `shared.sqlite`） | [安装与 CLI 配置](plugins/mindmem/README.zh-CN.md) |
| Cursor、Windsurf、Cline、Zed（`mindmem mcp`） | 零依赖 stdio MCP 服务端（提供 `mindmem_recall`、`mindmem_remember`、`mindmem_list`、`mindmem_show`、`mindmem_forget`、`mindmem_status`），支持可选 `/v1/embeddings` 与 `staleFiles`。Cursor 另提供原生 `sessionStart` 钩子。 | `~/.mindmem/shared.sqlite`（MCP 默认共享） | [配置 MCP](plugins/mindmem/README.zh-CN.md#mcp) |
| [DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness) | 模型筛选和提取、10 个工程维度、原文核验、v5 独立向量/归档表、可选向量检索与 [Python 补丁验证](docs/repair.zh-CN.md)。 | `$DSH_HOME/storages/mindmem.sqlite` | [构建与配置](docs/dsh.zh-CN.md) |

所有端共享 `plugins/mindmem/core/` 中的统一安全策略与逐字引用核心。默认情况下原生 Hook 按客户端隔离（开启 `--shared` 或 `sharedStore: true` 共享 `~/.mindmem/shared.sqlite`；`mindmem mcp` 默认读写 `shared.sqlite` 实现多编辑器互通）。敏感信息过滤采用凭据格式与赋值检测，不会误伤 `JWT token` 或 `bearer token` 等正常开发讨论。可在项目终端运行 `mindmem doctor` 或在聊天框发送 `mindmem status` 验证启用状态。

<a id="dsh-quick-start"></a>
## 快速开始 · DSH

使用 Node.js 22.19 及以上的 22.x 版本或 24 及以上版本，在本仓库根目录运行。前两行安装依赖并构建插件，后两行需要已配置模型的 DSH CLI，会消耗模型额度。

> 如果已有自定义存储路由，请先按[配置指南](docs/dsh.zh-CN.md#configuration)合并 `mindmem` 路由。示例补丁会替换 `storage-domain` 配置。

```sh
npm ci
npm run build
dsh --profile headless --patch ./dist/mindmem.patch.yml "memory set build 本项目使用 pnpm"
dsh --profile headless --patch ./dist/mindmem.patch.yml "本项目应该用什么包管理器？"
```

第二次启动时，助手应能答出 `pnpm`。请保留完整的 `dist/`，两次使用相同的工作目录、DSH 主目录和补丁。无界面模式的管理指令省略开头的 `/`。[离线验收与命令手册](docs/dsh.zh-CN.md#quick-start)

<a id="known-limitations-and-deferred-work"></a>
### 数据存在哪里

DSH 示例配置将明文记忆保存在 `$DSH_HOME/storages/mindmem.sqlite`，每层最多 96 条（淘汰优先级为 `pinned` > `manual` > 自动提取）。使用 `/memory pin KEY` 或 `mindmem pin KEY` 固定的记忆不受 90 天过期与容量淘汰影响；未固定记忆超过 90 天不再参与召回，下次向该层写入时清理。请避免多个宿主同时写入同一主目录。其他三个客户端各自在 `~/.mindmem/` 下使用独立的 SQLite 文件。

模型服务商能看到被选中的原文。DSH 启用模型筛选时还会发送候选内容和相关状态。会话日志可能包含这些内容，删除记忆不会清除已有日志或备份。请勿保存密钥。[查看模型能看到的内容](docs/dsh.zh-CN.md#model-experience)

<a id="comparison"></a>
<a id="benchmarks"></a>
## MindMem 与 Mem0 OSS 实测对比

[16 个新项目的纠错与复用评测](https://github.com/xu91102/mindmem-benchmarks/blob/5e139a38b76746b00e3581d99f14bba36bd54fe7/research/fidelity/repair/reconsider/README.md)中，MindMem 首稿通过 71/96，两次内通过 76/96。Mem0 默认组分别为 68、75，编程组为 67、74。重做曾经解决的 36 项，首稿分别通过 36、33、32 项。重做此前没解决的 12 项，各组首稿都只通过 2 项。**未稳定领先。** 排除网关异常和截断后可比样本很少。

[评测与复现指南](https://github.com/xu91102/mindmem-benchmarks#setup) · [往期对照、迁移失败与中断记录](https://github.com/xu91102/dsh-mindmem/blob/15ebb2246182777e84ae58d27fa7aeeac490410f/README.zh-CN.md#comparison)

[PR #9 实测](https://github.com/xu91102/mindmem-benchmarks/blob/5e139a38b76746b00e3581d99f14bba36bd54fe7/research/v38/pr9.md)用 WorkBuddy DeepSeek V4.1 Flash 在 600 条中英文合成消息上对比三种配置。MindMem 开启 `autoExtract`。Mem0 OSS 3.3.1 分别使用默认配置和只保留长期信息的自定义指令。

| 指标 | MindMem 复测 | Mem0 默认 | Mem0 仅长期 |
|---|---:|---:|---:|
| 普通陈述 | 190/200 | 187/200 | 179/200 |
| 明确要求记忆 | 186/200 | 198/200 | 196/200 |
| 长期命中 | 376/400 | 385/400 | 375/400 |
| 临时写入 | 0/200 | 198/200 | 0/200 |
| 平均提取 Token | 402.23 | 7,920.45 | 7,962.59 |

MindMem 首轮长期命中 359 条，调整提示后复用原题。每题从空库开始，仅测写入与读回。Mem0 默认允许保留临时信息。Token 包含缓存输入，无法直接推算费用。详见[配对数据](https://github.com/xu91102/mindmem-benchmarks/blob/5e139a38b76746b00e3581d99f14bba36bd54fe7/research/v38/pr9.json)和[历史 V38 盲测](https://github.com/xu91102/mindmem-benchmarks/blob/5e139a38b76746b00e3581d99f14bba36bd54fe7/research/v38/README.md)。

### V13 首轮对照

在 V13 的 500 道盲测题中，MindMem **多答对 32 题**，筛选加回答的平均 Token 用量**减少约 51%**。自动提取长期信息时，Mem0 多记全 2 条。MindMem 的回答 p95 较低，但平均回答用时比 Mem0 多 124 毫秒。另测 6 道仓库代码补全选择题，MindMem 和 Mem0 都答对 5 道，关闭记忆答对 4 道。样本很小，尚不能据此判断自主编程能力。

两组都使用 WorkBuddy 的 DeepSeek V4.1 Flash 作答、提取和匿名判分，建索引时均使用本地 Qwen3-Embedding-0.6B。问答包含 200 道 HotpotQA 公开多跳题、150 道时间题和 150 道变更题。时间题和变更题基于中英文合成记录，自动提取另测 300 条新合成消息。

| 指标 | MindMem V13 | Mem0 OSS 3.3.1 |
|---|---:|---:|
| 多跳证据召回率 · HotpotQA | **98.58%** | 94.48% |
| 总体证据召回率 | **99.43%** | 97.79% |
| 公开题正确率 | **87.5% (175/200)** | 85% (170/200) |
| 总体正确率 | **94.8% (474/500)** | 88.4% (442/500) |
| 中文时间推理正确率 | **100% (75/75)** | 76% (57/75) |
| 自动提取命中率 · 长期信息 | 97.5% (195/200) | **98.5% (197/200)** |
| 临时信息误存率 ↓ | **0% (0/100)** | 100% (100/100) |
| 平均 Token / 题 · 筛选加回答 ↓ | **259.91** | 534.51 |
| 冷建索引耗时 ↓ | **425.58 s** | 495.21 s |
| 检索 p95 ↓ | **8.13 ms** | 310.45 ms |
| 回答 p95 ↓ | **3.276 s** | 3.557 s |
| 检索加回答 p95 ↓ | **3.277 s** | 3.734 s |

- **召回和正确率**分开计算。召回率是每题找回的标注证据占比的平均值。公开题中，双方分别有 194 题和 173 题找全了证据。正确率由同一模型在不知道系统名称的情况下判定。
- **自动提取**要求一条记录同时保留工具名和流程编号。对临时例外，只要写入任何记录就算误存。这项测试只衡量这两种行为。
- **索引与检索**覆盖 250 段历史、10,401 轮对话。冷建索引时，MindMem 批量计算向量，Mem0 通过 SDK 逐条显式写入。MindMem 在全部 500 题中都通过本地关联选出了候选原文。仅为固定候选数对照实验计算的查询向量不计入检索耗时。
- **Token 与延迟**按 500 题统计。Token 包含筛选与回答的输入输出，不含出题、提取、判分和嵌入。p95 表示 95% 的请求在该时间内完成。回答计时到网关完整返回，检索加回答按每题合计后再取 p95。

V13 启用了可选的 `structuredEvidence` 和 `workflowStatements`，两组共用评测专用的回答提示。结果只适用于这次配置，未测 Mem0 托管服务、日常客户端默认表现或 DSH 端到端延迟。**安装和运行 MindMem 无需 Mem0 SDK、账号或独立记忆服务。** 对照组 SDK 仅在[独立评测仓库](https://github.com/xu91102/mindmem-benchmarks/blob/5e139a38b76746b00e3581d99f14bba36bd54fe7/research/v38/mem0/package.json)中声明。

[V13 归档与复现](https://github.com/xu91102/dsh-mindmem/blob/617ca1616ac2345b75b658ff43a647e2d448a20a/research/v13/README.md) · [最终汇总](https://github.com/xu91102/dsh-mindmem/blob/617ca1616ac2345b75b658ff43a647e2d448a20a/research/v13/summary.json) · [当前评测](https://github.com/xu91102/mindmem-benchmarks#setup)

<a id="paper"></a>
<a id="understand-the-implementation"></a>
## 论文里的记忆机制如何用于编程

Zhicheng Jia 等人在 2026 年的预印本 [*We Are What We Remember: Mental-State-Driven Memory for Long-Term Character Dialogue*](https://arxiv.org/abs/2611.16223) 中研究了角色如何在对话中主动运用过去的经历。[DOI](https://doi.org/10.48550/arXiv.2611.16223)

在编程中，「Cobalt 的验证命令是什么？」可以直接查到答案。「Atlas 改完了，怎么验证？」则要先判断哪条旧约定适用于当前任务。MindMem 把论文[第 3.2 节](https://arxiv.org/pdf/2611.16223v4#page=4)的检索思路用在 DSH 中。

1. **保留来源。** [状态索引](src/slots.ts)采用 10 个软件工程原生维度（`project.architecture`、`project.build_test`、`project.release`、`project.conventions`、`project.dependencies`、`project.pitfalls`、`project.decisions`、`project.goals`、`user.preferences`、`team.workflows`）将偏好、项目约定和经验关联到用户原话，并在读取时自动兼容升级早期[附录 A](https://arxiv.org/pdf/2611.16223v4#page=12) 格式的旧库记录。
2. **判断相关性。** [检索器](src/retrieval.ts)找出候选原文。需要模型筛选时，[选择器](src/reasoner.ts)结合当前任务和已有状态判断哪些经验适用。
3. **回查原话。** 选中的状态可以关联首轮候选以外的原文。[插件](src/index.ts)在交给助手前重新核对来源和版本，让你能追溯到原始约定。

这是面向编程助手的独立实现，使用 DSH 当前配置的模型，未使用论文作者的训练权重。V13 是本项目独立进行的评测，未复现论文的 MemReal-Bench 成绩。

[DSH 实现细节](docs/dsh.zh-CN.md#understand-the-implementation) · [开发与验收](docs/development.zh-CN.md)

## 许可

MindMem 采用 [Apache License 2.0](LICENSE)。第三方组件保留各自的许可，DeepSeek Harness 测试适配器沿用 [MIT 许可](LICENSES/DeepSeek-MIT.txt)。此前按 MIT 发布的版本仍可按原许可使用。
