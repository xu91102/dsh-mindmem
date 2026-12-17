<p align="center">
  <img src="plugins/mindmem/assets/icon.png" width="160" height="160" alt="MindMem 记忆关联龙娘">
</p>

# MindMem

[English](README.md) · **简体中文**

**给 AI 编程助手的本地项目记忆插件。** 把测试命令、发布流程和踩过的坑留在项目里。下次打开新会话，助手可以找到相关约定，你也能查看原话、纠正旧规则，或让它忘掉某条记忆。

[快速开始](#quick-start) · [支持的客户端](#clients) · [与 Mem0 实测对比](#comparison) · [论文与实现](#paper) · [Apache 2.0](LICENSE)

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
| [DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness) | 模型筛选和提取、10 个工程维度、原文核验、可选向量检索与 [Python 补丁验证](docs/repair.zh-CN.md)。 | `$DSH_HOME/storages/mindmem.sqlite` | [构建与配置](docs/dsh.zh-CN.md) |
| Claude Code、Codex | 默认手动管理和词法召回。使用[私有配置](docs/repair.zh-CN.md)可启用模型筛选、自动学习、回归检查与失败纠正。 | `~/.mindmem/<client>.sqlite` | [从插件市场安装](plugins/mindmem/README.zh-CN.md) |
| Cursor | 仅主动 `mindmem set/pin/forget` 笔记 + 会话开始载入最近最多 5 条（不能按后续提问过滤）。 | `~/.mindmem/cursor.sqlite`（独立） | [安装本地插件](plugins/mindmem/README.zh-CN.md) |

各客户端独立存储，互不同步。Claude Code 和 Codex 默认只保存手动笔记，Cursor 只支持手动写入。敏感信息过滤改用凭据格式与赋值模式检测（如 `sk-...`、`password: ...`、`api_key=...`），不会误伤讨论 `JWT token` 或 `bearer token` 的正常开发对话。安装后在聊天框单独发送 `mindmem status` 检查插件，再用 `mindmem set check Cobalt 发布前需要运行 pnpm verify` 保存第一条笔记。

<a id="quick-start"></a>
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

[16 个新项目的纠错与复用评测](research/fidelity/repair/reconsider/README.md)中，MindMem 首稿通过 71/96，两次内通过 76/96。Mem0 默认组分别为 68、75，编程组为 67、74。重做曾经解决的 36 项，首稿分别通过 36、33、32 项。重做此前没解决的 12 项，各组首稿都只通过 2 项。**未稳定领先。** 排除网关异常和截断后可比样本很少。

[15 个新开源项目的修复对比](research/fidelity/repair/revision/README.md)中，MindMem 首稿通过 66/102，两次内通过 79/102。Mem0 OSS 默认组分别为 59、82，编程组为 56、74。重复任务首稿 MindMem 通过 37/45，两个对照组分别为 31、27。**未稳定领先。** 编程组受网关故障影响较大。共享解析器的离线回放单独统计。

[60 个 Python 包的局部代码修复](research/fidelity/repair/witness/README.md)中，MindMem 首修通过 387/471，两次内 417/471。Mem0 默认组分别为 386、423，编程组为 379、421。简化 MindMem 组为 394、424。**未稳定领先。** 独立跨项目实验受服务额度影响，完成 485/720 项。119 组四方均完成的输入中，MindMem 首修通过 100 项，Mem0 默认组 92、编程组 85，无记忆组 95。第二轮已无法满足两次内通过的门槛。[中断清单](research/fidelity/repair/witness/checkpoint.json)

[50 个新 Python 项目的修复评测](research/fidelity/repair/observed/README.md)中，MindMem 首修通过 355/408，两次内通过 375/408。Mem0 OSS 默认组为 343、371，编程组为 352、368。前次两次都失败的 20 项重做首修，三组分别通过 11、8、7 项。按项目统计没有达到[稳定领先标准](research/fidelity/repair/observed/protocol.md)。独立跨项目实验首修分别为 120、116、117 项，无记忆组 121 项，均为 150 项中通过的数量。保留了 51 组发生记忆请求中断的配对。[实际客户端验收](research/fidelity/repair/contrast/hosts.md)

[25 个新项目的修复评测](research/fidelity/repair/conditions/README.md)中，MindMem 重做首修通过 71/75，其中上次已修好的 67 次全部一次通过。Mem0 两组重做首修均为 68/75。向旧版本移植时，MindMem、Mem0 默认组、编程组首修分别通过 38、41、42 次，共 48 次。每组 198 次任务合计首修通过 166、166、167 次，两次内通过 180、183、182 次。另计的[跨项目迁移](research/fidelity/repair/conditions/transfer-results.json)每组 75 次，首修分别通过 55、62、59 次。**未达到稳定领先标准。**

[20 个新项目的经验复用评测](research/fidelity/repair/contrast/README.md)中，冻结主实验首修通过 142/177，Mem0 默认组 139/177、编程组 143/177。调整模型看到的示例后，[同题复测](research/fidelity/repair/contrast/followup-results.json)首修 148/177，重复任务首修 61/66，两次内 156/177。首修领先编程组的净差集中在一个项目，未达到稳定领先标准。[跨项目复测](research/fidelity/repair/contrast/transfer-followup.json)两次内通过 55/66，与无记忆持平，低于 Mem0 默认组的 60/66 和编程组的 58/66。[三个客户端的验收](research/fidelity/repair/contrast/hosts.md)单列。

[16 个新项目的调用路径评测](research/fidelity/repair/calls/README.md)中，MindMem 与 Mem0 OSS 编程组首试均通过 109/144，原题重做首试均通过 42/51，两次内分别通过 118 和 115。独立的跨项目实验中，两次内分别通过 36/51 和 40/51。未达到预先约定的稳定领先标准。

[执行路径与失败纠错评测](research/fidelity/repair/path/README.md)覆盖 15 个新项目。初版 MindMem 首试 106/132，两次内 113/132。统一诊断与补丁格式后，同题复测首试 **123/132**，Mem0 默认组 120/132、编程组 123/132。三组两次内均通过 126/132。没有稳定领先。执行路径由[可信宿主](docs/dsh.zh-CN.md#对照原版和失败补丁的执行路径)提供。

[18 个新开源项目的补丁复查评测](research/fidelity/repair/trust/README.md)中，开启[历史补丁校准](docs/dsh.zh-CN.md#让模型核实历史补丁)的 MindMem 首试通过 140/168，两次内通过 149/168。首试计入了一份在重试中断时丢失的失败草稿。Mem0 默认组分别为 144、152，编程组为 138、149。MindMem 的 54 次成功任务重做都能看到旧替换文本。**未稳定领先。** 校准默认关闭。

[16 个新开源项目的按需读码和失败诊断评测](research/fidelity/repair/context/README.md)中，保留诊断的 MindMem 首试通过 126/171，两次内通过 147/171。Mem0 编程组分别为 124、142，默认组为 122、141。修正后的 MindMem 对照组保留失败补丁但不保留诊断，分别为 132、145。**未稳定领先。** [允许模型选读的代码由宿主指定](docs/dsh.zh-CN.md#模型选读源码和分析失败)。

[16 个新开源项目的失败学习实测](research/fidelity/repair/recovery/README.md)中，MindMem 首试通过 149/180，与 Mem0 编程组持平，比默认组多 2 次。两次内分别为 159、158、154 次。初次未解决的 9 条失败记录在重做时全部可见，仅 2 次首试通过。没有稳定领先。[失败学习与纠错](docs/dsh.zh-CN.md#生成前检查与失败纠错)需宿主接入。

[16 个新开源项目的补丁复用评测](research/fidelity/repair/patches/README.md)中，MindMem 在有初次成功记录的 51 次重复任务中均找回历史替换文本。总体首试通过 141/180，与 Mem0 编程组持平，比默认组多 2 次。两次内分别通过 146、149 和 148 次，尚未稳定领先。此功能默认关闭，需要[宿主提供回归检查工具](docs/dsh.zh-CN.md#让主模型判断历史补丁)。

[14 个新开源项目的 Python 修复实测](research/fidelity/repair/README.md)覆盖 21 个历史缺陷。三轮首试通过数为 MindMem 开启预检 122/168、关闭预检 126/168、Mem0 默认 133/168、编程指令 139/168。重复任务首试分别通过 50、51、55、58 题，共 63 题。预检保持默认关闭。

[12 个开源项目的 pytest 评测](research/fidelity/oss/README.md)中，MindMem 在受控 JUnit 发布任务上通过 68/216，修复文件跟踪后同题复测通过 142/216。Mem0 OSS 默认组通过 109/216，编程组通过 139/216。复测与编程组按项目各赢 6 个，尚未稳定领先。

[PR #10 任务实测](research/fidelity/README.md)在合成项目上运行真实命令，每题最多两次尝试。审查修复前的 C 轮 #10 开启 `postTurnLessons` 后通过 30/36，#9 通过 17/36，Mem0 OSS 默认和编程指令组分别通过 34/36 和 32/36。这项测试只覆盖限定命令选择。另一个项目中，同一批 12 个任务执行三遍，#10 通过 33/36，两组 Mem0 各通过 32/36。一题之差来自第一遍。

[PR #9 实测](research/v38/pr9.md)用 WorkBuddy DeepSeek V4.1 Flash 在 600 条中英文合成消息上对比三种配置。MindMem 开启 `autoExtract`。Mem0 OSS 3.3.1 分别使用默认配置和只保留长期信息的自定义指令。

| 指标 | MindMem 复测 | Mem0 默认 | Mem0 仅长期 |
|---|---:|---:|---:|
| 普通陈述 | 190/200 | 187/200 | 179/200 |
| 明确要求记忆 | 186/200 | 198/200 | 196/200 |
| 长期命中 | 376/400 | 385/400 | 375/400 |
| 临时写入 | 0/200 | 198/200 | 0/200 |
| 平均提取 Token | 402.23 | 7,920.45 | 7,962.59 |

MindMem 首轮长期命中 359 条，调整提示后复用原题。每题从空库开始，仅测写入与读回。Mem0 默认允许保留临时信息。Token 包含缓存输入，无法直接推算费用。详见[配对数据](research/v38/pr9.json)和[历史 V38 盲测](research/v38/README.md)。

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

V13 启用了可选的 `structuredEvidence` 和 `workflowStatements`，两组共用评测专用的回答提示。结果只适用于这次配置，未测 Mem0 托管服务、日常客户端默认表现或 DSH 端到端延迟。**安装和运行 MindMem 无需 Mem0 SDK、账号或独立记忆服务。** 对照组 SDK 仅在[独立评测目录](research/v38/mem0/package.json)中声明。

[V13 归档与复现](https://github.com/xu91102/dsh-mindmem/blob/617ca1616ac2345b75b658ff43a647e2d448a20a/research/v13/README.md) · [最终汇总](https://github.com/xu91102/dsh-mindmem/blob/617ca1616ac2345b75b658ff43a647e2d448a20a/research/v13/summary.json) · [当前评测](research/README.md)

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
