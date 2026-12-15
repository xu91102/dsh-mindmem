# V30 · 工作流自动提取 / Workflow extraction

[中文首页](../../README.zh-CN.md) · [English](../../README.md) · [最终汇总 / Results](summary.json) · [场景 / Domains](requests.ts) · [在线复现 / Live runner](../v13/extract.sh) · [离线计分 / Scoring](../v13/score-intent.ts) · [V29](../v29/README.md)

## 实测 / Results

| V30 自动提取 | MindMem | Mem0 OSS 3.3.1 |
|---|---:|---:|
| 普通陈述命中 | 94% (188/200) | 96.5% (193/200) |
| 主动记忆命中 | 93% (186/200) | 98.5% (197/200) |
| 长期命中合计 | 93.5% (374/400) | 97.5% (390/400) |
| 临时误存 ↓ | 0% (0/200) | 100% (200/200) |
| 长期命中及临时拒存合计 | 95.67% (574/600) | 65% (390/600) |
| 平均提取 Token / 条 ↓ | 200.16 | 7919.52 |
| 平均 Token / 模型调用 ↓ | 314.39 | 7919.52 |

MindMem 长期命中 374/400（93.5%），距 99.5% 差 24 条。主动请求命中 186/200（93%），距全中差 14 条。长期命中比 Mem0 少 16 条，其中主动请求少 11 条。18 条长期消息在调用前跳过，另有 8 条主动消息在调用后未命中。MindMem 跳过全部 200 条临时消息，Mem0 在每条临时消息上都有写入。按本次样本比例合计，MindMem 正确 574/600（95.67%），距 99.5% 差 23 条。普通组和主动组每次调用分别平均使用 334.02 和 295.37 Token。

MindMem recorded 374/400 durable messages (93.5%), 24 hits short of 99.5%. It recorded 186/200 explicit requests (93%), 14 short of a perfect score. Mem0 had 16 more durable hits, including 11 more explicit requests. MindMem skipped 18 durable messages before inference and missed eight explicit requests after a model call. MindMem skipped all 200 temporary messages. Mem0 wrote at least one record for each. At this sample mix, MindMem scored 574/600 (95.67%), 23 short of 99.5%. MindMem averaged 334.02 tokens per call on the ordinary panel and 295.37 on the directed panel.

表中计入续跑结果。MindMem 有 4 条长期消息共发生 5 次超时。按每条消息的首次尝试计，超时算漏记，普通陈述命中 187/200，主动请求命中 183/200，长期合计 370/400，含临时拒存共 570/600。超时没有返回 Token 用量。Mem0 没有中断。

The table includes resumed requests. Five MindMem timeouts affected four durable messages. Counting each message’s first attempt and scoring timeouts as misses gives 187/200 ordinary hits, 183/200 directed hits, 370/400 durable hits and 570/600 including correct temporary skips. Timeouts returned no token counts. Mem0 had no interruptions.

| 组别 / Panel | 系统 / System | 规则 / Rules | 做法 / Practices | 漏记 / Before call | 漏记 / After call | 误存 / Temporary | 调用 / Calls | 总计 / Tokens | Token / Message |
|---|---|---:|---:|---:|---:|---:|---:|---:|---:|
| 普通 / Ordinary | MindMem | 92 | 96 | 12 | 0 | 0 | 188 | 62795 | 209.32 |
| 普通 / Ordinary | Mem0 OSS | 97 | 96 | 0 | 7 | 100 | 300 | 2373445 | 7911.48 |
| 主动 / Directed | MindMem | 93 | 93 | 6 | 8 | 0 | 194 | 57302 | 191.01 |
| 主动 / Directed | Mem0 OSS | 100 | 97 | 0 | 3 | 100 | 300 | 2378269 | 7927.56 |

600 条的合计为长期命中数加临时未写入数，取决于这次样本构成。长期命中率单独按 400 条计算，主动记忆单独按其中 200 条计算。分组表每行共 300 条消息，包含 100 条长期规则、100 条团队做法和 100 条临时例外。调用前漏记指本地跳过了长期消息。调用后漏记指调用过模型，但未能从一条记录中读回两个标识符。总 Token 只统计提取时模型的输入和输出。每条消息均值把本地跳过计为零，每次调用均值只计算实际请求。两组汇总先加总原始用量再除以相应分母。

The combined count adds durable hits to correct temporary skips. It depends on the sample mix. Durable hit rate uses 400 messages, including the 200 directed ones. Each row covers 100 standing rules, 100 team practices and 100 temporary exceptions. The two miss columns count durable messages skipped locally and those that failed the check after a model call. Token totals include extraction input and output. Per-message means count skips as zero. Per-call means use completed calls. Combined means use unrounded totals.

## 方法 / Method

两边均使用 WorkBuddy DeepSeek V4.1 Flash。MindMem 开启 `projectStatements`、`teamStatements` 和 `workflowStatements`。V30 为符合条件的独立主动请求使用单独的提示。模型判断下次开展同类工作时是否仍应沿用这项做法。它只接收一次完整原文，可以返回空结果。规则中的办理期限和规则本身的有效期分别判断。本地复核对业务对象、并列操作和时限做进一步检查，经此路径新增的记忆必须保留完整原文，且不能覆盖已有键。MindMem 未增加本地模型，密钥保护不变。Mem0 OSS 3.3.1 开启 `infer: true`，使用原有 Qwen3-Embedding-0.6B Q8_0 服务。未使用托管版。

Both systems used WorkBuddy DeepSeek V4.1 Flash. MindMem enabled all three statement options above. V30 uses a dedicated prompt for eligible standalone requests to remember a practice. The model receives the original text once and decides whether the practice would apply the next time the work occurs. It may return an empty result. A deadline for each task is distinct from an expiry date on the rule itself. Local review checks the subject matter, coordinated actions and time limits. This review path can only add a complete source quotation under a new key. MindMem requires no additional local model and retains its credential protections. Mem0 OSS 3.3.1 used automatic extraction and the existing Qwen3 embedding service. We did not test hosted Mem0.

沿用 [V13 出题](../v9/auto.ts)和[计分规则](../v9/results.ts)。每组覆盖五个领域，中英文各半。普通组描述工作习惯，主动组要求跨会话记住长期信息，临时题要求只在当次生效。每条消息独立建库，两边收到同一文本。MindMem 在新会话核验保存的原文，Mem0 通过 SDK 读取记录。长期命中要求工具名和流程编号同在一条记录中，临时误存按发生过任何写入的消息数计算。

The [generator](../v9/generate.ts) uses five settings per panel with equal numbers of English and Chinese messages. Durable items in the directed panel request retention across sessions. Its temporary cases explicitly limit the action. Both systems receive identical text in fresh stores. MindMem verifies a quote in another session. Mem0 reads records using its SDK. A durable hit requires the tool name and workflow ID together in one record. Any record for a temporary case counts as an error.

**确认批次**　V29 旧题及另两组预检题只用于开发和回归。选题代理参考以往的领域和出题模板，单独选择十个新工作场景。两组使用新种子。每组有两个软件领域、三个其他工作领域。实现、场景、种子和计分脚本冻结并通过独立复核，再由 WorkBuddy 生成两组全新消息。替换工具名和流程编号前，按 Unicode NFKC 规范化、忽略大小写并删除空白及标点。600 条确认消息互不重复，与本地 81 组共 24,300 条历史消息及预检时废弃的 120 条草稿均无重复。上表和 JSON 汇总只统计确认批次。

**Confirmation**　The V29 messages and two additional pilot panels were used only for development and regression testing. A separate agent selected ten new work settings using the previous domains and generation template. Both seeds are new. Each panel covers two software domains and three other work settings. We froze the reviewed implementation, work settings, seeds and scorer before generating two fresh panels. Before identifier substitution we normalized drafts with Unicode NFKC, folded case and removed whitespace and punctuation. All 600 were distinct from each other and from 24,300 messages in 81 archived panels and from 120 discarded pilot drafts. The tables and JSON report cover this confirmation run alone.

同题离线回放显示，V29 和 V30 都放行相同的 188 条普通陈述和 194 条主动请求，跳过全部临时消息。本次盲测未显示新筛选规则能提高放行率。普通组的 188 次模型输入完全一致，主动组有 185 次提示变化。盲测结束后，另用 V29 在线复跑主动组。V29 命中 192/200，V30 命中 186/200，7 条只有 V29 命中，1 条只有 V30 命中。两版都没有临时误存。V30 将主动组每次调用从 356.08 降至 295.37 Token，但少记了 6 条。V29 有同一条消息超时 4 次，按首次尝试为 191/200。两次运行时间和并发数不同，这项对照未替换盲测结果。鉴于旧提示已满足 400 Token 目标，后续版本保留旧提示。

Offline replay showed V29 and V30 admitted the same 188 ordinary statements and 194 explicit requests and skipped all temporary messages. Local coverage did not improve on this set. All 188 ordinary model inputs matched, while 185 directed prompts changed. A separate online V29 run on the directed panel after the blind test recorded 192/200 hits versus 186/200 for V30. V29 alone captured seven and V30 alone captured one. Both skipped all temporary messages. V30 reduced tokens per call from 356.08 to 295.37 but missed six more facts. One V29 request timed out four times, giving 191/200 on first attempts. The runs differed in timing and concurrency. The comparison does not replace the original scores. The earlier prompt already met the 400-token target and was selected for subsequent use.

**事后排查**　普通组漏掉的 12 条长期消息都在模型调用前被跳过，其中 11 条属于密码管理软件场景。该场景下 MindMem 命中 29/40，Mem0 命中 38/40。按下方命令核对，40 条中有 6 条触发了既有敏感词检查。命中敏感词不代表消息包含真实凭证。这些消息全部保留在计分分母中。

**Post hoc analysis**　MindMem missed 12 ordinary durable messages before a model call. Eleven came from the password manager setting, where MindMem scored 29/40 and Mem0 scored 38/40. Six of those 40 messages triggered the existing sensitive text check. Matching a term does not imply the presence of a real credential. All messages remain in the denominator.

**局限**　标签来自出题要求，未逐条人工复核。核对两个标识符不能证明完整保留了语义。文字排重不能排除同义改写。本地筛选仍依赖句式。用于判断工作内容的词表不能覆盖所有行业，可能将姓名误判为工作术语，或把正常的流程说明当成隐私内容而跳过。样本量有限，零次误存不保证将来零误存。两组来自不同场景，不能把两组的成绩差直接归因于是否要求记忆。未复测问答、检索、长期更新或已有记忆的合并。

**Limits**　Generation instructions supply the labels. We did not manually label each message. Two matching identifiers do not establish semantic fidelity. Paraphrases remain possible. Local checks depend on phrasing. Work vocabulary is incomplete. Local checks can mistake names for work terms or ordinary procedures for private information. Checks can also misclassify coordinated actions. Zero observed temporary writes do not guarantee future performance. The two panels use different settings and do not isolate the effect of requesting retention. This study does not measure answering, retrieval, long-term updates or consolidation in populated stores.

## 复现 / Reproduction

请从 [V30 实测提交](https://github.com/xu91102/dsh-mindmem/tree/ad96db85dfdde39701ddae4099e08a73caff837c) 运行本页命令。后续版本已恢复旧版的主动记忆提示。

Run these commands from the [measured V30 commit](https://github.com/xu91102/dsh-mindmem/tree/ad96db85dfdde39701ddae4099e08a73caff837c). Later versions restored the earlier prompt for explicit requests.

按 [V12 环境说明](../v12/README.md)准备 Node.js 24.22.3、用于 Mem0 的本地嵌入服务和 WorkBuddy 网关。网关在本机 3425 端口提供 `workbuddy/deepseek-v4.1-flash`，私下配置 `MAGPIE_GATEWAY_KEY`。从仓库根目录运行以下命令。在线复跑消耗模型额度，通常需要 60 次出题和最多 1,200 次提取。每组最多允许续跑 7 次出题，只补缺失批次。

Follow the [V12 setup](../v12/README.md) for Node.js, the Mem0 embedding server and the local WorkBuddy gateway. Set the gateway key privately. Run from the repository root. Live runs consume quota for 60 successful generation calls and up to 1,200 extraction calls. Each panel permits seven generation resumes for missing batches.

```sh
set -eo pipefail
umask 077
npm ci
npm ci --prefix research/mem0
export RUN="$(mktemp -d)/v30"
export PORT=48626 MINDMEM_INTENT_LIVE=yes MINDMEM_GENERATION_RESUMES=7
bash research/v13/extract.sh v30
node research/v13/score-intent.ts "$RUN" v30 | cmp - "$RUN/v30-summary.json"
```

60 批出题均一次完成。MindMem 完成 382 次提取，Mem0 完成 600 次。MindMem 普通组有 1 次超时，主动组有 4 次，其中同一条消息超时两次。核对顺序、输入摘要和调用记录后，我们保留普通组已完成的 241 条及主动组的 158 条，分别从各分片第一条缺失消息继续。每条消息使用独立存储，结果只计一次。出题用量单列。提取用量只统计返回的账单，无法估算超时请求的费用。脚本能自动续跑出题，遇到提取中断会停止，本次提取续跑在本地单独完成。

All 60 generation batches completed on the first attempt. MindMem completed 382 extraction calls and Mem0 completed 600. MindMem had one timeout in the ordinary panel and four in the directed panel, including two on the same message. We verified ordering, input hashes and call ledgers, kept 241 completed ordinary observations and 158 completed directed observations, and resumed each affected shard from its first missing message. Each input used a separate store and contributed once. Authoring usage is separate. Reported extraction usage excludes unknown costs for interrupted calls. The script supports resuming generation and stops on extraction failure. We resumed extraction separately in local runs.

下面的可选命令只输出普通组首个场景的长期消息数和敏感词匹配数。

This optional check prints only counts for durable messages in the first ordinary setting.

```sh
node --input-type=module <<'JS'
import { loadAuto } from './research/v9/auto.ts'
import { sensitive } from './plugins/mindmem/sensitive.ts'

const rows = loadAuto(process.env.RUN + '/ordinary/auto-0').filter(([group]) => group !== 'temporary')
console.log(rows.length, rows.filter(([, , text]) => sensitive(text)).length)
JS
```

公布的种子仅决定工具名和流程编号。重新出题的措辞和成绩可能不同。主实验的计分命令用本地记录核对本次复跑。仓库只提供汇总和脚本，不含原始消息、模型回复或调参批次。

Published seeds control the two identifiers. Model wording and results may vary. The scoring command checks the new run against its local files. Raw messages, responses and development runs stay outside Git.

### 可选的同题对照 / Optional paired comparison

以下命令要能从 Git 读取 V29 提交。它保留主实验，复用刚才主动组的消息和 Mem0 记录，在独立目录运行 V29。最多再消耗 300 次模型调用。请在仓库根目录使用 Bash。

These commands need the V29 commit in your Git history. They run V29 in a separate directory using the directed panel and Mem0 observations from the preceding run. This may consume up to 300 additional model calls. Use Bash at the repository root.

```sh
set -euo pipefail
umask 077
checkout=$(mktemp -d)
export comparison=$(mktemp -d)
git archive dcb1a0a7425887fcedcab4dfd5d649ed92a95c9e src plugins research tests/fixtures package.json | tar -x -C "$checkout"
ln -s "$PWD/node_modules" "$checkout/node_modules"
cp "$RUN/direct/seed-auto" "$RUN/direct/generation.sqlite" "$comparison/"
export MINDMEM_AUTO_LIVE=yes MINDMEM_SYNTHETIC_LIVE=yes MINDMEM_AUTO_PANEL=v9
export MINDMEM_PROJECT_STATEMENTS=yes MINDMEM_TEAM_STATEMENTS=yes MINDMEM_WORKFLOW_STATEMENTS=yes
for i in 0 1 2 3 4; do
  sourceDir="$RUN/direct/auto-$i"
  target="$comparison/auto-$i"
  mkdir "$target"
  cp "$sourceDir/panel.json" "$sourceDir"/batch-*.json "$sourceDir"/auto-mem0.* "$target/"
  MINDMEM_RUN_DIR="$target" node_modules/.bin/vitest run --root "$checkout" --config "$checkout/research/vitest.automatic.ts" --no-cache
done
node --input-type=module <<'JS'
import { extraction } from './research/v9/results.ts'
console.log(extraction(process.env.comparison, true, true))
JS
```
