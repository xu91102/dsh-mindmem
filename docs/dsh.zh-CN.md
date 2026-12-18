# DeepSeek Harness 使用指南

[English](dsh.md) · **简体中文** · [返回 MindMem 首页](../README.zh-CN.md)

<a id="quick-start"></a>
## 构建与使用

**插件核心用 TypeScript 编写**，并与独立客户端插件共用 `plugins/mindmem/core/` 下的零依赖安全策略与逐字引文校验核心；构建与验收脚本使用 Node.js，日常使用、单元测试和成绩复核都不需要 Python。只有重新运行上游评测或可选 Python 修复验证才需要安装 Python 依赖。

使用 Node.js 22.19 及以上的 22.x 版本或 Node.js 24 及以上版本。插件依赖固定到 DSH `0.3.0-rc.1`。从本仓库根目录运行以下命令即可生成独立的 `dist/` 目录。构建不需要克隆 Harness、下载模型或配置 API Key。

```sh
npm ci
npm run build
npm run typecheck
npm test
```

保留整个 `dist/` 目录，配置文件按相对路径加载插件和 SQLite 存储。以下示例需要已安装、已配置模型的 DSH 命令行。运行真实会话会使用当前模型额度。

```sh
dsh --profile headless --patch ./dist/mindmem.patch.yml "memory set build 本项目使用 pnpm"
dsh --profile headless --patch ./dist/mindmem.patch.yml "本项目应该用什么包管理器？"
dsh --profile headless --patch ./dist/mindmem.patch.yml "memory show build"
dsh --profile headless --patch ./dist/mindmem.patch.yml "memory forget build"
```

每次启动时使用同一工作目录、DSH 主目录和补丁。省略补丁即可停用。示例将 `mindmem` 数据路由到 `$DSH_HOME/storages/mindmem.sqlite`，会替换 `storage-domain` 的配置。已有自定义路由时，请在原配置中合并路由并复用已配置的 SQLite 提供方。构建和测试命令不会改写用户的桌面配置。

### 无密钥验收

传入已安装的 DSH JavaScript 入口。默认用脚本回复启动八个隔离进程，验证跨会话召回、写入、目录隔离和关联证据。macOS 设置绝对路径 `MINDMEM_TEST_PYTHON` 指向 CPython 3.12 后，另启动四个进程验证[缺失回执、失败纠正、补丁复用和检查配置变更](repair.zh-CN.md)。

```sh
npm run smoke -- /path/to/@deepseek-ai/dsh/lib/bin.js
```

在装有 DSH 桌面版的 Windows 电脑上也可以用桌面程序自带的运行时验收。将示例路径替换为实际位置。命令在无界面模式下测试已构建的插件，不安装或替换个人配置。设置 `DSH_MINDMEM_MODEL` 后，还会在测试中加载指定的本地向量模型。

```powershell
npm run smoke -- --desktop "C:\Program Files\DSH\DeepSeek Harness.exe"
```

构建产物通过宿主入口解析 `@deepseek-ai/dsh-session-store`，共享 DSH 正在使用的会话实例。升级宿主或变更安装目录后，请先运行上面的测试。

### 管理记忆

在 DSH 交互界面输入 `/memory` 查看已核验的记忆，用 `/memory search build` 按相关性检索，使用 `/memory show lesson:build` 查看原文和出处，用 `/memory pin package` / `/memory unpin package` 固定或取消固定记忆（防止 90 天过期或 96 条上限淘汰，淘汰优先级为 `pinned` > `manual` > 自动提取），用 `/memory forget lesson:build` 遗忘记录。这些命令在本地执行，不调用模型。命令日志会记录输入与输出，请勿输入秘密。

用 `/memory set global:language 优先使用中文` 设置跨本地项目的偏好，用 `/memory set lesson:build 打包前先生成类型` 保存本目录经验，用 `/memory set package 使用 pnpm` 记录本目录约定。同名覆盖即可编辑。默认只有手动写入的全局记录可以跨目录使用。三层记忆共用 DSH 主目录和保留期限。

在无界面模式下省略斜杠。每条管理指令单独作为用户消息发送，主模型会收到操作状态。设置同名键会在本轮成功结束后替换旧记录。列表在上下文预算内返回通过核对的原话。遗忘指令在处理时立即删除对应的键，历史会话日志、之前注入的文本和备份仍保留。停用插件也会保留数据库。

<a id="configuration"></a>
### 配置

参见[示例补丁](../src/mindmem.patch.yml)。将 `mindmem: sqlite` 加入现有 `storage-domain.config.routes`，保留原有后端和其他路由。若已配置 SQLite 提供方，只添加 `mindmem` 插件，复用现有提供方。

**升级与回退**　先停止写入并用 SQLite 备份实际存储文件。示例路径为 `$DSH_HOME/storages/mindmem.sqlite`。插件可读取 v1、v2、v3 和 v4。首次成功写入即升级到 v5（将 512 维向量与冷归档拆分到独立表 `vectors` 和 `archive`），即使关闭轮后学习也是如此。旧插件无法打开 v5。回退需停机恢复升级前的备份，备份后的修改不会出现在恢复的库中。

| 配置项 | 作用 |
|---|---|
| `modelDirectory` | 从 `DSH_MINDMEM_MODEL` 读取可选的本地 BGE 目录。未配置模型或服务时用关键词关联检索。 |
| `semanticPort` / `rerankPort` | 默认省略。按需启用[本机 Qwen3 服务](https://github.com/xu91102/dsh-mindmem/blob/617ca1616ac2345b75b658ff43a647e2d448a20a/research/v3/README.zh-CN.md)。重排依赖嵌入服务。启用后，任务、近期上下文和核实过的候选原文会发往指定回环端口，只配置可信服务。 |
| `semanticModel` | 发送给 `semanticPort` 的可选嵌入模型名称，默认为 `Qwen3-Embedding-0.6B`。 |
| `archiveEvicted` | 默认关闭。开启后，未过期但超出每层容量上限的记忆会转入冷归档表 `archive`（每层最多 512 条），供 `memory search` 和自动召回使用。每轮最多初选 8 条归档候选。归档补丁同样遵守 `reviewPatchRecall` 设置，复用成败只记到实际展示的版本，移入归档后仍然生效。 |
| `compactSemantic` | 默认关闭。设为 `true` 需同时配置 `semanticPort`。每条不同原话只嵌入一次，利用同会话相邻记录的相关度。优先保留相关性最强的前四分之一，再对较长的原话适当降权。返回的原话始终完整，长证据可能被排到候选之外。见[盲测与取舍](https://github.com/xu91102/dsh-mindmem/blob/617ca1616ac2345b75b658ff43a647e2d448a20a/research/v5/README.zh-CN.md)。 |
| `localEvidence` | 须单独配合 `semanticPort` 使用。对核验过的项目和决策记录做紧凑排序，仍由模型选取原话。 |
| `adaptiveEvidence` | 须开启 `localEvidence`。让模型在关联问题中选取中间状态。 |
| `structuredEvidence` | 须开启 `adaptiveEvidence`。使用本地候选，模型可请求对选中原文里的日期执行日历运算。 |
| `postTurnLessons` | 默认关闭。在 MindMem 插件的 `config` 中设为 `true`，独立开启任务经验学习和复用反馈。 |
| `lessonLinks` | 默认空。启用轮后学习后，最多配置 32 条单向链接。每条链接包含来源目录 `from` 和目标目录 `to`。 |
| `verifiedPatchTools` | 默认空。仅限可信的单补丁回归工具名，须同时配置 `postTurnLessons` 和 `directLessonLimit`。 |
| `learnPatchFailures` | 默认关闭。依赖 `verifiedPatchTools`。可信工具明确拒绝补丁后，才允许记录本地反例。 |
| `calibratePatches` | 返回通过和失败次数、文件和请求是否一致。[内置检查器](repair.zh-CN.md)还会核对私有配置。 |
| `reviewPatchRetention` | 修复补丁开启，自定义宿主须显式开启。需指定 `verifiedPatchTools`，模型在轮次结束前选取可留存的检查结果。 |
| `synthesizeRepairs` | 需开启失败学习。由模型引用一次成功和一次失败归纳经验。内置检查器还要求引用当前执行事件，并允许根据单条证据提出待验证的问题。 |
| `preflightLessons` | 默认关闭。开启 `postTurnLessons` 后，可让当前模型在注入执行经验前核对适用条件。 |
| `directLessonLimit` | 可选的正整数，不超过 `maxEvidence`，要求开启轮后学习。可用执行经验总数不超出该值时，由主模型直接判断适用性。 |
| `autoExtract` | 默认开启。符合权限和隐私条件的用户消息都可能发给模型判断。设为 `false` 可关闭对用户事实的自动写入。手动保存、执行经验和过期清理独立控制。 |
| `projectStatements` / `teamStatements` / `workflowStatements` | 已弃用，仅兼容旧组合。由模型判断是否为长期约定。 |
| `evidenceCandidates` | 可选。只读轮次多调用一次当前模型，在同一时间预算内对已核验原话排序。需开启 `compactSemantic`，数值须大于 `maxCandidates`，与 `rerankPort` 互斥。V6 研究用 112 选 20。实际数量受可见记录和字节上限约束。更多原话会发给模型并写入会话日志。 |
| `directReadLimit` | 已弃用，少量候选也交给模型判断。 |
| `simpleCandidates` / `simpleMaxTokens` | 已弃用，各类问题统一使用配置的资源上限。 |
| `maxCandidates` | 限制本地检索和首轮已核对的原文候选数，示例为 20。 |
| `maxEvidence` | 限制两条路径去重后的证据总数，示例为 16。 |
| `role` | 回复者的公开身份。 |
| `recentTurns` | 向选择器提供当前会话内最近若干条符合条件的用户原话。 |
| `consolidateEvery` | 同一层积累指定条数的新记录后，自动写入可触发整理。 |
| `consolidationWindow` | 限制一次整理的近期记录数，不能小于触发条数。 |
| `maxEntries` | 每层单独保留最近更新的若干条记忆。 |
| `maxAgeMs` | 超时的来源不再参与选择，下次写入时清理。 |
| `maxInputBytes` | 限制辅助请求 UTF-8 字节数，先舍弃靠后的候选。完整状态仍超限时跳过选择。 |
| `maxContextBytes` | 限制整条召回消息的 UTF-8 字节数，放不下的记录整条略过。 |
| `maxTokens` | 限制辅助模型的输出长度。 |
| `timeoutMs` | 限制记忆选择和来源回查的耗时。自动召回时，经验归纳最多使用三分之一，默认 10 秒。主动调用 `mindmem_inspect` 后，归纳与来源复核共用独立的 `timeoutMs` 预算，默认 30 秒。工具取消时同步终止。 |

<a id="understand-the-implementation"></a>
## 实现原理

要启用向量排序，请从 [BGE-small-zh 固定版本](https://huggingface.co/Xenova/bge-small-zh-v1.5/tree/75c43b069aac4d136ba6bc1122f995fedcfd2781) 取得 `tokenizer.json`、`tokenizer_config.json` 和 `onnx/model_quantized.onnx`，按文件名平放到模型目录。插件核对每个文件的摘要，在本地运行 ONNX。目录无效时启动报错。缺少向量的旧记录仍会参与关键词匹配。

每轮成功后，串行队列为摘录生成向量（按记录版本独立存入 `vectors` 表，读取时兼容旧版 v1–v4 内联向量），跳过原文完全相同的自动新增建议，并清理本次写入层的未固定过期记录；达到上限时按 `pinned` > `manual` > 自动提取的优先级裁剪（开启 `archiveEvicted` 时将未过期淘汰条目转入冷归档）。跨表迁移前，插件在 `undo` 中保存两张表的原记录。重启后先恢复未完成的迁移并清理孤立向量，再提供读取。关闭归档召回后，显式替换和删除仍会清理对应的归档副本。读取和关闭会等待队列完成。过期的修改请求无法覆盖较新的记录。启用 `semanticPort` 时，插件按实例维护 LRU 向量缓存，避免每轮对未变更的原话重复计算向量。插件根据向量相似度和每条记录覆盖的查询词比例排序，再进行选择。查询词在可见记录中出现得越少，权重就越高。人工检索保留直接匹配和同分时优先使用近期记录的规则。自动召回会以有界并发批量核验原文事件，从初检匹配的记录向外补查一轮。相邻来源按同一会话内可见记录的先后顺序确定。每条记录只使用最强的关联信号，补查结果不会继续扩散。注入前还会复查记录版本。

同一活跃会话中的多条普通笔记会跨整批合并共用一次会话快照（即使同会话内混有执行经验也不打断批处理）。每条笔记仍需核对对应事件。插件在内存中各保留多槽位 LRU 搜索索引和关联召回索引。只有有序输入的摘要匹配时才复用索引，排序使用本次核验的记录和向量。最终选择结果不缓存。

词法和向量检索在预算内选出候选。包括问句和确认请求在内的语义判断交给模型，由它决定相关性、时效、更正以及历史结果的解释。仅拒存写入（`declinesMemory`）时只关闭自动提取和轮后学习，仍保留对既有项目规则的只读召回；显式停用召回（`optedOut`）则同时跳过召回。有原文依据的撤回只建议用户执行 `memory forget KEY`，不会自行删除。明确命令、权限、隐私、拒存、原文核对、日期运算和预算仍由代码检查。旧版的实验排序器移至[独立评测仓库](https://github.com/xu91102/mindmem-benchmarks/tree/main/research/legacy-evidence)。

模型选择器分别读取 10 个工程状态维度（`project.architecture`、`project.build_test`、`project.release`、`project.conventions`、`project.dependencies`、`project.pitfalls`、`project.decisions`、`project.goals`、`user.preferences`、`team.workflows`）和排序后的候选原文，读取旧版数据库时会自动把[附录 A](https://arxiv.org/pdf/2611.16223v4#page=12) 槽位映射升级到工程维度。常规写入选择器接收全部 10 个维度，并兼容 Markdown 代码块或文本包裹的 JSON 响应。手动写入的内容兼作提示。插件在提供提示和排序前逐条核验来源。选择器提出本轮回复建议，分别选择状态和候选原文。选中的状态可以关联首轮候选以外的事件。插件先校验全部引用，再按选择顺序保留每个维度的前 8 条不同记录。超限时舍弃建议和模型提议的写入。未知引用会使整次选择失效。注入前，插件对选中的来源再次核对会话、序号、时间、原文范围和摘要，并复查版本。共享条目还须匹配手动全局设置。主模型按时间顺序收到证据，只有选中的来源全部可用且预算允许时才附带建议和关联状态。本轮建议不会成为历史事实。

只有成功结束的轮次才能提交已进入会话的用户原话。新增和更正要求模型在 `remember.quote` 中选择一段连续原文（当规则拆在两句中时，也可用 `remember.quotes` 提供两段不重叠的原文锚点），保留规则及条件，并排除只对本次回复有效的指令。模型跳过、不可用、引文缺失或与输入不符时都不会自动保存。插件不会用整条消息补齐缺失的引文。更正需明确返回 `update` 并指向可核验的自动记录。手动、固定或来源类型未知的旧记录只能由用户更改。可用 `memory set` 手动保存。插件会从筛选输入中排除检测出含有私人信息的消息。模型判断本轮只需确认收到时，仍可提议更正旧键。插件会从主回答请求中省略召回原话和建议。常规用户记忆只接受用户原话。示例配置下，同层累计 10 条新记录后，自动写入可以触发异步整理，使用最近至多 20 条经核对的记录。整理结果可关联多条原文。若来源版本发生变化，插件会放弃过期的整理结果。删除或替换来源后，关联摘要在下一次读取时失效。全局偏好不参加整理。

## 轮后学习与复用反馈

只在可信项目中开启 `postTurnLessons`。当前模型可能收到任务、助手回答、各最多 500 字符的工具调用和结果摘要，以及至多 12 条已有经验提示。敏感信息过滤可能漏检。识别到撤回或明确限时的记忆请求时，也会跳过轮后学习。模型判断经验是否值得保留，插件异步校验助手原话和配对的调用、结果，至少一组须成功。工具成功不能证明整段回答正确。如果选择器同时返回无适用记忆和非空引用，且候选里有执行经验，开启本功能时会在原超时内额外请求模型判断一次，只允许读取。会话结束后立即关闭宿主可能打断写入。

`memory list` 或交互式 `/memory show lesson:主题` 可查看经验。插件观察工具参数中的路径，执行 Shell 命令时也会检查根目录常见配置文件，例如 `package.json` 和 `pyproject.toml`。每次调用最多对 6 个内容稳定的项目文件计算摘要，每个文件限 256 KiB。模型用 `filePaths` 从 `observedFiles` 选择相关配置文件，空数组表示都不关联，省略时保留已观察到的配置文件。轮后反思只能引用输入预算内实际提供的助手原文、工具步骤和既有经验。召回时重新打开工具引用的路径，保留项目内符号链接的原路径。内容变化、路径缺失或链接指向项目外时标记为 `staleFiles`。模型提及但没有快照的文件标记为 `filesUnverified`。未标记也无法保证依赖完整。历史命令只供参考，执行前仍须验证。

文件改变时，历史命令标记为待重新验证。仅有一个不同的成功调用时才自动计分。经验已注入，后续工具名和参数原文与历史成功调用一致，才在该轮正常结束后按最后一次已结束的匹配结果计一次。失败标记 `needsReview`，后续成功清除。替换或删除后旧版本的反馈失效。计数用于辅助模型选择，不能证明经验促成了成功。

文件快照会排除在工具运行期间新建或改写的文件，避免输出报告变化时误判输入已过期。读写同一个文件的工具也会触发这项排除。下次反思时，模型可以看到相关历史命令、复用反馈和变化的文件名。自动替换已有执行经验需要模型明确提出更正，原命令复用失败，随后有成功结果。插件同时保留失败和成功的证据。缺少失败证据时，新的独立方法可以另存。普通自动摘录不能覆盖执行经验。旧命令在反思期间通过复验时，先前失败触发的纠错不会再覆盖它。若输入在工具结束后、计算摘要期间改变，则放弃本次经验。

### 执行前核对条件

在可信宿主配置中同时设置 `postTurnLessons: true` 和 `preflightLessons: true`。选中执行经验后，插件额外请求一次模型，核对当前任务、历史原话、命令、反馈和文件变化标记。这一步也适用于 `directLessonLimit`，沿用选择阶段剩余的超时和输出上限。请求记入会话日志，不额外发送文件正文，不调用工具。

模型分别引用经验原文中的适用条件和当前任务中的约束。没有匹配、引文无依据或格式错误时，插件不注入相应的执行建议。文件过期、模型提及的文件缺少快照、复用失败待查或跨项目借用时，即使模型建议直接复用，插件也会标记为 `adapt`，要求主模型先核对当前输入再生成修改或命令。已跟踪文件未变化也不能证明整个环境未变。`reuse` 和 `adapt` 均不授权执行。关闭该选项即可恢复原召回流程。

### 让主模型判断历史补丁

可启用[内置 Python 检查器](repair.zh-CN.md)，也可以由可信宿主另行登记回归检查工具。以下示例针对自定义工具。普通文件编辑、Shell 和只报告“写入成功”的工具都不符合要求。

```yaml
postTurnLessons: true
directLessonLimit: 4
verifiedPatchTools: [test_edit]
```

工具参数须严格为 `{"file":"src/parser.py","patch":{"first":4,"last":4,"replacement":"    return value.strip()"}}`，使用项目相对路径、从 1 开始的闭区间，替换文本最多 4096 个字符。工具应在副本上应用修改并运行回归检查，只有通过时才返回单个文本结果 `{"verified":true}`。失败须通过 DSH 工具错误或非零退出状态报告。禁止回显模型提交的成功标志。源文件须在调用期间保持不变且不超过 256 KiB。

对含登记工具的完整合规轮次，最后一次检查取代普通轮后反思。只采用上面三项配置时，仅为通过的补丁建立本地索引。开启 `reviewPatchRetention: true` 后，由模型选择哪些回执值得保留。内置修复配置同时开启留存判断和失败学习。相同答复下的不同修改可以并存。索引保留任务和调用摘要值、路径、文件摘要及原始事件位置，补丁正文从会话记录核验后读取。助手引文最多取开头 500 个字符。索引仍受有效期、容量和固定记录约束。取消配置会停止自动使用，删除索引须在关闭前用 `memory list` 找到键后执行 `memory forget 键`。删除索引不删除日志。

原始补丁仅在项目内使用。内置修复配置在候选数不超过 `directLessonLimit`（12 条）时，按上下文预算直接将合格记录交给主模型。超过上限时先请模型筛选。设置 `reviewPatchRecall: true` 后，即使只有一条候选也先筛选。模型可全部放弃，编号无效时不展示补丁。仅在允许模型读取这些代码时启用。文件变化时标记 `staleFiles`。主模型决定沿用、调整或丢弃，插件不会修改工作区。可归因到唯一记录的复用失败后暂停推荐，直至重新验证成功。

### 生成前检查与失败纠错

宿主负责提供当前源码、工具、模型和重试预算。导出的函数只校验数据和组织反馈，由可访问会话存储的 DSH 宿主调用。生成前用 `preparePatch(numberedLines, { maxRemoved: 4, maxInserted: 6, maxChars: 800 })` 校验连续行号和编辑上限。行号从 1 开始，如 `[[8, "    return x"]]`。每行不含换行符，文件末尾的换行不额外算一行。将返回的 `window`、`instruction` 和当前源码一起交给模型。示例上限可调整，长度按 UTF-16 码元计，最多 4096。

登记的检查工具先运行 `plan.inspect(draft)`。返回 `format`、`range`、`window`、`size` 或 `unchanged` 时拒绝草稿。返回 `undefined` 时继续检查语法、权限，并在隔离环境里执行回归测试。明确失败时用 `patchRejection(reason)` 生成带非零退出标记的单个文本结果。只有相应检查确实失败时才使用 `syntax`、`policy` 或 `regression`。超时和基础设施故障不能记成坏补丁。重试时把原始源码、失败草稿和 `plan.retry(draft, reason)` 交回同一模型重新生成，再完整校验新稿。[评测脚本](https://github.com/xu91102/mindmem-benchmarks/blob/main/research/fidelity/repair/run.ts)提供了一次重试的接入示例。

开启 `learnPatchFailures: true` 后，即便在同一输入上重试成功，也保留首个证据完整的失败补丁。重试格式错误但有可信拒绝回执，仍能保留先前的有效反例。末次回执缺失或含敏感内容时跳过。直接召回被拒编辑要求同项目、同一原文件版本。检查配置核验一致时，模型可以同时对比成败案例，即使用户换了说法。配置不匹配时跳过该反例。缺少配置摘要的旧回执仅在请求完全相同且该文件没有匹配的当前成功编辑时可用。使用内置检查器[在同一项目换版本后复查](repair.zh-CN.md#在同一项目换版本后复查失败假设)后，模型在相同检查配置下可参考旧假设，归纳请求不含被拒编辑。[检查器配置与证据](repair.zh-CN.md)

### 模型选读源码和分析失败

宿主可以在生成补丁前让模型选读调用方或定义。先从当前版本截取获准发给模型的源码，按 `{ file: 'lib/tree.py', symbol: 'Node', first: 8, lines: ['class Node:'] }` 提供相对路径、名称、起始行号和逐行文本。`preparePatchInquiry` 只检查前 24 个候选，排除无效片段。每段最多 32 行、2200 个 UTF-16 码元。模型只能用 `{"read":[1,2]}` 选择至多两个不同编号。未知、重复、越界或格式错误的请求返回空列表。这个接口不读取磁盘，也不扩大可编辑范围。

以下为宿主接入示意。`ask` 负责调用模型并校验响应，`window` 包含原始代码和范围，`editPrompt` 说明编辑格式。`checkInIsolation` 必须执行上节的结构检查、权限检查和实际回归，遇到基础设施故障时抛错。检查器只接收编辑参数，解释由宿主单独绑定到本次尝试。

```ts
const inquiry = preparePatchInquiry(allowedExcerpts)
const selection = await ask(inquiry.instruction, { task, window, basis, menu: inquiry.menu })
const expanded = inquiry.expand(selection)
const { hypothesis, ...draft } = await ask(editPrompt + ' ' + inquiry.analysisInstruction,
  { task, window, basis, expanded })
const review = patchReview(basis, hypothesis)
const result = await checkInIsolation(draft)
return result.passed ? patchVerified(review) : patchRejection(result.reason, review)
```

`basis` 由可信宿主提供，例如 `{"stage":"rejected","exception":"AttributeError","line":30,"member":"loose"}`。原版失败用 `original`，本次重试前实测的失败用 `rejected`。没有新观测时沿用原版证据和原标记。相等断言可给出类型、长度及少量布尔值或小整数，勿传原始异常文本、日志、测试源码或隐私值。字符串相等断言还可在 `comparison` 下附加 `firstDifference`，例如 `{"offset":0,"actual":"whitespace","expected":"text"}`。只允许前 256 个 Unicode 码点中的首个差异，位置从 0 开始，两侧类别为 `text`、`newline`、`whitespace`、`end`。两侧都要提供按码点计算的字符串长度，禁止附带原始字符。模型给出 `wrongAssumption` 和 `appliesWhen`，每项最多 800 个 UTF-16 码元。无法校验时 `patchReview` 返回 `undefined`，补丁仍可单独验收。通过回归只说明此次检查通过，模型解释仍需核实。

只在允许模型和会话日志接触这些数据时提供诊断。过滤可能漏检。开启 `learnPatchFailures` 后，召回时从检查器原始回执复核 `patchReview`。如果紧接着的重试使用相同的文件版本、工具和配置，给出对首次失败的诊断后也失败，可以一起保存两次改动。诊断针对首次失败，`rejectedEdits` 中每次改动有各自的结果，两次调用及回执都须可回读。相同任务、文件版本和编辑已有有效记录时，只补充缺失的诊断，保留复用计数。目标文件变化会在直接召回时隐藏旧诊断，调用方和依赖仍须重新检查。关闭后隐藏解释和失败记录，已验证的成功补丁仍可用。

### 对照原版和失败补丁的执行路径

宿主可在检查原版和上次失败补丁时记录执行路径。`originalFault` 是原版诊断，`rejectedFault` 是同一任务、同一原文件上最近一次失败编辑的诊断。传入两者时不带 `stage`。首次尝试或没有新观测时，第二个参数留空。普通 DSH 会话不会自动跟踪用户代码。仓库内的 [Python 示例](../plugins/mindmem/runner/observe.py)只记录回归线程在目标文件函数中产生的行事件。

诊断的可选字段 `execution` 使用实际运行文件的行号。原版可传 `{"lines":[27,28,30],"truncated":false}`。失败补丁可传 `{"lines":[27,28,32],"truncated":false,"edit":{"first":28,"last":28,"inserted":3,"reached":true}}`。`first` 和 `last` 是原文件被替换的闭区间。`inserted` 是插入行数。`reached` 表示在整次运行中是否观测到落在新增行中的行事件。纯删除的插入行数为零，`reached` 为 `false`。只保留最后 24 个事件，发生截断时设置 `truncated`。不要传入局部变量、测试正文或异常消息。

下面的接入方式让两次模型调用都读取映射后的证据。宿主提供获准发送的历史记录、原始行号和源码、编辑限制及上一份草稿。模型用同一个 JSON 格式返回诊断和补丁。只把解析后的补丁交给检查器做结构、权限和隔离回归验证。缺少补丁按格式错误处理。

```ts
const diagnosis = preparePatchDiagnosis(originalFault, rejectedFault)
const inquiry = preparePatchInquiry(allowedExcerpts)
const refs = inquiry.references(history, numberedLines)
const input = { task, numberedLines, constraints, failure: diagnosis.evidence, priorDraft }
const selection = await ask(refs.instruction + ' ' + diagnosis.coordinates,
  { ...input, menu: inquiry.menu, memory: refs.memory })
const prompt = [inquiry.analysisInstruction, diagnosis.coordinates, diagnosis.analysis, diagnosis.format]
const answer = diagnosis.read(await ask(prompt.join(' '), {
  ...input, history, expanded: inquiry.expand(selection), assessment: refs.assess(selection),
}))
const result = await checkInIsolation(answer?.patch)
return result.passed ? patchVerified(answer?.review) : patchRejection(result.reason, answer?.review)
```

`diagnosis.read` 可接收已解析的对象、JSON 对象原文，或一段说明后位于末尾的唯一 `json` 代码块。多份候选、损坏的 JSON 或多余的顶层字段都会被拒绝。`cause` 放在 `hypothesis` 内。解析得到的提议仍须经过检查器校验和测试。

上例中，`diagnosis.evidence` 把补丁的第 32 行映射回原文件第 30 行，`+1` 表示新增内容的第一行。模型可在 `hypothesis.cause` 中引用最近一次观测的事件编号，并简述原因。编号从 1 起。有 `failure.firstEvent` 时只能引用该编号及以后的事件。只有 `assertion` 位置时应省略原因。无效引用会丢弃本次解释。读取旧回执若发现引用早于失败断言，保留实测结果并丢弃解释。编号有效仅能证明事件发生过。截断、重复调用和未跟踪的代码都可能影响判断。宿主传入的诊断格式无效时，接口会在调用模型前抛错。

### 让模型核实历史补丁

配置 `calibratePatches: true` 后，自动召回的 `patchSupport` 会标明请求文本指纹是否相同（`sameRequest`）、目标文件摘要是否相同（`sameVersion`）。即使二者都相同，依赖、配置和测试也可能变化。相同优先级的当前补丁按可核实的复用成功次数减失败次数排序，再比较时间。反馈只归给本轮实际展示的记录。优先匹配同一请求。用户换个说法时，内置 `mindmem_check` 必须能唯一匹配同一项目、原文件、检查配置和候选文件的摘要，才计入该编辑的复验结果。结果只代表这次检查。无此凭据的工具仍要求相同请求和工具参数。检查期间文件变化、无法确认或有多条同等匹配时跳过。

`passes` 包括原始验收及记录的可信复查。两次被拒的改动同时保留时，`failures` 计两次检查。对通过的编辑，`failures` 是已知失败的下限，同一编辑同时有反例和失败反馈时取较大值。旧库未区分来源的统计不计入这两项。旧记录处于待复核状态时仍需重新验收。启用校准后，超时和没有明确拒绝回执的错误不计为失败。关闭校准时沿用普通工具报错会暂停推荐的行为。是否保存失败草稿仍由 `learnPatchFailures` 控制。

启用诊断时，检查器的 `observation` 要求文件版本和检查配置相同。缺少配置摘要的回执要求相同请求和文件版本。对已通过的修改，`patchSupport.matchingRange` 可以在当前窗口内定位移动后的原始行。适用性仍由模型判断。有失败证据时省略 `tentativeCondition` 和 `tentativeCause`。通过检查不证明模型对原因的解释。错误假设可用于当轮重试，并在启用诊断时用 `memory list` 复查。同一原文件和检查配置下连续两稿被拒，且第二稿的诊断依据与第一稿的实测失败完全一致时，校准召回才可展示 `tentativeMistake`。模型仍须对照两次失败核实这个推测。

有历史记忆时，宿主可在选读步骤使用 `inquiry.assessmentInstruction`，把记忆原文、当前带行号源码和可读菜单同时交给模型。用 `inquiry.assess(selection, memory, numberedLines)` 检查可选建议。模型给出 `reuse`、`adapt` 或 `discard`，并引用记忆原文和当前指定行各 3–160 个 UTF-16 码元。缺失或错误引用会丢弃建议，合法的选读仍能使用。引用匹配只说明文字存在。让起草模型结合选读结果和实测失败再做判断，任何建议都不能触发执行或代替回归检查。

如果模型容易改写引文，可以调用 `const refs = inquiry.references(memory, numberedLines)`。选读时用 `refs.instruction`，把记忆字符串换成 `refs.memory`，同时提供当前源码和片段菜单。除 `read` 外，模型可返回 `{"assessment":{"decision":"adapt","evidence":2,"line":123}}`。`evidence` 引用记忆片段编号，`line` 引用当前源码行号。把完整响应交给 `refs.assess(response)` 取建议，再交给 `inquiry.expand(response)` 取选读源码。宿主可以将原始记忆、建议和补充源码一并给起草模型。只允许提供获准发送的内容。选读时从前 8000 个 UTF-16 码元中提供至多 96 段。建议引用选中片段和当前行去掉首尾空白后的前 160 个码元，仍需核对周边代码。

同一轮中途改需求会停止本轮的补丁建档和反馈。校准模式注入前会再核实影响结果的反例是否可用。

### 在可信项目之间复用

在可信的宿主配置中给 MindMem 设置以下字段。两个目录必须共用一个 DSH 存储和可读取的会话记录。请用实际会话中的规范绝对路径替换示例路径。

```yaml
postTurnLessons: true
directLessonLimit: 6
lessonLinks:
  - from: /work/service-a
    to: /work/service-b
```

跨项目对比内置检查器的成败记录时，在目标项目私有配置中使用 [`learnFrom`](repair.zh-CN.md)。它只授权回归经验，独立于 `lessonLinks`。

只有目标目录可以借用指定来源的经验。链接不传递，不包含手动笔记、普通用户原话、已知文件过期或待复查的经验。每条可借用的经验必须有唯一的成功调用。来源目录中的原文、命令和参数可能进入目标模型请求和会话日志。仅在允许共享这些内容的项目间配置。删除链接或来源记录只影响后续访问。借用的经验标有 `relatedProject`，不写回来源反馈，不能通过目标项目的记忆管理指令操作。目标项目新执行的成功方法可以形成独立的本地经验。

开启直接读取后，如果核验通过的执行经验数量不超过上限，每次符合条件的请求都可能直接包含这批历史经验，包括与当前任务无关的条目。主模型负责取舍。用户记忆仍按原规则筛选。选择器输出无效时跳过用户记忆，直接读取的执行经验仍在剩余时间内接受核验和已配置的预检。超过上限时恢复模型预选。所有路径仍受原文复核、拒绝记忆设置和输出预算约束。

<a id="model-experience"></a>
## 模型体验

### 项目记忆召回

#### 模型看到的内容

需要模型筛选时，插件通过当前模型单独发起一次请求，选择适用的记忆并建议摘录一段原话。辅助输入以 `plugin:mindmem/request` 记录。主请求会收到已写入日志的 `mindmem` 消息，包含标为不可信数据的原话和来源位置。选择器逐项匹配问题的对象和属性，选择中间环节的证据。主模型需要核对名称和日期，证据不全时说明未知之处。索引提示可以省略原话里的具体值。主模型可以依据相关原话回答问题或应用偏好，原话不能授权执行操作。接受自动更新建议后，插件会向主模型提示等待写入的状态。查看列表时会明确要求展示键和原话。无法回查的来源不参与召回。选择失败时主请求仍可继续。

#### Token 影响

每次符合条件的直接文本输入可能增加一次选择请求、一段有长度限制的召回文本和一次后续整理请求。开启证据筛选的只读轮次还可能多一次模型请求。管理指令不调用选择器。只读轮次省略写入说明，没有可见记录时跳过选择。示例允许辅助调用最多输出 4,096 个 token，选择及回查最长 30 秒。推理模型有可能在生成 JSON 前就用完预算。

#### KV Cache 影响

主请求在可复用的前缀后追加证据。历史消息在上下文压缩前仍然可见。

<a id="known-limitations-and-deferred-work"></a>
## 已知限制与延期工作

此配置使用当前模型和有容量限制的用户记录。它不含论文训练权重、完整对话档案或多角色访问控制。

- 使用私有 DSH 主目录，同一时间只用一个宿主写入。记忆以明文保存在本地。当前配置的模型会收到选择请求和召回的证据。敏感过滤检测常见凭据格式与赋值模式（如 `sk-...`、PEM 块、带密码 URL、`password: ...` / `api_key=...`），不会误拦讨论 `JWT token` 或 `bearer token` 的正常开发对话，并在交互与无界面模式下均明确拒绝含凭据的 `memory` 指令。处理敏感任务时请关闭插件。默认开启 `autoExtract`，模型判断哪些用户消息含长期有效的项目信息。设为 `false` 可关闭用户事实的自动写入。识别到“请勿保存这段对话”或“skip storing this conversation”等拒存要求时，插件会跳过自动写入。只支持本地根会话，排除目录已切换的会话、远程执行和子会话。模型可能漏选或误判偏好，可以通过指定键名更正。记忆不能授予权限。

## 来源

公开问答脚本与桌面插件分开，仓库提供题集划分、复现脚本和实测汇总，逐题记录只留在本地。用户会话、模型权重和运行凭据不在仓库内。

测试适配器 `tests/fixtures/mock-adapter.ts` 取自 [DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness/blob/bb6cdc38265d7e445b9ae6e18ff025cc918a9b87/packages/core/agent-loop/tests/mock-adapter.ts)，保留其 [MIT 许可](../LICENSES/DeepSeek-MIT.txt)。
