# V33 · 工作流自动提取 / Workflow extraction

[中文首页](../../README.zh-CN.md) · [English](../../README.md) · [最终汇总 / Results](summary.json) · [场景 / Domains](requests.ts) · [在线复现 / Live runner](../v13/extract.sh) · [离线计分 / Scoring](../v13/score-intent.ts) · [V32](../v32/README.md)

## 实测 / Results

| V33 自动提取 | MindMem | Mem0 OSS 3.3.1 |
|---|---:|---:|
| 普通陈述命中 | 97.5% (195/200) | 98.5% (197/200) |
| 主动记忆命中 | 95.5% (191/200) | 99% (198/200) |
| 长期命中合计 | 96.5% (386/400) | 98.75% (395/400) |
| 临时误存 ↓ | 0% (0/200) | 98% (196/200) |
| 长期命中及临时拒存合计 | 97.67% (586/600) | 66.5% (399/600) |
| 平均提取 Token / 条 ↓ | 223.56 | 7918.73 |
| 平均 Token / 模型调用 ↓ | 345.71 | 7918.73 |

综合正确 586/600，离 99.5% 的目标差 11 条。长期命中率为 96.5%，达到 99.5% 还需要多命中 12 条。主动记忆为 95.5%，离全中还差 9 条。14 条长期漏记中，12 条被本地筛选跳过，2 条在模型调用后未命中。主动组漏掉的 9 条都来自水疗中心的日常运营场景，其中 8 条在本地被跳过，1 条在调用后未命中。200 条临时消息均未写入，每条消息和每次调用的平均提取用量都低于 400 Token。

MindMem recorded 586/600 correct outcomes, 11 short of 99.5% overall. It reached 96.5% on durable facts, 12 hits short of 99.5%, and 95.5% on explicit requests, nine short of full recall. Local checks skipped 12 of the 14 missed facts. Two more missed after model calls, including one explicit request. All nine explicit misses came from the day spa operations setting. No temporary message produced a write. Mean extraction use per message and per call stayed below 400 tokens.

双方均在首次运行完成全部提取。MindMem 比 Mem0 少命中 9 条长期信息，其中 7 条是主动记忆请求。MindMem 在临时消息上少误存 196 条，因而在这组 600 条消息中多判对 187 条。

Both systems completed extraction on the first attempt. MindMem missed nine more durable facts than Mem0, including a gap of seven explicit requests. It made 196 fewer temporary writes, giving it 187 more correct outcomes in this mix of 600 messages.

| 组别 / Panel | 系统 / System | 规则 / Rules | 做法 / Practices | 漏记 / Before call | 漏记 / After call | 误存 / Temporary | 调用 / Calls | 总计 / Tokens | Token / Message |
|---|---|---:|---:|---:|---:|---:|---:|---:|---:|
| 普通 / Ordinary | MindMem | 98 | 97 | 4 | 1 | 0 | 196 | 65455 | 218.18 |
| 普通 / Ordinary | Mem0 OSS | 99 | 98 | 0 | 3 | 100 | 300 | 2374100 | 7913.67 |
| 主动 / Directed | MindMem | 92 | 99 | 8 | 1 | 0 | 192 | 68682 | 228.94 |
| 主动 / Directed | Mem0 OSS | 100 | 98 | 0 | 2 | 96 | 300 | 2377141 | 7923.80 |

600 条的合计为长期命中数加临时未写入数，取决于这次样本构成。长期命中率单独按 400 条计算，主动记忆单独按其中 200 条计算。分组表每行共 300 条消息，包含 100 条长期规则、100 条团队做法和 100 条临时例外。调用前漏记指本地跳过了长期消息。调用后漏记指调用过模型，但未能从一条记录中读回两个标识符。总 Token 只统计提取时模型的输入和输出。每条消息均值把本地跳过计为零，每次调用均值只计算实际请求。两组汇总先加总原始用量再除以相应分母。

The combined count adds durable hits to correct temporary skips. It depends on the sample mix. Durable hit rate uses 400 messages, including the 200 directed ones. Each row covers 100 standing rules, 100 team practices and 100 temporary exceptions. The two miss columns count durable messages skipped locally and those that failed the check after a model call. Token totals include extraction input and output. Per-message means count skips as zero. Per-call means use completed calls. Combined means use unrounded totals.

## 方法 / Method

两边均使用 WorkBuddy DeepSeek V4.1 Flash。MindMem 开启 `projectStatements`、`teamStatements` 和 `workflowStatements`。V33 单独检查跨会话记忆请求和它指向的工作做法。例如，“检查组件是否兼容”可以是团队惯例，“核对临时变更申请”也可以是每次都要执行的流程。MindMem 在本地检查原句的适用期限、拒存和权限限制，再将符合条件的完整原文交给模型。模型可以拒绝保存。补充复核只允许用完整原文新增，不能覆盖已有键。MindMem 未增加本地模型，密钥保护不变。开启工作流筛选后，检测到家庭住址、病历等个人信息的消息会从当前和近期对话的记忆选择器输入中排除。这项筛选不影响主对话模型。Mem0 OSS 3.3.1 开启 `infer: true`，使用原有 Qwen3-Embedding-0.6B Q8_0 服务。未使用托管版。

Both systems used WorkBuddy DeepSeek V4.1 Flash. MindMem enabled all three statement options above. V33 checks a request for future recall separately from the underlying practice. A team may check whether components are compatible or routinely review requests for temporary changes. The filter checks for expiry, refusal and access grants before forwarding the original statement. The model can decline to store a proposed practice. The additional review path only adds full source quotations under new keys. MindMem requires no additional local model and retains its credential protections. Workflow filtering excludes detected personal details such as home addresses and medical histories from current and recent messages sent to the memory selector. This does not change what the main chat model sees. Mem0 OSS 3.3.1 used automatic extraction and the existing Qwen3 embedding service. We did not test hosted Mem0.

沿用 [V13 出题](../v9/auto.ts)和[计分规则](../v9/results.ts)。每组覆盖五个领域，中英文各半。普通组描述工作习惯或有明确期限的临时例外。主动组要求跨会话记住长期信息，临时题明确要求只在当次生效。每条消息独立建库，两边收到同一文本。MindMem 在新会话核验保存的原文，Mem0 通过 SDK 读取记录。长期命中要求工具名和流程编号同在一条记录中，临时误存按发生过任何写入的消息数计算。

The [generator](../v9/generate.ts) uses five settings per panel with equal numbers of English and Chinese messages. Ordinary temporary items cover a single task or short period. The directed panel explicitly requests retention across sessions for durable items and limits temporary instructions to one occasion. Both systems receive identical text in fresh stores. MindMem verifies a quote in another session. Mem0 reads records using its SDK. A durable hit requires the tool name and workflow ID together in one record. Any record for a temporary case counts as an error.

**确认批次**　V32 旧题和另外 600 条开发消息仅用于调试和回归。选题代理参考以往的领域和出题模板，单独选择十个新工作场景。两组使用新种子。每组有两个软件领域、三个其他工作领域。实现、场景、种子和计分脚本冻结并通过独立复核，再由 WorkBuddy 生成两组全新消息。替换工具名和流程编号前，按 Unicode NFKC 规范化、忽略大小写并删除空白及标点。600 条确认消息互不重复，与本地 89 组共 26,700 条历史消息及此前废弃的 540 条草稿均无重复。上表和 JSON 汇总只统计确认批次。

**Confirmation**　The V32 messages and 600 additional development messages were used only for development and regression testing. A separate agent selected ten new work settings using the previous domains and generation template. Both seeds are new. Each panel covers two software domains and three other work settings. We froze the reviewed implementation, work settings, seeds and scorer before generating two fresh panels. Before identifier substitution we normalized drafts with Unicode NFKC, folded case and removed whitespace and punctuation. All 600 were distinct from each other and from 26,700 messages in 89 archived panels and from 540 previously discarded drafts. The tables and JSON report cover this confirmation run alone.

离线回放这 600 条新消息时，V32 和 V33 送交提取的消息完全相同，普通组 196 条、主动组 192 条，提示也一致。本批未显示筛选改动带来增益。另对 26,100 条历史消息做本地回归，17,400 条长期信息中获准送交模型的数量从 17,266 增至 17,271，8,700 条临时消息两版均未送交。回归只核对本地筛选，不能推断新增 5 条会成功写入。

V32 and V33 selected the same 196 ordinary and 192 directed inputs with identical prompts in an offline replay of the 600 fresh messages. The filter changes showed no gain on this panel. In a separate local regression on 26,100 historical messages, the number of durable messages selected rose from 17,266 to 17,271 of 17,400. Neither version selected any of the 8,700 temporary messages. The regression measures selection only. It does not establish that the five additional candidates would have been stored.

**局限**　标签来自出题要求，未逐条人工复核。核对两个标识符不能证明完整保留了语义。文字排重不能排除同义改写。本地筛选仍依赖句式，未覆盖所有到期条件。间接提醒的识别仅覆盖部分岗位和工作做法，仍可能漏掉少见的表达或混淆工具名与人名。这次临时误存率只反映 200 条样本的结果。两组来自不同场景，不能把两组的成绩差直接归因于是否要求记忆。未复测问答、检索、长期更新或已有记忆的合并。

**Limits**　Generation instructions supply the labels. We did not manually label each message. Two matching identifiers do not establish semantic fidelity. Paraphrases remain possible. Local checks depend on phrasing and do not cover all expiry conditions. Indirect reminders are recognized for a limited set of team practices. Checks may miss unusual wording or confuse a tool name with a person. The temporary write rate describes only these 200 examples. The two panels use different settings and do not isolate the effect of requesting retention. This study does not measure answering, retrieval, long-term updates or consolidation in populated stores.

## 复现 / Reproduction

请从 [V33 实测提交](https://github.com/xu91102/dsh-mindmem/tree/9f9bdd772ec6502737300e0e17040d88683e540c) 运行本页命令。后续版本调整了工作流的时限检查。

Run these commands from the [measured V33 commit](https://github.com/xu91102/dsh-mindmem/tree/9f9bdd772ec6502737300e0e17040d88683e540c). Later versions changed how MindMem checks time limits.

按 [V12 环境说明](../v12/README.md)准备 Node.js 24.22.3、用于 Mem0 的本地嵌入服务和 WorkBuddy 网关。网关在本机 3425 端口提供 `workbuddy/deepseek-v4.1-flash`，私下配置 `MAGPIE_GATEWAY_KEY`。从仓库根目录运行以下命令。在线复跑消耗模型额度，通常需要 60 次出题和最多 1,200 次提取。每组最多允许续跑 7 次出题，只补缺失批次。

Follow the [V12 setup](../v12/README.md) for Node.js, the Mem0 embedding server and the local WorkBuddy gateway. Set the gateway key privately. Run from the repository root. Live runs consume quota for 60 successful generation calls and up to 1,200 extraction calls. Each panel permits seven generation resumes for missing batches.

```sh
set -eo pipefail
umask 077
npm ci
npm ci --prefix research/mem0
export RUN="$(mktemp -d)/v33"
export PORT=48626 MINDMEM_INTENT_LIVE=yes MINDMEM_GENERATION_RESUMES=7
bash research/v13/extract.sh v33
node research/v13/score-intent.ts "$RUN" v33 | cmp - "$RUN/v33-summary.json"
```

确认批次的 60 次出题、388 次 MindMem 提取和 600 次 Mem0 提取均一次完成。没有中断、补跑或替换答案。出题和嵌入用量不计入提取 Token。

All 60 generation calls, 388 MindMem extraction calls and 600 Mem0 extraction calls completed on the first attempt. There were no interruptions, retries or answer replacements. Generation and embedding costs are excluded from extraction tokens.

公布的种子仅决定工具名和流程编号。重新出题的措辞和成绩可能不同。最后一条命令用本地记录核对本次复跑。仓库只提供汇总和脚本，不含原始消息、模型回复或调参批次。

Published seeds control the two identifiers. Model wording and results may vary. The last command verifies the new run using its own local files. Raw messages, responses and development runs stay outside Git.
