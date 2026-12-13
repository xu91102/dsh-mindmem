# MindMem for DSH

MindMem 是给 [DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness) 使用的独立记忆插件。你可以在一个会话中保存项目约定，在同一目录的新会话中沿用它，并通过 `/memory show` 找到原始消息。插件默认按项目隔离，仅手动设置的全局偏好能够跨项目使用。

**隐私提示**　索引在本地以明文保存。开启召回后，当前配置的模型服务会收到候选内容，选择请求和注入的内容会进入会话日志。请勿记入密钥或其他秘密。

## 构建与使用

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

把已安装的 DSH JavaScript 入口文件作为参数传给冒烟测试。它会在隔离的临时目录中运行四次 CLI，用固定回复验证跨进程记忆、仅确认写入以及切换项目目录后的隔离。测试结束后移除自身临时目录。

```sh
npm run smoke -- /path/to/@deepseek-ai/dsh/lib/bin.js
```

在装有 DSH 桌面版的 Windows 电脑上也可以用桌面程序自带的运行时验收。将示例路径替换为实际位置。命令在无界面模式下测试已构建的插件，不安装或替换个人配置。设置 `DSH_MINDMEM_MODEL` 后，还会在测试中加载指定的本地向量模型。

```powershell
npm run smoke -- --desktop "C:\Program Files\DSH\DeepSeek Harness.exe"
```

构建产物通过宿主入口解析 `@deepseek-ai/dsh-session-store`，共享 DSH 正在使用的会话实例。升级宿主或变更安装目录后，请先运行上面的测试。

### 管理记忆

在 DSH 交互界面输入 `/memory` 查看已核验的记忆，用 `/memory search build` 按相关性检索，使用 `/memory show lesson:build` 查看原文和出处，用 `/memory forget lesson:build` 遗忘记录。这些命令在本地执行，不调用模型。命令日志会记录输入与输出，请勿输入秘密。

用 `/memory set global:language 优先使用中文` 设置跨本地项目的偏好，用 `/memory set lesson:build 打包前先生成类型` 保存本目录经验，用 `/memory set package 使用 pnpm` 记录本目录约定。同名覆盖即可编辑。只有手动写入的全局记录可以跨目录使用。三层记忆共用 DSH 主目录和保留期限。

在无界面模式下省略斜杠。每条管理指令单独作为用户消息发送，主模型会收到操作状态。设置同名键会在本轮成功结束后替换旧记录。列表在上下文预算内返回通过核对的原话。遗忘指令在处理时立即删除对应的键，历史会话日志、之前注入的文本和备份仍保留。停用插件也会保留数据库。

| 配置项 | 作用 |
|---|---|
| `modelDirectory` | 从 `DSH_MINDMEM_MODEL` 读取可选的本地模型目录。留空时仅用关键词排序。 |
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
| `timeoutMs` | 限制记忆选择和来源回查的耗时。 |

<a id="understand-the-implementation"></a>
## 实现原理

要启用向量排序，请从 [BGE-small-zh 固定版本](https://huggingface.co/Xenova/bge-small-zh-v1.5/tree/75c43b069aac4d136ba6bc1122f995fedcfd2781) 取得 `tokenizer.json`、`tokenizer_config.json` 和 `onnx/model_quantized.onnx`，按文件名平放到模型目录。插件核对每个文件的摘要，在本地运行 ONNX。目录无效时启动报错。缺少向量的旧记录仍会参与关键词匹配。

每轮成功后，串行队列为摘录生成向量，跳过原文完全相同的自动新增建议，并清理本次写入层的过期记录。读取和关闭会等待队列完成。过期的修改请求无法覆盖较新的记录。插件根据向量相似度和每条记录覆盖的查询词比例排序，再交给模型选择。查询词在可见记录中出现得越少，权重就越高。同分时优先使用近期记录。

选择器分别读取[附录 A](https://arxiv.org/pdf/2611.16223#page=11)中有记录的状态维度和排序后的候选原文。允许写入时提供全部 40 个维度。手动写入的内容兼作提示。插件在提供提示和排序前逐条核验来源。选择器提出本轮回复建议，分别选择状态和候选原文。选中的状态可以关联首轮候选以外的事件。插件先校验全部引用，再按选择顺序保留每个维度的前 8 条不同记录。超限时舍弃建议和模型提议的写入。未知引用会使整次选择失效。注入前，插件对选中的来源再次核对会话、序号、时间、原文范围和摘要，并复查版本。共享条目还须匹配手动全局设置。主模型按时间顺序收到证据，只有选中的来源全部可用且预算允许时才附带建议和关联状态。本轮建议不会成为历史事实。

只有成功结束的轮次才能提交已进入会话的用户原话。以“记住”或“remember”开头的明确声明即使选择器失败也可以保存首句。声明后单独要求“仅回复收到”时，选择器仍可识别更正所用的旧键，插件会从主回答请求中省略召回原话和建议。注入内容和助手回复均不能作为证据。示例配置下，同层累计 10 条新记录后，自动写入可以触发异步整理，使用最近至多 20 条经核对的记录。整理结果可关联多条原文。若来源版本发生变化，插件会放弃过期的整理结果。删除或替换来源后，关联摘要在下一次读取时失效。全局偏好不参加整理。

独立的[研究脚本](research/)在 DSH 之外运行。在 Python 3.12 环境中安装 `research/requirements.txt`，把[指定版本的评测仓库](https://github.com/mem0ai/memory-benchmarks/tree/4b61c5d31b9c668a12b4f5e78064248a02c82d2b)加入 `PYTHONPATH`。在 `research/` 下运行 `python -m unittest discover` 和 `python train.py --smoke` 做离线检查。正式训练需要人工核验的样本，评测 MemReal-Bench 需要单独取得数据集。冒烟测试使用合成数据。

调用 `snapshots.build`，传入整理器和向量服务，生成指定角色的样本。处理对话前先按角色可见性和时间过滤。每次评测前完成剩余记录的整理，直接提问复用同一段历史，省略近期场景。[离线示例](research/test_snapshots.py)展示了输入字段，并检查模型请求是否排除了不可见对话和评分标签。

`benchmark.py` 测量本地 BM25 的来源覆盖率。`run_public.py` 替换公开评测程序的记忆客户端，使用 `BENCH_MODEL` 和 `BENCH_API_KEY` 将公开对话发送到 `BENCH_BASE_URL`。让多个进程和重试任务共享同一份 `--ledger` 文件和相同的 `--max-new-requests` 额度。对话请求和向量请求都在发送前扣减额度。输出目录以明文缓存回复，更换模型、输入或提示词时请使用新目录。

`--policy strict` 使用原始主动问答协议。`bounded` 仅在推理时保留每个维度最多 8 条通过校验的记录。`adaptive` 允许公开评测的答题模型在直接查事实或选择结果合法但为空时读取初始候选。检测到推断意图或初始候选为空时，按时间顺序分批整理状态并主动召回。不同策略分目录保存。`requests` 记录请求摘要和缓存命中情况，`calls` 只统计新请求。桌面会话和训练均不使用公开问答的分流规则。

<a id="model-experience"></a>
## 模型体验

### 项目记忆召回

#### 模型看到的内容

插件通过当前模型单独发起一次请求，选择适用的记忆并建议摘录一段原话。辅助输入以 `plugin:mindmem/request` 记录。主请求会收到已写入日志的 `mindmem` 消息，包含标为不可信数据的原话和来源位置。选择器逐项匹配问题的对象和属性。索引提示可以省略原话里的具体值。主模型可以依据相关原话回答问题或应用偏好，原话不能授权执行操作。接受自动更新建议后，插件会向主模型提示等待写入的状态。查看列表时会明确要求展示键和原话。无法回查的来源不参与召回。选择失败时主请求仍可继续。

#### Token 影响

每次符合条件的直接文本输入可能增加一次选择请求、一段有长度限制的召回文本和一次后续整理请求。管理指令不调用选择器。只读轮次省略写入说明，没有可见记录时跳过选择。示例允许辅助调用最多输出 4,096 个 token，选择及回查最长 30 秒。推理模型有可能在生成 JSON 前就用完预算。

#### KV Cache 影响

主请求在可复用的前缀后追加证据。历史消息在上下文压缩前仍然可见。

## 已知限制与延期工作

此配置使用当前模型和有容量限制的用户记录。它不含论文训练权重、完整对话档案或多角色访问控制。

<a id="known-limitations-and-deferred-work"></a>

- 使用私有 DSH 主目录，同一时间只用一个宿主写入。记忆以明文保存在本地。当前配置的模型会收到选择请求和召回的证据。插件过滤常见凭据格式，无法识别所有未标记的秘密。处理敏感任务时请关闭插件。自动学习要求输入包含中英文长期意图标记。只支持本地根会话，排除目录已切换的会话、远程执行和子会话。模型可能漏选或误判偏好，可以通过指定键名更正。记忆不能授予权限。

## 来源

实现参考 [MindMem 论文](https://arxiv.org/abs/2611.16223)。选择和整理使用当前 DSH 模型。公开问答脚本与桌面插件分开，仓库不包含用户会话、原始测评数据、模型权重或运行凭据。

测试适配器 `tests/fixtures/mock-adapter.ts` 取自 [DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness/blob/bb6cdc38265d7e445b9ae6e18ff025cc918a9b87/packages/core/agent-loop/tests/mock-adapter.ts)，保留其 [MIT 许可](LICENSE)。
