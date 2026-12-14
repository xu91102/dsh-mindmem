# V8 · 跨会话问答与自动提取 / Cross-session answers and extraction

[中文首页](../../README.zh-CN.md) · [English overview](../../README.md) · [Results](summary.json) · [V7](../v7/README.md)

在 70 道公开知识更新题上，两边都找全了所有标注原话。MindMem 多答对 4 题，筛选加回答平均少用 9.46% 的 Token。72 道合成题专测编号关联，MindMem 的回答优势主要来自这组，平均多用 0.54 Token。合计按题等权，不能代表真实用户的任务分布。

Both engines found all evidence on 70 public updates. MindMem answered four more correctly using 9.46% fewer tokens. Most of the pooled answer gap comes from synthetic reference chains, where MindMem used 0.54 more tokens per question. The pooled mean weights questions equally and depends on this mix.

| 数据集 / Panel | 系统 / Engine | Recall@20 | 找全 / Complete | 判对 / Correct | 候选 / Quote tokens | 筛选加回答 / DS tokens |
|---|---|---:|---:|---:|---:|---:|
| LongMemEval-S | MindMem | 100% | 70/70 | 55/70 | 835.47 | 1,408.10 |
| LongMemEval-S | Mem0 OSS | 100% | 70/70 | 51/70 | 980.73 | 1,555.17 |
| 三跳 / Three hops | MindMem | 99.54% | 71/72 | 69/72 | 393.08 | 761.72 |
| 三跳 / Three hops | Mem0 OSS | 43.52% | 1/72 | 1/72 | 394.53 | 761.18 |
| 合计 / Pooled | MindMem | 99.77% | 141/142 | 124/142 | 611.16 | 1,080.36 |
| 合计 / Pooled | Mem0 OSS | 71.36% | 71/142 | 52/142 | 683.50 | 1,152.58 |

## 方法 / Method

先固定检索实现，再生成合成题。公开题取 [LongMemEval-S](https://github.com/xiaowu0162/LongMemEval) 中全部可回答、至少两个会话有用户证据的知识更新题。142 条标注原话与先前 213 道题的标注原文无重合。合成题有 12 个中英文项目，每个项目 80 条原话、6 道题，每题串联三次记录。部分目标已更新，只标注当前去向。项目内题目共享历史。出题人已知要测编号关联，题型有利于显式关联检索。

The [pinned split](../holdout.ts) covers all answerable updates with labeled user turns in at least two sessions. The 142 labeled turns share no exact trimmed text with labels on the prior 213 questions. The [synthetic generator](../linked.ts) ran after the retrieval implementation was fixed. Six questions share each of 12 bilingual project histories of 80 turns. The labels require three records, using only the latest destination. This constructed task favors explicit identifier traversal.

两边共用本机 Qwen3-Embedding-0.6B Q8_0、相同用户原文和前 20 条预算。MindMem 直接跑本地排序，Mem0 OSS 3.3.1 用 SDK 显式写入。两边用相同提示、日期、完整原话回答，单独判分，不提供系统名。公开题只有 MindMem 答对 7 题，只有 Mem0 答对 3 题。合成题判分与目标编号匹配结果一致。召回率逐题平均。候选按 o200k_base 计，筛选加回答按网关输入输出合计，两边模型筛选均为零。判分、出题、写入、嵌入和完整客户端开销另计。本轮未测托管版、索引速度或长期留存。

Both engines received identical originals and local Qwen3-Embedding-0.6B Q8_0 embeddings. MindMem used local ranking and Mem0 OSS 3.3.1 used explicit SDK writes. The [reader](../blind-input.ts) received 20 intact dated turns in rank order. The isolated judge received no engine labels. Seven updates favored MindMem alone and three favored Mem0 alone. All synthetic verdicts agreed with exact destination inclusion. Recall is the mean per question. Quote counts use o200k_base. Gateway input and output include answering and zero selection calls. Generation, grading, writes, embedding and full client overhead are outside that total. Hosted Mem0, indexing time and long-term retention were not tested here.

## 自动提取 / Automatic extraction

| 新题 / Fresh cases | MindMem | Mem0 OSS 3.3.1 |
|---|---:|---:|
| 常规要求 / Standing rules | 36/36 | 36/36 |
| 隐含事实 / Team facts | 36/36 | 36/36 |
| 工具名和流程编号 / Both markers | 72/72 | 72/72 |
| 临时误存 / Temporary writes | 0/36 | 35/36 |
| 正确提取或不写 / Correct decisions | 108/108 | 73/108 |
| 平均提取用量 / Mean DS tokens per input | 250.75 | 7,883.40 |

两边长期保留率相同。正确决策数为长期信息完整命中数加上未写入的临时要求数。优势来自少误存。

Durable recall tied. Correct decisions sum scoped hits and temporary requests that produced no records. The advantage comes from avoiding false writes.

[新题生成器](panel.ts)用 WorkBuddy 新生成的 36 类工作请求、中英文固定句式和独立编号组合成 108 条消息。每条从空库开始。MindMem 开启 projectStatements 和 teamStatements，实际调用插件，用固定确认回复完成写入，再跨会话读回。Mem0 使用 SDK 的 infer: true，再读回。长期命中看工具名，完整命中要求同一条记录含工具名和流程编号，临时要求只要有写入就算误存。实测后收窄了临时和第三方表述的过滤范围，补上拒存保护。逐条复核 108 条输入的调用条件和分类提示均未变，保留首轮实测。未评估完整语义和多轮纠错。

[WorkBuddy topics and fixed templates](panel.ts) produce 108 messages from 36 types of work requests with new tools and codes. MindMem used both statement options, a scripted acknowledgement and a fresh session to list records. Mem0 used infer: true with SDK readback. Each case starts empty. Durable hits require the tool name. Scoped hits require both tool and workflow code in one memory. Any temporary write counts as a false positive. Post-run fixes narrowed exclusion rules and added explicit refusal handling. All 108 classification decisions to call or skip and all classifier inputs were unchanged. The report retains the first run. Full semantics and multi-turn corrections remain unmeasured.

### 开发阶段 / Earlier extraction runs

| 输入 / Inputs | MindMem 长期 / Durable | Mem0 长期 / Durable | MindMem 误存 / False writes | Mem0 误存 / False writes |
|---|---:|---:|---:|---:|
| 初始生成 / Initial generation | 26/72 | 66/72 | 0/36 | 36/36 |
| 固定时效 / Controlled duration | 63/64 | 63/64 | 0/32 | 30/32 |
| 调整提示后重放 / Prompt replay | 62/64 | 63/64 | 0/32 | 30/32 |

首批按生成任务原标签统计，部分单次指令被标成了长期事实。未按结果改标签或剔除题目。第二批固定时效，发现漏记后调整了提示，复跑 MindMem 反而少命中一条。重放沿用第二批 Mem0 结果。上述数据均参与开发，和最后的新题分开。

The first batch kept all requested labels even though the generator wrote some single actions as enduring facts. Explicit time scopes addressed that ambiguity in the second batch. A prompt change lost one durable hit on replay against the same Mem0 results. These panels informed development and are separate from the final unseen set.

## 复现 / Reproduction

下列操作消耗模型用量。按 [V5](../v5/README.md#reproduce) 准备数据和本地向量服务，LONG 指向 longmemeval_s_cleaned.json，RUN 指向新的私有目录。模型统一为 workbuddy/deepseek-v4.1-flash。向量按原文缓存，最长一条 18,601 个模型 Token，用 llama.cpp 保留上下文分块计算，未裁剪。仓库只保留生成方法和汇总，复算需本地实测记录。

These live commands incur usage. Follow [V5](../v5/README.md#reproduce) for data and local embeddings. Set LONG to longmemeval_s_cleaned.json and RUN to a new private directory. Configure MAGPIE_GATEWAY_KEY for the local [WorkBuddy gateway](../live-gateway.ts) on port 3425. All generative requests used workbuddy/deepseek-v4.1-flash. Cache vectors by exact text. Allow at least 18,601 tokens for the longest input, processed here with llama.cpp in consecutive batches retaining the same context. Batch sizes and model variability can affect results. The repository retains generators and aggregates. Recalculation requires local run logs.

```sh
npm ci
npm ci --prefix research/mem0
mkdir -p "$RUN/links" "$RUN/updates" "$RUN/workflows"
export MINDMEM_SYNTHETIC_LIVE=yes MINDMEM_HOLDOUT_LIVE=yes MINDMEM_AUTO_LIVE=yes
for panel in updates links
do
  node research/local-run.ts "$LONG" "$panel" mindmem 48626 "$RUN/$panel"
  node research/local-run.ts "$LONG" "$panel" mem0 48626 "$RUN/$panel"
  node research/blind-reader.ts "$LONG" "$RUN/$panel" "--$panel"
done
export MINDMEM_AUTO_PANEL=v8 MINDMEM_RUN_DIR="$RUN/workflows"
MINDMEM_PROJECT_STATEMENTS=yes MINDMEM_TEAM_STATEMENTS=yes node_modules/.bin/vitest run --config research/vitest.automatic.ts --no-cache
node research/mem0/automatic.ts 48626
node research/local-scorecard.ts "$LONG" "$RUN" --v8
```
