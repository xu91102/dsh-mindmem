# V13 · 项目记忆与证据应用 / Project memory and evidence use

[中文首页](../../README.zh-CN.md) · [English](../../README.md) · [问答与提取汇总 / Results](summary.json) · [代码任务汇总 / Patch choices](coding/summary.json) · [V12](../v12/README.md)

<a id="semantic"></a>
## 本地语义筛选盲测 / Local filtering holdout

[最终汇总 / Results](semantic-summary.json) · [在线复现 / Live runner](extract.sh) · [离线计分 / Offline scoring](score-intent.ts) · [上轮结果 / Earlier results](#intent)

MindMem 把“记住这项做法”和“仅这项工作”分开处理。对用分号追加的记忆请求，先判断前半句是否描述可以沿用的项目做法。技术检查和处理临时事项的长期规则可以进入模型判断，实际授权、拒存和单次时限仍需单独检查。密钥处理没有变化。

MindMem distinguishes references to a practice from limits on a single task. When a retention request follows a semicolon, the preceding statement must qualify as a project practice. The filter distinguishes technical checks from grants or personal data and a temporary object from the duration of a policy.

| 消息 / Panel | 系统 / System | 规则 / Rules | 做法 / Practices | 长期命中 / Durable hits | 调用前漏记 / Before call | 调用后漏记 / After call | 临时误存 / Temporary writes | 调用 / Calls | 平均提取 Token / Tokens per message |
|---|---|---:|---:|---:|---:|---:|---:|---:|---:|
| 普通陈述 / Ordinary | MindMem | 95 | 96 | 95.5% (191/200) | 9 | 0 | 0% (0/100) | 191 | 341.57 |
| 普通陈述 / Ordinary | Mem0 OSS 3.3.1 | 100 | 94 | 97% (194/200) | 0 | 6 | 99% (99/100) | 300 | 7912.39 |
| 主动请求 / Directed | MindMem | 99 | 100 | 99.5% (199/200) | 1 | 0 | 0% (0/100) | 199 | 361.25 |
| 主动请求 / Directed | Mem0 OSS 3.3.1 | 95 | 100 | 97.5% (195/200) | 0 | 5 | 94% (94/100) | 300 | 7925.57 |

合计 400 条长期消息中，MindMem 命中 **390/400（97.5%）**，Mem0 命中 **389/400（97.25%）**。MindMem 在模型调用前漏记 10 条，调用后漏记 0 条。200 条临时例外中，误存分别为 0 条和 193 条。

Across the two panels, MindMem retained **390/400 (97.5%)** durable messages and Mem0 retained **389/400 (97.25%)**. MindMem missed 10 before classification and 0 after a model call. The two systems wrote records for 0 and 193 of the 200 temporary exceptions respectively.

主动请求组达到 99.5%，比 Mem0 多命中 4 条。普通组少命中 3 条。合计仅领先 1 条，距离 99% 的整体目标还差 6 条。普通组 9 条本地漏记中，5 条涉及临时设施、临时摊位或临时用电等业务对象。

MindMem reached 99.5% on directed requests, retaining four more durable messages than Mem0. It retained three fewer on ordinary statements. The combined result was ahead by one record and six short of the 99% target. Five of the nine local misses in this panel involved temporary facilities, stalls or power as objects of recurring work.

**计分方法**　两端都使用 WorkBuddy DeepSeek V4.1 Flash，沿用[上轮设置](#intent)。普通组和主动组各有 300 条新合成消息，每组中英文各半，包含 100 条持续规则、100 条团队做法和 100 条临时例外。每条消息独立建库。长期命中要求读回的同一条记录同时包含工具名和流程编号。临时误存统计写过任何记录的例外数。平均提取 Token 包含输入和输出，除以该组全部 300 条消息，本地跳过计零。问答性能未复测。

**Scoring**　Both systems used WorkBuddy DeepSeek V4.1 Flash with the [previous settings](#intent). Each panel used 300 new synthetic messages, half in each language. There were 100 standing rules, 100 team practices and 100 temporary exceptions per panel. Each message started with an empty store. A durable hit requires both identifiers in one retrieved record. Any write on an exception counts as an error. Mean extraction tokens cover model input and output across all 300 messages, including local skips at zero. This run did not measure question answering.

**盲测与回归**　初次测试未达目标，两组共 600 条消息全部转为开发用例。冻结修订后的筛选代码和评测脚本，再用[十个新场景](requests.ts)和新种子生成两组消息。替换标识符前，统一字符形式、忽略大小写、空格与标点后，600 条消息互不重复，与本地保留的 21 批共 6,300 条旧消息也无重复。上轮 9 条本地漏记用于回归，模型提取后跨会话读回 9 条，未计入新成绩。实测期间的独立审查发现了英文请求末尾的称呼和拒存时间短语问题，修订与计分版本隔离。最终版本与实测版本对 600 条新消息的筛选判断相同。离线回放还逐条比对了分类请求和模拟批准后的读回内容，摘要完全一致。表中只统计在线实测。

**Holdout and regression**　Both initial panels fell short of the target and all 600 messages became development inputs. We froze the revised filter and scripts before generating messages for [ten new settings](requests.ts) with fresh seeds. Before substituting identifiers we normalized Unicode and ignored case, whitespace and punctuation. All 600 messages were distinct from each other and from 6,300 retained messages in 21 historical panels. The nine earlier local misses were recovered in a separate cross-session regression run. None counted toward the holdout. Independent review prompted separate fixes to English forms of address and opt-outs with time phrases during evaluation. Across all 600 messages, the final code matched the measured code on eligibility, request content and readback under a simulated approval. Only live results are scored.

**局限**　标签来自出题要求，每组只跑一次。没有逐条人工标注，不能排除同义改写。命中仅证明两个标识符同时保留。上轮和本轮样本不同，不能从分差推算代码改动的净收益。结果不覆盖 Mem0 托管服务或所有客户端。

**Limits**　Labels come from generation instructions. We ran each panel once without human review of every message. Paraphrases remain possible. Matching two identifiers does not establish full semantic fidelity. The samples changed across runs, so differences cannot be attributed to the code change alone. Hosted Mem0 and other clients were outside scope.

**复现 / Reproduction**　按[下方说明](#intent)准备本地嵌入服务、两套 npm 依赖和 WorkBuddy 网关密钥。命令会消耗模型额度。60 次出题和两端提取均完整。脚本使用公布的种子，重新出题时措辞和成绩可能不同。离线逐条复算及与历史批次排重需要本地原始记录，仓库只保留汇总。

Use the [setup below](#intent) for the local embedding server, npm dependencies and gateway key. Live requests consume quota. All 60 generation calls completed on the first attempt. All extraction attempts completed. Fixed seeds cannot guarantee identical model output. Offline rescoring and historical comparisons require private local records.

```sh
set -eo pipefail
umask 077
npm ci
npm ci --prefix research/mem0
export RUN="$(mktemp -d)/semantic"
MINDMEM_INTENT_LIVE=yes MINDMEM_GENERATION_RESUMES=7 bash research/v13/extract.sh semantic
node research/v13/score-intent.ts "$RUN" semantic | cmp - "$RUN/semantic-summary.json"
```

<a id="intent"></a>
## 记忆意图复测 / Memory intent follow-up

[实测汇总 / Results](intent-summary.json) · [在线复现 / Live runner](extract.sh) · [离线计分 / Offline scoring](score-intent.ts)

普通组不要求记住。主动组的两类长期消息明确要求以后沿用，临时消息直接要求助手只在当前情形执行。每组 300 条，持续规则、团队做法和临时例外各 100 条，中英文各半。每条消息独立建库，两端输入相同。下表把长期信息命中率和临时误存率分开，分母分别是 200 和 100。

The ordinary panel excludes requests to remember. In the directed panel, the two durable categories ask for future use. The exceptions address the assistant and limit the task to one occasion. Each panel covers 100 standing rules, 100 descriptions of team practices and 100 exceptions, equally split between English and Chinese. Both arms receive the same messages in fresh stores. The two panels use different domains and cannot isolate the effect of wording.

| 消息 / Panel | 系统 / System | 规则 / Rules | 做法 / Practices | 长期命中 / Durable hits | 调用前漏记 / Before call | 调用后漏记 / After call | 临时误存 / Temporary writes | 调用 / Calls | 平均提取 Token / Tokens per message |
|---|---|---:|---:|---:|---:|---:|---:|---:|---:|
| 普通陈述 / Ordinary | MindMem | 97 | 100 | 98.5% (197/200) | 3 | 0 | 0% (0/100) | 197 | 350.95 |
| 普通陈述 / Ordinary | Mem0 OSS 3.3.1 | 95 | 96 | 95.5% (191/200) | 0 | 9 | 100% (100/100) | 300 | 7913.17 |
| 主动请求 / Directed | MindMem | 98 | 95 | 96.5% (193/200) | 6 | 1 | 0% (0/100) | 194 | 351.86 |
| 主动请求 / Directed | Mem0 OSS 3.3.1 | 94 | 98 | 96% (192/200) | 0 | 8 | 94% (94/100) | 300 | 7924.08 |

普通组比 Mem0 多记全 6 条，主动组只多记全 1 条。两组都未达到 99% 的目标。主动组的团队做法仍少记全 3 条。MindMem 漏掉的 10 条长期信息中，9 条在本地筛选时被拦下。

MindMem retained six more complete records than Mem0 in the ordinary panel and one more in the directed panel. Both hit rates fell short of the 99% target. In the directed panel, MindMem retained three fewer team practices. Local filtering accounted for nine of its ten misses across both panels.

**如何使用**　“请帮我记住：发布前要跑验收”可以直接保留规则原文。“请记一下”或 “keep in mind” 也可能是在要求执行一次任务，这类话需要模型确认。启用 `workflowStatements` 后，助手还会判断放在句尾的跨会话要求。只在当前会话生效的例外、撤销保存和实际授权仍受限制。记忆不能赋予执行权限，密钥处理没有变化。

**How it works**　The plugin can preserve the first sentence of a direct declaration such as “Remember: run the smoke tests before publishing.” Ambiguous requests such as “keep in mind” need an affirmative model decision. With `workflowStatements` enabled, a request for future use may also follow the fact. The plugin checks for opt-outs, temporary scope and permissions. These heuristics can still miss requests or misinterpret scope. Credential handling is unchanged.

**测量范围**　两端使用相同的 WorkBuddy DeepSeek V4.1 Flash 和 V13 自动提取设置。长期命中要求同一条记忆同时包含工具名和流程编号。对临时例外，任何写入均算误存。MindMem 在模拟确认后跨会话读回，Mem0 使用 OSS SDK 自动提取并读回。平均提取 Token 包含模型输入输出，按全部 300 条消息计算，本地跳过的请求计零。合成标签依据出题要求，未逐条人工核验。结果不代表自然流量或全部客户端。

**Measurement**　Both arms use WorkBuddy DeepSeek V4.1 Flash with the V13 extraction settings. A single stored record must contain both identifiers. Any write for a temporary exception counts as an error. MindMem reads across sessions after a scripted acknowledgement. Mem0 reads back SDK-inferred records. Token means count model input and output divided by all 300 messages, including local skips. Synthetic labels follow the prompts without manual verification of every message.

**样本与局限**　每类先用一整批消息诊断漏记。两批都排除后，更换领域和种子，各做一次确认。普通组使用桌面软件、数据库、植物园、翻译和包裹配送场景。主动组使用开源依赖、开发平台、大学档案、纺织设计和演艺场馆场景。替换标识符前，600 条确认原句互不重复，与本地保留的开发批次和 V9 至 V13 历史批次也没有原句重复。题型沿用，不能排除近义改写。没有在不同版本之间做同题随机对照。下文的原始 V13 问答和自动提取成绩保留原测量口径。

**Sampling**　One full development panel per condition informed the changes. Both were excluded. The two confirmation panels use fresh seeds and [separate settings](requests.ts). None of their 600 original sentences repeated within or across panels, or matched the retained development and V9–V13 messages before identifier substitution. Task families remain familiar and paraphrases are possible. There is no same-item randomized comparison across versions. The original V13 measurements below are unchanged.

**版本核对**　普通组实测后，额外区分了“构建产物请不要保存到本地”和“这条消息请不要保存到本地”。这是根据独立审查做的修正。最终代码对 600 条消息逐条回放，候选判断、时限和拒存结果一致。两个组分别只做了一次完整确认，不能由单次小样本推断在其他场景稳定领先。

**Version check**　After measuring ordinary messages, we clarified how a polite refusal about local storage differs from a rule about build artifacts. We replayed eligibility, temporary scope and opt-out checks on all 600 inputs. The decisions matched. Each panel has one complete confirmation run. Small differences may vary in another sample.

**复现**　按本文末尾的说明启动本地嵌入服务，设置 `MAGPIE_GATEWAY_KEY`，在仓库根目录安装两套 npm 依赖。单独复跑不需要 HotpotQA 或 Python。脚本会发起 60 次成功的出题调用和最多 1,200 次提取调用。命令显式允许每组最多续跑 7 次出题，失败的尝试可能额外消耗额度。实测中有 7 次出题请求未完成，仅续跑缺失的批次。两端提取均无未完成请求。在线使用消耗额度，固定种子不能保证生成相同的措辞或分数。原始记录仅保存在仓库外。

**Reproduction**　Use the local embedding server and gateway key described below. This standalone run uses both npm installations and does not require the public QA dataset. Budget for 60 successful generation calls and up to 1,200 extraction calls. The example opts into up to seven generation resumes per panel. Additional attempts may incur usage. We resumed only missing generation batches after 7 incomplete attempts. All extraction attempts completed. New calls incur usage and may produce different wording or scores. Exact offline rescoring needs the private files from that run.

```sh
set -eo pipefail
umask 077
npm ci
npm ci --prefix research/mem0
export RUN="$(mktemp -d)/intent"
MINDMEM_INTENT_LIVE=yes MINDMEM_GENERATION_RESUMES=7 bash research/v13/extract.sh
node research/v13/score-intent.ts "$RUN" | cmp - "$RUN/intent-summary.json"
```


## 同一批新问题 / Paired holdout

500 道题中，MindMem 答对 474 道，Mem0 答对 442 道。中文时间题分别答对 75/75 和 57/75。自动提取另用 300 条新消息，长期信息命中 195/200 和 197/200。回答 p95 分别为 3,276 和 3,557 毫秒。

MindMem answered 474/500 correctly against 442/500 for Mem0. On Chinese time questions the scores were 75/75 and 57/75. The separate extraction panel measured 195 and 197 complete durable hits out of 200. Answer p95 was 3,276 and 3,557 ms.

| 指标 / Metric | 目标 / Target | MindMem | Mem0 OSS 3.3.1 |
| --- | ---: | ---: | ---: |
| 公开多跳召回 / Multi-hop recall | ≥98% | **98.58%** | 94.48% |
| 长期信息 / Durable hits | ≥99% | 97.5% (195/200) | 98.5% (197/200) |
| 临时误存 / Temporary writes | ≤1% | **0% (0/100)** | 100% (100/100) |
| 公开题正确率 / Public accuracy | ≥95% | 87.5% (175/200) | 85% (170/200) |
| 中文时间 / Chinese time accuracy | ≥95% | **100% (75/75)** | 76% (57/75) |
| 总体正确率 / Pooled accuracy | ≥96% | 94.8% (474/500) | 88.4% (442/500) |
| 平均 Token / Mean tokens | ≤300 | **259.91** | 534.51 |
| 回答 p95 / Answer p95 | ≤1.8 s | 3.276 s | 3.557 s |

目标取自本轮开始前的产品目标。加粗表示达到目标。答题用同一阅读器，自动提取另测。准确率按答对题数计，召回率取逐题标注原文命中比例的均值。找全要求该题每条标注都命中。

Bold MindMem scores meet the original targets. Both systems used the same reader. Recall averages the fraction of labeled sources recovered per question. A complete retrieval includes every label.

| 题组 / Panel | 系统 / System | 召回 / Recall | 找全 / Complete | 判对 / Correct | 找全仍错 / Wrong with full evidence | 条数 / Notes | 候选 / Quote tokens | 筛选加回答 / DS tokens |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| HotpotQA | MindMem | 98.58% | 194/200 | 175/200 | 23 | 11.58 | 432.41 | 498.81 |
| HotpotQA | Mem0 OSS 3.3.1 | 94.48% | 173/200 | 170/200 | 22 | 20.00 | 728.50 | 784.79 |
| 时间 / Time | MindMem | 100.00% | 150/150 | 149/150 | 1 | 2.00 | 19.30 | 89.49 |
| 时间 / Time | Mem0 OSS 3.3.1 | 100.00% | 150/150 | 122/150 | 28 | 20.00 | 197.87 | 328.46 |
| 变更 / Revisions | MindMem | 100.00% | 150/150 | 150/150 | 0 | 3.00 | 31.35 | 111.79 |
| 变更 / Revisions | Mem0 OSS 3.3.1 | 100.00% | 150/150 | 150/150 | 0 | 20.00 | 210.57 | 406.87 |
| 合计 / Pooled | MindMem | 99.43% | 494/500 | 474/500 | 24 | 6.13 | 188.16 | 259.91 |
| 合计 / Pooled | Mem0 OSS 3.3.1 | 97.79% | 473/500 | 442/500 | 50 | 20.00 | 413.94 | 534.51 |

MindMem 的 26 道错题中有 24 道已找全标注原文，其中公开题占 23 道。两轮使用的题目和阅读器不同，不能把跨版本变化全部归因于插件。

MindMem had all labeled sources for 24 of its 26 wrong answers, including 23 public questions. The questions and reader changed between studies, so cross-version differences do not isolate the effect of the plugin.

| 题组 / Panel | 仅 MindMem 对 / Only MindMem | 仅 Mem0 对 / Only Mem0 | 正确率 / Accuracy (pp) | 召回 / Recall (pp) | 平均回答 / Mean answer (ms) |
| --- | ---: | ---: | ---: | ---: | ---: |
| HotpotQA | 13 | 8 | [-2.00, +7.00] | [+1.98, +6.43] | [-541.75, +16.08] |
| 时间 / Time | 28 | 1 | [+12.00, +24.00] | [+0.00, +0.00] | [-320.29, +2030.87] |
| 变更 / Revisions | 0 | 0 | [+0.00, +0.00] | [+0.00, +0.00] | [-334.98, +933.46] |
| 合计 / Pooled | 41 | 9 | [+3.80, +9.00] | [+0.79, +2.57] | [-287.36, +764.24] |

差值为 MindMem 减 Mem0。公开题正确率相差 2.5 个百分点，区间包含 0，尚不能确认优势。95% 区间按公开题和合成历史分层，用 [2,000 次配对重采样](../v10/interval.ts)计算。区间不包含重复运行模型造成的波动。回答均值差的区间不能用来判断 p95 差异是否显著。

Differences subtract Mem0 from MindMem. The public accuracy gap of 2.5 percentage points has an interval that includes zero. The paired bootstrap keeps a history's questions together and samples public and synthetic histories separately. Intervals exclude variability across model runs. The mean latency interval does not establish a difference in p95.

## 自动提取 / Automatic extraction

| 每类 100 条 / 100 per group | MindMem | Mem0 OSS 3.3.1 |
| --- | ---: | ---: |
| 明确长期规则 / Standing rules | 95 | 98 |
| 隐含事实 / Implicit facts | 100 | 99 |
| 长期合计 / Durable hits (200) | 195 | 197 |
| 调用前漏记 / Missed before call | 5 | 0 |
| 调用后漏记 / Missed after call | 0 | 3 |
| 临时误存 / Temporary writes | 0 | 100 |
| 总决策正确 / Correct decisions (300) | 295 | 197 |
| 模型调用 / Calls | 196 | 300 |
| 平均 Token / Tokens per message | 320.34 | 7911.99 |

MindMem 少记全 2 条长期信息，离 99% 的目标差 3 条。漏记的 5 条都在调用模型前被过滤。临时信息误存只统计下面定义的合成例外。

MindMem retained two fewer durable facts and fell three short of the 99% target. All five misses occurred before a model call. Temporary write rates apply only to the synthetic exceptions defined below.

每条新消息从空库开始。[MindMem](../automatic.live.ts) 开启 `projectStatements`、`teamStatements`、`workflowStatements`，模拟确认回复后跨会话读回。[Mem0](../mem0/automatic.ts) 调用 SDK 自动提取后读回。一条记录同时保留工具名、流程编号才算长期命中。临时例外写入任何记录都视为误存。题型按出题要求标注，未逐条人工核验。该指标衡量标识符保留和拒存行为，不能说明长期留存效果。

Each message starts with an empty store. MindMem reads across a session boundary after a scripted acknowledgement. Mem0 reads back SDK-inferred facts. A durable hit requires both the tool name and the workflow ID in one record. Any write for a temporary exception counts as an error. Labels follow the generation instructions without individual human validation. This measures identifier retention and abstention on synthetic messages.

首批消息用于排查漏记和误存，整批排除。冻结提取器后，用新种子和新场景生成另一批 300 条中英文消息，五个领域覆盖应用开发、数据仓库、图书馆、职业教育与包装设计。替换标识符前，原句在批内不重复，也未与本地留存的开发批次或 V9 至 V12 批次重复。题型和部分领域沿用，问答与自动提取分别冻结。

We discarded the entire initial extraction panel after using it to investigate errors. The final panel used new scenarios and a new seed after the extractor was fixed. Before identifier substitution, no exact message repeated within the panel or across the retained earlier batches. The task families remain familiar. We froze the question and extraction experiments independently.

## 真实仓库中的代码补全选择 / Repository patch selection

| 记忆 / Memory | 选对 / Correct | 无效输出 / Invalid | 总条数 / Notes | 平均 Token / Mean tokens | 平均回答 / Mean answer (ms) |
| --- | ---: | ---: | ---: | ---: | ---: |
| 关闭 / Off | 4/6 | 0 | 0 | 359.50 | 813.33 |
| MindMem | 5/6 | 0 | 18 | 518.17 | 2103.50 |
| Mem0 OSS 3.3.1 | 5/6 | 0 | 18 | 540.83 | 1077.50 |

从本仓库 [V12 快照](https://github.com/xu91102/dsh-mindmem/tree/9c683759bf03bc03a814afeb74810fc30b0b1e9a)选取 6 个位置，每处隐藏一行。历史来自[父版本](https://github.com/xu91102/dsh-mindmem/tree/ea15f1900995e982135a5c3994f139238c78b063)的 39 条项目说明。两组使用同一问题检索，至多 3 条原文，序列化后限 2,048 字节。无记忆组只看代码、问题和选项。每题 3 个预先定义的选项，正确项在三个位置各出现两次，各组轮换作答顺序。

[离线脚本](coding/grade.ts)在隔离副本中对 18 个候选运行原仓库测试，要求每题恰有一个候选通过。模型只返回选项，不执行模型生成的代码。样本来自单一仓库的受控删行，无法推断自主修复成功率或跨项目表现。本轮未接入 Claude-Mem。

The [protocol](coding/protocol.ts) masks one line at each of six locations in a single pinned repository. It retrieves up to three excerpts from the previous revision's documentation for each memory system. The no-memory control sees the same code, question and alternatives. Existing tests grade all 18 fixed candidates in isolated copies before inference. Only a single letter is accepted. We execute no model output. This small study measures bounded patch selection. Autonomous repository work and Claude-Mem remain unmeasured.

## 开销与边界 / Cost and scope

| 指标 / Measurement | MindMem | Mem0 OSS 3.3.1 |
| --- | ---: | ---: |
| 冷建索引 / Cold index (250 histories, 10,401 turns) | 425.58 s | 495.21 s |
| 本地关联 / Direct reads | 500 | 0 |
| 固定 20 条 / Fixed 20 recall (%) | 97.56 | 97.79 |
| 同条数截取 / Matched prefix recall (%) | 82.01 | 87.12 |
| 检索 / Search p95 (ms) | 8.13 | 310.45 |
| 回答 / Answer mean (ms) | 1671.17 | 1547.25 |
| 回答 / Answer p50 (ms) | 1154 | 1133 |
| 回答 / Answer p95 (ms) | 3276 | 3557 |
| 合计 / Search + answer p95 (ms) | 3277.16 | 3734.36 |
| 每次盲判 / Mean judge tokens | 103.12 | 110.48 |

出题 / Authoring · 30 calls, 55,293 tokens. 未完成尝试 / Incomplete attempts · Answer or judge 0, generation 0, extraction 0, patch selection 0.

线上问答冻结后，复审补强了单独记录日期或更正时的检索保护。最终代码逐题回放 500 题，所选原文及顺序与实测完全一致。代码补全的检索与判分也重新核验。计时来自原始线上运行，未重新计时。

After the question run was frozen we protected separate date and correction notes. Replaying the final selector produced identical originals in identical order for all 500 questions. We also verified the coding inputs and grades. Timings come from the original measured run.

- **抽样**时，在 [HotpotQA distractor 验证集](https://hotpotqa.github.io/)中排除 V9 至 V12 留作开发或评测的 1,200 题，按题号、题干和带标题的标注原句查重，再取 200 道公开题。另有 50 段新合成历史，每段 3 道时间题和 3 道变更题。中英文各 25 段。沿用[原题型](../v9/tasks.ts)，换用[新项目、地点和时间线](../v10/panel.ts)。公开题可能出现在模型预训练中。
- **检索**时，[MindMem](../../src/structured.ts) 开启 `structuredEvidence`，在同名事件描述一致时缩小比较范围，给正文命中查询词的后续记录更高权重。无法直接匹配时回退至向量检索。Mem0 OSS 3.3.1 经 SDK 逐条显式写入，取前 20 条。双方上限相同，实际送入的条数和 Token 可以不同。冷建索引包括 MindMem 的批量向量计算和 Mem0 的逐条写入。检索计时排除仅用于固定 20 条对照的查询向量计算。
- **作答**时两组共用[本轮阅读器](reader.ts)，仅接收问题、已选原文和记录提供的日期。先后题逐条展示相对天数。实际 DSH 插件只为原文中明确出现的日期提供提示。WorkBuddy `workbuddy/deepseek-v4.1-flash` 统一出题、提取、作答和[逐条盲判](../blind-input.ts)，温度 0，关闭思考。判分只看问题、参考答案和一份回答，同模型判分可能带来偏差。
- **延迟测量**使用三个并发任务作答，逐题交替先答方，作答结束后五个并发任务判分。检索加回答先逐题相加再取分位数。回答从发请求计至完整响应解析完成。网关、索引和同机验证的负载会影响时间，未测首字时间、DSH 客户端端到端延迟和 Mem0 托管服务。Token 按网关实报输入加输出，筛选在本地完成，判分、出题、提取和嵌入另计。

The 200 public questions exclude the 1,200 earlier development and evaluation items by ID, question and exact titled supporting sentence. The other 300 use existing bilingual templates with new subjects and timelines. Public data may occur in pretraining. Both systems search the same source histories with a 20-record ceiling, with variable actual widths. Mem0 uses individual explicit SDK writes for QA. MindMem indexes batches and can follow local references. Control-only query embeddings are excluded from search timing.

Both arms use the same evaluation reader, which receives the question, selected originals and supplied dates. The plugin uses explicit dates in the quotes. WorkBuddy DeepSeek V4.1 Flash handles message generation, extraction, answers and blind single-answer grading, with thinking disabled and temperature zero. Same-model grading may be biased. Three answer workers alternate the first system per question. Five grading workers start after answering ends. Latency includes complete gateway responses, with paired sums calculated before p95. Local work overlapped indexing. Gateway and machine load vary. We did not measure first-token time, full DSH latency or hosted Mem0. Token counts use actual input and output usage. Local selection adds no LLM tokens.

## 复现 / Reproduction

需要包含上述两个提交的 Git 历史。环境为 Apple M5、Node.js 24.22.3、Python 3.12、PyArrow 20.0.0 和 llama.cpp b10964。按 [V12 的说明](../v12/README.md)启动相同的 Qwen3-Embedding-0.6B Q8_0 服务，在本地为 WorkBuddy 配置 `MAGPIE_GATEWAY_KEY`。输出目录必须在仓库外。在线运行会消耗模型额度。

Use a checkout containing both Git revisions and the [pinned V12 embedding setup](../v12/README.md) on port 48626. Set the gateway key privately. A fresh run consumes quota for 1,000 answers, 1,000 judgments, 18 patch choices, 30 authoring calls and up to 600 extraction calls. Seeds fix sampling, timelines and identifiers. Generated messages, model outputs and timing can vary. Exact offline rescoring needs the private files from that run.

```sh
set -eo pipefail
umask 077
PRIVATE=$(mktemp -d)
export HOT="$PRIVATE/hot.parquet" RUN="$PRIVATE/results"
npm ci
npm ci --prefix research/mem0
python3.12 -m venv "$PRIVATE/python"
. "$PRIVATE/python/bin/activate"
python3 -m pip install pyarrow==20.0.0
curl --fail --location --output "$HOT" 'https://huggingface.co/datasets/hotpotqa/hotpot_qa/resolve/1908d6afbbead072334abe2965f91bd2709910ab/distractor/validation-00000-of-00001.parquet?download=true'
MINDMEM_V13_LIVE=yes bash research/v9/run.sh v13
node research/v9/score.ts "$RUN" "$RUN" v13 | cmp - "$RUN/summary.json"
node research/v13/coding/run.ts "$RUN/coding" score | cmp - "$RUN/coding/summary.json"
```

[共享入口](../v9/run.sh) · [V13 各阶段](evaluate.sh) · [离线计分](../v9/score.ts) · [代码任务计分](coding/run.ts)
