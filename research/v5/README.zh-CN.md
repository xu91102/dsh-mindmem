# 轻量语义检索跨数据集盲测

[English](README.md) · **简体中文** · [项目首页](../../README.zh-CN.md) · [V4 历史评测](../v4/README.zh-CN.md)

**在独立的 48 题盲测中，轻量模式的平均原文召回率为 92.36%，建索引总耗时比 Mem0 OSS 少 15.31%，候选 Token 少 20.09%。** 双方都找到了 139 条证据中的 125 条。Mem0 找全证据的题数更多。旧题回归见下文。

## 跨会话盲测

[预先约定的口径](protocol.md) · [冻结的源码摘要](freeze.json) · [MindMem 排名](mindmem.jsonl) · [Mem0 排名](mem0.jsonl) · [回答与判分用量](reader.jsonl)

| 48 题，每题单独建索引 | MindMem 轻量模式 | Mem0 OSS 3.3.1 |
|---|---:|---:|
| 前 20 条原文平均召回率 | 92.36% | 92.19% |
| 找全标注证据 | 38/48 | 40/48 |
| 建索引总耗时 | 463.516 秒 | 547.315 秒 |
| 每题 20 条完整候选的平均 Token | 847.08 | 1,060.10 |
| 查询中位数 / 第 95 百分位 | 37 / 132 毫秒 | 187 / 542 毫秒 |
| DS 判为正确的回答 | 37/48 | 31/48 |
| 每题作答平均 DS 输入加输出 Token | 1,420.71 | 1,648.96 |
| 额外判分 DS Token 总量 | 7,225 | 7,480 |

[逐题对照表](paired.csv)显示，MindMem 在 3 题找到更多证据，5 题更少，40 题持平。两边命中的证据总数相同。每题的标注数量不同，按题平均产生了 0.17 个百分点的差距，不足以证明召回稳定领先。MindMem 有 47 题的候选更短，40 题建索引更快。

[LongMemEval](https://github.com/xiaowu0162/LongMemEval) 提供跨会话问题及逐条证据标注。为控制调用量，在 [S 清洗版](https://huggingface.co/datasets/xiaowu0162/longmemeval-cleaned/tree/98d7416c24c778c2fee6e6f3006e7a073259d48f) 121 道可回答的跨会话题中，按题号 SHA-256 升序取前 48 题，全部计分。冻结前检查了字段、样本量、适用条件和输入长度。调参使用 LoCoMo。Mem0 先开始建索引，MindMem 冻结后开始运行。两边检索全部结束后才计算成绩。这批题现已揭晓，不宜再次作为未见盲测集。

每题仅保留用户发言，双方采用相同的原文与问题。去掉首尾空白、跳过空文本，在同一段历史内按完全相同的文本去重，共 11,432 条。重复原话以最后一次出现的编号为准，任一出现位置有标注就算一条有效证据。MindMem 还使用会话内的相邻位置。检索时两边都看不到参考答案、证据编号或命中标记。为贴合项目记忆只保存用户原话的场景，未索引助手回复。本次结果不能直接与完整聊天历史的官方榜单比较。

每题用前 20 条不同原文里命中的标注数除以该题不同标注的总数，再对 48 题取平均。候选 Token 是用 `o200k_base` 逐条编码完整原话后求和。建索引从得到规整后的历史开始计时，包括向量化、本地检索准备或 SDK 初始化和显式写入。查询耗时包含问题向量化。两边在同一台 Apple M5 上分批运行，机器负载会影响结果。每题重新建索引，两轮之间不复用向量。DSH 插件按需嵌入已核验记录，这里的独立索引实验没有测桌面端的持久化缓存。

## WorkBuddy 作答与判分

两边[作答请求](../blind-input.ts)都带上完整的 20 条候选、对应会话日期、当前日期与问题。作答和判分统一使用 WorkBuddy 的 `workbuddy/deepseek-v4.1-flash`，温度 0，关闭思考，双方按题交替先后次序。作答请求不提供系统名称、检索标签或参考答案。判分时只提供问题、参考答案和单方回复。使用同一模型自评可能有共同偏差。复核脚本重建请求摘要并单列模型用量。原始文本留在本地。仓库保留来源编号、计时、SHA-256 摘要、用量和判定。

DS 判定两边都答对 30 题、都答错 10 题，只有 MindMem 答对 7 题，只有 OSS 答对 1 题。MindMem 作答使用 65,628 个输入和 2,566 个输出 Token，Mem0 分别为 76,334 和 2,816。全部 96 次作答和 96 次判分均与网关用量记录核对一致，无重试。

V4 平均每题 154.92 个 DS Token 来自另一套 112 个短场景。本次 48 题需要读取更多证据，分别统计候选、作答和判分的 Token。两组都未测 Mem0 托管服务或自动事实提取。

## 开发集回归

[原始指标](summary.json)来自同一机器重跑的 193 道 LoCoMo 多跳题。该数据集参加了调参。轻量模式在这里没有达到 80% 召回目标，且低于 V4 的 75.83%。在这批有说话人标注的长对话里，优先追求召回时建议继续用原模式。

| LoCoMo 回归 | 平均召回率 | 找全证据 | 平均候选 Token | 建索引总耗时 |
|---|---:|---:|---:|---:|
| [MindMem 轻量模式](compact-eval.jsonl) | 67.11% | 72/193 | 605 | 120.187 秒 |
| [Mem0 OSS](oss-old.jsonl) | 50.26% | 41/193 | 613 | 122.431 秒 |

[V4 原模式](../v4/README.zh-CN.md#多跳原文检索)分别对每条发言和相邻的两条发言做嵌入。轻量模式在 DSH 内对不同原文各编码一次，用同会话相邻记录与问题的相关度补充线索。识别到英文说话人姓名时，提高第一人称改写的权重。保留最相关的前四分之一，再按 UTF-8 字节数对较长的原话做有上限的对数降权。排序后独立统计完整原话的 Token。要启用可在配置了 `semanticPort` 的情况下设置 `compactSemantic: true`。默认语义排序仍使用相邻发言嵌入。移除该项即可恢复相邻发言嵌入，无需迁移已保存的记录。

## 复现

使用 Node 24.22.3 和上方指定数据文件。计分脚本会核对数据及题号摘要、来源位置及去重、候选全文长度和作答请求摘要，不需要凭据。

```sh
npm ci
node research/blind-scorecard.ts /path/to/longmemeval_s_cleaned.json
npm ci --prefix research/mem0
```

重跑时将 DATA 设为数据文件路径，RUN 设为新建的私有目录。在可信回环端口启动[指定嵌入模型](../v3/README.zh-CN.md#复现)。本次使用 Metal 和 llama.cpp 构建 10964，增大上下文以接收长发言。服务和评测在不同终端运行。

```sh
llama-server --embedding --pooling last -np 1 -c 16384 --port 48626 -m Qwen3-Embedding-0.6B-Q8_0.gguf -ngl 99 -b 16384 -ub 16384 --host 127.0.0.1 --no-webui
node research/blind.ts "$DATA" mem0 48626 "$RUN/mem0.jsonl"
node research/blind.ts "$DATA" mindmem 48626 "$RUN/mindmem.jsonl"
node research/blind-scorecard.ts "$DATA" "$RUN" --retrieval-only
node research/multihop.ts /path/to/locomo10.json eval --compact 48626
node research/multihop.ts /path/to/locomo10.json eval --mem0 48626
```

下列命令会向 WorkBuddy 发送公开题集文本并消耗额度。为 3425 端口的网关私下配置 `MAGPIE_GATEWAY_KEY`，仅在本地保存 `private.jsonl` 和预算数据库。

```sh
MINDMEM_HOLDOUT_LIVE=yes MINDMEM_SYNTHETIC_LIVE=yes node research/blind-reader.ts "$DATA" "$RUN"
node research/blind-scorecard.ts "$DATA" "$RUN"
```
