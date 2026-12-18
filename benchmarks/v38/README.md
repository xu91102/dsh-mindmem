# V38 · 自动记忆提取盲测 / Blind extraction study

[PR #9 三组对照 / Current three-arm comparison](pr9.md) · 以下为历史 V38 数据 / Historical V38 results below.

[最终实测 / Results](summary.json) · [场景 / Settings](requests.ts) · [评分 / Scoring](score-intent.ts) · [复现 / Reproduction](#reproduction)

## 实测结果 / Results

2026-12-15。两个系统均通过 WorkBuddy 使用 `workbuddy/deepseek-v4.1-flash`。本次测试比较单轮消息写入与读回。每条消息使用独立的空库。

Both systems used the same WorkBuddy model and received the same 600 messages in isolated, empty stores. This study measures single-turn extraction and readback.

| 指标 / Metric | MindMem | Mem0 OSS 3.3.1 |
|---|---:|---:|
| 综合正确率 / Overall | 99.33% (596/600) | 66.33% (398/600) |
| 长期命中 / Durable | 99% (396/400) | 98.25% (393/400) |
| 普通陈述命中 / Ordinary | 99.5% (199/200) | 97% (194/200) |
| 主动记忆命中 / Directed | 98.5% (197/200) | 99.5% (199/200) |
| 临时误存 / Temporary writes ↓ | 0% (0/200) | 97.5% (195/200) |
| 提取 Token / Message ↓ | 228.6 | 7,919.29 |
| 提取 Token / Call ↓ | 346.36 | 7,919.29 |
| 提取调用 / Calls | 396 | 600 |
| 提取用量 / Total tokens | 137,158 | 4,751,572 |

综合正确数为 400 条长期信息的命中数加 200 条临时例外的正确拒存数。两类样本的比例会影响综合正确率。普通与主动两组的场景不同，组间差距不能单独归因于用户是否要求记忆。

Overall accuracy counts durable hits and correct temporary skips. The result depends on that mix. Ordinary and directed panels have different domains, so their difference does not isolate the effect of explicit intent.

| 配对结果 / Paired outcomes | 双方正确 / Both | 仅 MindMem 正确 / MindMem only | 仅 Mem0 正确 / Mem0 only | 双方错误 / Neither |
|---|---:|---:|---:|---:|
| 普通 / Ordinary | 193 | 6 | 1 | 0 |
| 主动 / Directed | 196 | 1 | 3 | 0 |
| 长期合计 / Durable total | 389 | 7 | 4 | 0 |
| 临时未写入 / Correct skips | 5 | 195 | 0 | 0 |

| 组别 / Panel | 系统 / System | 规则 / Rules | 做法 / Practices | 调用前漏记 / Miss before call | 调用后漏记 / Miss after call | 临时误存 / Writes | 调用 / Calls | 用量 / Tokens |
|---|---|---:|---:|---:|---:|---:|---:|---:|
| 普通 / Ordinary | MindMem | 100 | 99 | 1 | 0 | 0 | 199 | 66807 |
| 普通 / Ordinary | Mem0 OSS | 99 | 95 | 0 | 6 | 99 | 300 | 2374210 |
| 主动 / Directed | MindMem | 98 | 99 | 3 | 0 | 0 | 197 | 70351 |
| 主动 / Directed | Mem0 OSS | 100 | 99 | 0 | 1 | 96 | 300 | 2377362 |

每组含 100 条长期规则、100 条团队做法和 100 条临时例外，中英文各半。长期命中要求同一条记忆同时包含工具名和流程编号。临时消息有任何写入就计一次误存。MindMem 从新会话读取记忆列表，Mem0 调用 SDK 的 `getAll`。提取 Token 为网关返回的输入和输出之和。每条消息均值把未调用模型的消息计为 0，每次调用均值只统计完成的调用。出题和本地嵌入不计入提取。临时拒存是本研究的产品偏好，Mem0 默认自动提取没有相同的拒存目标。

Each panel has 100 standing rules, 100 team practices and 100 temporary exceptions, split evenly between English and Chinese. A durable hit requires the tool name and workflow code in a single stored memory. Any write on an exception counts as a false write. MindMem reads the memory list in a new session and Mem0 uses its SDK. Extraction tokens include reported input and output usage. Message averages count local skips as zero. Call averages use completed requests. Both exclude generation and embedding.

The temporary-skip criterion reflects a MindMem product goal. The default Mem0 extractor can intentionally retain short-lived facts.

## 检查与限制 / Verification and limits

出题前已固定在线受测实现、场景、随机种子和计分规则。两组共用 60 次成功出题调用，消耗 136,693 Token。出题和提取均在第一次尝试时完成。两边的 1,200 条观察记录均已核对输入摘要、模型名与用量账本。

将草稿做 Unicode NFKC 归一化，忽略大小写、标点、空格和下划线后，本批内部无重复，与本地 30,300 条历史消息和 840 条作废草稿也无相同文本。标签由双语出题指令指定。此检查不能排除同义改写，标识符命中也不能证明语义完整。未评测托管版、长期更新、多跳检索、问答或延迟。

The online implementation, settings, seeds and scoring rules were fixed before generating the holdout. Generation took 60 completed calls and 136,693 tokens. All generation and extraction requests completed on the first attempt. The input hashes, model names and usage ledgers matched all 1,200 observations.

Normalized drafts were unique within the run and disjoint from 30,300 archived messages and 840 discarded drafts. Normalization uses Unicode NFKC, case folding and removal of non-word characters and underscores. This check cannot exclude paraphrases. Labels come from the generation instructions. Identifier matches cannot establish semantic fidelity. Hosted Mem0, long-term updates, multi-hop recall, answers and latency were outside this run.

## 漏记与版本核对 / Misses and version checks

MindMem 漏记的 4 条长期信息都在本地被拦下，其中 3 条是主动保存请求。中英文长期信息各 200 条，MindMem 分别命中 197 和 199 条，Mem0 分别命中 196 和 197 条。

同批输入离线对照 V37 与 V38 的送审路径。两版都送审 396 条，所有输入相同。V37 未在新题上再次调用在线模型。不同批次的分差不能归因于本轮代码。

盲测使用出题前冻结的 V38。独立审查期间另用回归用例收紧了个人资料、附加指令和限时规则的筛选，修复了一般举例及格式校验声明的误拦截。对照在线受测版与修复版，在 600 条输入上逐条比较是否调用、系统提示与用户文本摘要，并用相同的固定提议核对写入路径，均无差异。表内得分只来自在线读回，修复版没有单独重跑在线模型。

Of 400 durable messages, MindMem skipped 4 locally and missed 0 after a call. The directed panel had 3 pre-call misses. On the 200 Chinese and 200 English durable messages, MindMem scored 197 and 199, respectively. Mem0 scored 196 and 197.

The V37 comparison replayed the routing decisions offline on these same messages. Both versions would send the same 396 inputs. A difference between studies cannot be attributed to this code change. There was no online V37 run on this holdout.

The online run used V38 as frozen before generation. Separate regression cases from independent review prompted stricter checks for personal data, extra instructions and expiry, and fixes for explicit preferences with examples or format checks. Offline replay of all 600 messages confirmed the same call decisions, system and user prompt hashes, and storage paths under a fixed proposal for the measured and revised code. Only online readbacks count toward the scores. The revised code was not run online a second time.

## 目标核对 / Targets

主动记忆要达到 100% 还差 3 条，长期命中要达到 99.5% 还差 2 条。主动记忆比 Mem0 少 2 条，长期合计多 3 条。这一差距较小。综合正确数相差 198 条，其中 195 条来自临时拒存。每条消息和每次模型调用的平均提取用量均低于 400 Token。

MindMem fell three hits short of 100% directed extraction and two short of 99.5% durable extraction. It recorded two fewer directed hits and three more total durable hits than Mem0. The gap is small. Correct temporary skips account for 195 of the 198 additional correct outcomes. Both token averages were below 400.

<a id="reproduction"></a>
## 复现 / Reproduction

先按[准备步骤](../README.md#setup)安装依赖，在主仓库根目录执行下面的命令。

Run these commands at the [project root](../README.md#setup).

### 复算本地记录 / Rescore an existing run

使用 Node.js 24.22.3 运行以下命令。将 `RUN` 设为已完成的实验目录，目录内应有 `ordinary/` 和 `direct/`。复算只读取本地文件。仓库中的汇总不含逐条记录，无法单独用于复算。

Use Node.js 24.22.3 in the workspace. Set `RUN` to the completed run directory containing `ordinary/` and `direct/`. Rescoring is offline and requires the private run files. The published summary alone contains no per-message observations.

```sh
npm ci
node benchmarks/v38/score-intent.ts "$RUN"
node benchmarks/v38/paired.ts "$RUN"
```

### 在线复跑 / Live run

单独启动 Mem0 对照组使用的本地嵌入服务。实测使用 llama.cpp b10964 和 [Qwen3-Embedding-0.6B Q8_0](https://huggingface.co/Qwen/Qwen3-Embedding-0.6B-GGUF/tree/370f27d7550e0def9b39c1f16d3fbaa13aa67728)。在模型目录下运行以下命令。

Start the Mem0 embedding service in a separate terminal from the model directory. The study used llama.cpp b10964 and the Qwen3 model linked above.

```sh
llama-server --embedding --pooling last -np 1 -c 8192 --port 48626 -m Qwen3-Embedding-0.6B-Q8_0.gguf -ngl 99 -b 8192 -ub 8192 --host 127.0.0.1 --no-webui
```

Qwen3 GGUF SHA-256 `06507c7b42688469c4e7298b0a1e16deff06caf291cf0a5b278c308249c3e439`

在本机端口 3425 启动 [WorkBuddy 网关](live-gateway.ts)，在环境中私下配置 `MAGPIE_GATEWAY_KEY`。当前代码开启 `autoExtract`。设置 `MEM0_COMPARE_BOTH=yes` 即可在同一批消息上依次运行默认和仅保留长期信息的两组对照。Mem0 使用 `infer: true`。生成阶段允许从已完成的批次继续，重新请求会消耗模型额度。

Run the local WorkBuddy gateway on port 3425 with `workbuddy/deepseek-v4.1-flash` and set `MAGPIE_GATEWAY_KEY` privately. Current code enables `autoExtract`. Set `MEM0_COMPARE_BOTH=yes` to run both default and durable-only Mem0 inference on the same inputs. Generation can reuse completed batches. New requests consume quota.

```sh
set -eo pipefail
umask 077
npm ci
npm ci --prefix benchmarks/v38/mem0
export RUN="$(mktemp -d)/v38"
export PORT=48626 MEM0_COMPARE_BOTH=yes MINDMEM_INTENT_LIVE=yes MINDMEM_GENERATION_RESUMES=7
bash benchmarks/v38/extract.sh
node benchmarks/v38/score-intent.ts "$RUN" | cmp - "$RUN/v38-summary.json"
node benchmarks/v38/paired.ts "$RUN"
MEM0_FAIR_INSTRUCTIONS=yes node benchmarks/v38/score-intent.ts "$RUN" | cmp - "$RUN/v38-fair-summary.json"
MEM0_FAIR_INSTRUCTIONS=yes node benchmarks/v38/paired.ts "$RUN"
```

种子只固定标识符，新生成的消息和分数可能变化。与历史语料的查重单独进行。以下指纹仅对应原始盲测。

Seeds determine identifiers. A fresh run can produce different messages and scores. The historical overlap check used private archives separately. The fingerprint below identifies the original holdout.

样本指纹 / SHA-256 of the 600 input hashes, ordinary then directed in shard and row order, one lowercase hex digest per line including a final LF

`bf893aba8fa503b8ecdece1c9d8eeec06cd39f3c7c0b09a997cd34a036d3a1c9`
