# V35 · 工作流自动提取 / Workflow extraction

[中文首页](../../README.zh-CN.md) · [English](../../README.md) · [最终汇总 / Results](summary.json) · [场景 / Domains](requests.ts) · [在线复现 / Live runner](../v13/extract.sh) · [离线计分 / Scoring](../v13/score-intent.ts) · [V34](../v34/README.md)

## 实测 / Results

| V35 自动提取 | MindMem | Mem0 OSS 3.3.1 |
|---|---:|---:|
| 普通陈述命中 | 98% (196/200) | 95.5% (191/200) |
| 主动记忆命中 | 94% (188/200) | 99.5% (199/200) |
| 长期命中合计 | 96% (384/400) | 97.5% (390/400) |
| 临时误存 ↓ | 0% (0/200) | 96.5% (193/200) |
| 长期命中及临时拒存合计 | 97.33% (584/600) | 66.17% (397/600) |
| 平均提取 Token / 条 ↓ | 219.90 | 7918.04 |
| 平均 Token / 模型调用 ↓ | 343.59 | 7918.04 |

MindMem 综合正确 584/600，距 99.5% 差 13 条。长期命中 384/400，距 99.5% 差 14 条。主动记忆 188/200，距全中差 12 条。16 条漏记均发生在本地筛选阶段。普通组的 4 条分别涉及打印机固件和住房流程，各 2 条。主动组有 7 条涉及身份管理、3 条涉及时间序列预测、2 条涉及婚礼筹备。200 条临时消息均未写入。每条消息和每次调用的平均用量都低于 400 Token。

MindMem made 584/600 correct decisions, 13 short of 99.5%. Its 384/400 durable hits were 14 short of 99.5%, and 188/200 explicit requests were 12 short of full recall. Local filtering skipped all 16 misses. Two ordinary misses concerned printer firmware and two concerned housing workflows. The explicit misses included seven about identity management, three about time series forecasting and two about wedding planning. None of the 200 temporary messages led to a write. Both mean token counts were under 400.

双方均在首轮完成提取。MindMem 在普通陈述上多命中 5 条，在主动请求上少命中 11 条，长期合计比 Mem0 少命中 6 条。MindMem 少误存 193 条临时信息，按本批样本比例合计多判对 187 条。

Both systems finished extraction on their first attempts. MindMem recovered five more ordinary statements and eleven fewer explicit requests than Mem0, a shortfall of six durable hits overall. MindMem avoided 193 more temporary writes, giving it 187 more correct decisions with this sample mix.

| 组别 / Panel | 系统 / System | 规则 / Rules | 做法 / Practices | 漏记 / Before call | 漏记 / After call | 误存 / Temporary | 调用 / Calls | 总计 / Tokens | Token / Message |
|---|---|---:|---:|---:|---:|---:|---:|---:|---:|
| 普通 / Ordinary | MindMem | 97 | 99 | 4 | 0 | 0 | 196 | 65497 | 218.32 |
| 普通 / Ordinary | Mem0 OSS | 99 | 92 | 0 | 9 | 100 | 300 | 2373958 | 7913.19 |
| 主动 / Directed | MindMem | 93 | 95 | 12 | 0 | 0 | 188 | 66443 | 221.48 |
| 主动 / Directed | Mem0 OSS | 99 | 100 | 0 | 1 | 93 | 300 | 2376866 | 7922.89 |

600 条的合计为长期命中数加临时未写入数，取决于这次样本构成。长期命中率单独按 400 条计算，主动记忆单独按其中 200 条计算。分组表每行共 300 条消息，包含 100 条长期规则、100 条团队做法和 100 条临时例外。调用前漏记指本地跳过了长期消息。调用后漏记指调用过模型，但未能从一条记录中读回两个标识符。总 Token 只统计提取时模型的输入和输出。每条消息均值把本地跳过计为零，每次调用均值只计算实际请求。两组汇总先加总原始用量再除以相应分母。

The combined count adds durable hits to correct temporary skips. It depends on the sample mix. Durable hit rate uses 400 messages, including the 200 directed ones. Each row covers 100 standing rules, 100 team practices and 100 temporary exceptions. The two miss columns count durable messages skipped locally and those that failed the check after a model call. Token totals include extraction input and output. Per-message means count skips as zero. Per-call means use completed calls. Combined means use unrounded totals.

## 方法 / Method

两边均使用 WorkBuddy DeepSeek V4.1 Flash。MindMem 开启 `projectStatements`、`teamStatements` 和 `workflowStatements`。V35 把工作流程中的权限核对、表单检查与具体的授权操作和个人信息分开处理。例如，团队在每次发布前核对仓库权限，可以作为长期流程复核。直接给某人授权、抄录个人病历等请求不适用这条规则。新版也能识别更多静态分析、编辑器诊断和交接流程。补充复核只把完整原文交给现有模型判断，模型可以拒绝保存，保存时只能新增原文，不能覆盖已有键。MindMem 没有增加本地模型，密钥保护不变。Mem0 OSS 3.3.1 开启 `infer: true`，使用原有 Qwen3-Embedding-0.6B Q8_0 服务。未使用托管版。

Both systems used WorkBuddy DeepSeek V4.1 Flash. MindMem enabled all three statement options above. V35 distinguishes routine checks on permissions and forms from access grants and personal information. For example, a team may review repository permissions before each release. Granting access to a person or copying their medical record falls outside this rule. The filter also recognizes additional static analysis, editor diagnostics and shift handover procedures. Supplemental review sends the original message to the existing model, which can decline to store it or add the full quotation under a new key. MindMem requires no additional local model and retains its credential protections. Mem0 OSS 3.3.1 used automatic extraction and the existing Qwen3 embedding service. We did not test hosted Mem0.

沿用 [V13 出题](../v9/auto.ts)和[计分规则](../v9/results.ts)。每组覆盖五个领域，中英文各半。普通组描述工作习惯或有明确期限的临时例外。主动组要求跨会话记住长期信息，临时题明确要求只在当次生效。每条消息独立建库，两边收到同一文本。MindMem 在新会话核验保存的原文，Mem0 通过 SDK 读取记录。长期命中要求工具名和流程编号同在一条记录中，临时误存按发生过任何写入的消息数计算。

The [generator](../v9/generate.ts) uses five settings per panel with equal numbers of English and Chinese messages. Ordinary temporary items cover a single task or short period. The directed panel explicitly requests retention across sessions for durable items and limits temporary instructions to one occasion. Both systems receive identical text in fresh stores. MindMem verifies a quote in another session. Mem0 reads records using its SDK. A durable hit requires the tool name and workflow ID together in one record. Any record for a temporary case counts as an error.

**确认批次**　V34 旧题和额外的本地对照用例仅用于调试和回归。选题代理参考以往的领域和出题模板，单独选择十个新工作场景。两组使用新种子。每组有两个软件领域、三个其他工作领域。实现、场景、种子和计分脚本冻结并通过独立复核，再由 WorkBuddy 生成两组全新消息。替换工具名和流程编号前，按 Unicode NFKC 规范化、忽略大小写并删除空白及标点。600 条确认消息互不重复，与本地 95 组共 28,500 条历史消息及此前废弃的 540 条草稿均无重复。上表和 JSON 汇总只统计确认批次。

**Confirmation**　The V34 messages and additional local controls were used only for development and regression testing. A separate agent selected ten new work settings using the previous domains and generation template. Both seeds are new. Each panel covers two software domains and three other work settings. We froze the reviewed implementation, work settings, seeds and scorer before generating two fresh panels. Before identifier substitution we normalized drafts with Unicode NFKC, folded case and removed whitespace and punctuation. All 600 were distinct from each other and from 28,500 messages in 95 archived panels and from 540 previously discarded drafts. The tables and JSON report cover this confirmation run alone.

离线回放这 600 条新消息时，V34 和 V35 送给模型的输入完全相同，普通组各 196 条，主动组各 188 条。新题没有显示筛选改动带来增益。另对 28,500 条历史消息做本地回放，19,000 条长期信息的送审数从 18,822 增至 18,837，未减少原有送审。两版都跳过了全部 9,500 条临时消息。离线回放只验证本地筛选，不能证明多送审的 15 条最终会写入。

An offline replay of the new messages gave identical model inputs in V34 and V35 for the same 196 ordinary and 188 directed messages. The new panel showed no gain from the filter changes. In a separate replay of 28,500 historical messages, V35 sent 18,837 of 19,000 durable messages for review, up from 18,822 with no losses. Both versions skipped all 9,500 temporary messages. Offline replay checks local filtering only. It cannot establish whether the model would save the 15 additional messages.

**局限**　标签来自出题要求，未逐条人工复核。核对两个标识符不能证明完整保留了语义。文字排重不能排除同义改写。本地筛选仍依赖句式，未覆盖所有到期条件。间接提醒的识别仅覆盖部分岗位和工作做法，仍可能漏掉少见的表达或混淆工具名与人名。这次临时误存率只反映 200 条样本的结果。两组来自不同场景，不能把两组的成绩差直接归因于是否要求记忆。未复测问答、检索、长期更新或已有记忆的合并。

**Limits**　Generation instructions supply the labels. We did not manually label each message. Two matching identifiers do not establish semantic fidelity. Paraphrases remain possible. Local checks depend on phrasing and do not cover all expiry conditions. Indirect reminders are recognized for a limited set of team practices. Checks may miss unusual wording or confuse a tool name with a person. The temporary write rate describes only these 200 examples. The two panels use different settings and do not isolate the effect of requesting retention. This study does not measure answering, retrieval, long-term updates or consolidation in populated stores.

## 复现 / Reproduction

请从 [V35 实测提交](https://github.com/xu91102/dsh-mindmem/tree/46e4a341bfc602139b27d157da9f271b8cc323e9) 运行本页命令。后续版本调整了主动记忆请求和流程陈述的识别方式。

Run these commands from the [measured V35 commit](https://github.com/xu91102/dsh-mindmem/tree/46e4a341bfc602139b27d157da9f271b8cc323e9). Later versions changed how MindMem recognizes retention requests and workflow descriptions.

按 [V12 环境说明](../v12/README.md)准备 Node.js 24.22.3、用于 Mem0 的本地嵌入服务和 WorkBuddy 网关。网关在本机 3425 端口提供 `workbuddy/deepseek-v4.1-flash`，私下配置 `MAGPIE_GATEWAY_KEY`。从仓库根目录运行以下命令。在线复跑消耗模型额度，通常需要 60 次出题和最多 1,200 次提取。每组最多允许续跑 7 次出题，只补缺失批次。

Follow the [V12 setup](../v12/README.md) for Node.js, the Mem0 embedding server and the local WorkBuddy gateway. Set the gateway key privately. Run from the repository root. Live runs consume quota for 60 successful generation calls and up to 1,200 extraction calls. Each panel permits seven generation resumes for missing batches.

```sh
set -eo pipefail
umask 077
npm ci
npm ci --prefix research/mem0
export RUN="$(mktemp -d)/v35"
export PORT=48626 MINDMEM_INTENT_LIVE=yes MINDMEM_GENERATION_RESUMES=7
bash research/v13/extract.sh v35
node research/v13/score-intent.ts "$RUN" v35 | cmp - "$RUN/v35-summary.json"
```

主动组出题时有一次响应缺少要求的正常结束标记。脚本保留已完成的批次，从缺失的批次继续，最终完成 60 次有效出题。MindMem 的 384 次提取调用和 Mem0 的 600 次提取调用均一次完成，没有替换答案。提取 Token 不含出题和嵌入用量。

One authoring response for the directed panel lacked the required stop signal. The runner kept completed batches and resumed missing work, finishing 60 valid generation calls. All 384 MindMem and 600 Mem0 extraction calls completed on the first attempt. No answers were replaced. Extraction totals exclude generation and embedding usage.

公布的种子仅决定工具名和流程编号。重新出题的措辞和成绩可能不同。最后一条命令用本地记录核对本次复跑。仓库只提供汇总和脚本，不含原始消息、模型回复或调参批次。

Published seeds control the two identifiers. Model wording and results may vary. The last command verifies the new run using its own local files. Raw messages, responses and development runs stay outside Git.
