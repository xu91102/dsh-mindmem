# 本地筛选与项目记忆自动提取

[English](README.md) · **简体中文** · [项目首页](../../README.zh-CN.md) · [汇总](summary.json)

在 92 道新跨会话时间推理题上，MindMem 找回更多标注原话，筛选加回答平均节省 **10.22%** 的 WorkBuddy Token。自动判分中 Mem0 多答对两题。最早的 48 道旧题上，本地模式未达到 95% 召回。两个新选项都默认关闭。隐含团队事实两边持平。全部长期标记少保留两条，临时要求误存更少。

| 新时间推理题 | MindMem | Mem0 OSS 3.3.1 |
|---|---:|---:|
| 前 20 条原话平均召回率 | **98.88%** | 96.74% |
| 命中的标注原话 | 214/218 | 206/218 |
| 证据找全 | 89/92 | 86/92 |
| 平均候选原文 Token | 903.52 | 1,069.55 |
| 平均 DS 筛选 Token | 0 | 0 |
| 平均 DS 筛选加回答 Token | **1,490.77** | 1,660.39 |
| 模型判对 | 69/92 | **71/92** |

MindMem 的召回率在 6 题上领先，其余 86 题与 Mem0 持平。79 题用量更低。判分中，只有 MindMem 判对的有 8 题，只有 Mem0 判对的有 10 题。95% 的目标针对原话召回率，回答正确率单独计算。

## 旧多会话题回归

| 题组 | MindMem 平均召回率 · 找全题数 | Mem0 平均召回率 · 找全题数 |
|---|---:|---:|
| 前 48 题 | 93.89% · 40 | 92.19% · 40 |
| 其余 73 题 | 95.39% · 65 | 94.02% · 63 |

原回归对照沿用 [V5](../v5/README.zh-CN.md) 和 [V6](../v6/README.zh-CN.md) 的 SDK 排名。现在重跑会在本地重建两组基线。此处 121 道旧题只比较检索。

## 自动提取

每条输入都从空库开始，不含记忆命令。每版实现固定后，由 WorkBuddy DS V4.1 Flash 另生成中英文输入，两边使用相同句子。MindMem 同时启用 `projectStatements` 和 `teamStatements`，由真实模型决定是否写入，脚本确认本轮完成，再开新会话执行 `memory list`。Mem0 用 OSS SDK 的 `infer: true` 写入后读取存储。长期命中要求落库内容包含指定工具名，忽略大小写。临时误存按**是否产生任何记录**计算，即使没存下工具名也算。

| 最终新题 | MindMem | Mem0 OSS |
|---|---:|---:|
| 偏好及常规要求 | 22/24 | 24/24 |
| 隐含团队事实 | 23/24 | 23/24 |
| 长期标记保留合计 | 45/48 | 47/48 |
| 临时要求误存 | 0/24 | 22/24 |
| 提取模型调用次数 | 45/72 | 72/72 |
| 每条输入平均提取 DS Token | 175.63 | 7872.26 |

隐含团队事实两边同为 23/24。常规要求 MindMem 少保留两条。MindMem 漏掉的三条中，两条英文规则未通过提取前的筛选，一条含“password”的工单描述被凭据过滤拦下。Mem0 误存了 22 条临时要求，MindMem 为零。长期标记保留总数仍差两条。

[本地出题脚本](../generate-team.ts) · [提示和校验规则](panel.ts)。每类中文和英文各 12 条，最终 72 条的句子和工具名均为新样本。生成提示针对项目陈述和长期规则，只验证单轮提取和工具名是否保留。完整语义、多轮纠错及托管版 Mem0 未测。出题和两边的提取使用同一模型。提取用量只统计实际模型输入和输出，未调用记零。生成题目、判分、本地嵌入和脚本确认单独处理。

## 口径与适用范围

**数据。** 从[固定版本的 LongMemEval-S](../v5/protocol.md) 中选取全部有答案、至少两个会话含用户证据的时间推理题。[读取脚本](../holdout.ts)校验原文件及题号顺序摘要。92 题合计有 218 条题内去重的标注原话。去除首尾空白后，没有一条与此前 121 道多会话题的标注原话完全相同。语料库和干扰项可能重叠。本轮属于按原话判分的跨会话时间推理测试，题型与旧多会话题、LoCoMo 不同。新题计分前已固定排序算法。按题号 SHA-256 排序的前 24 道旧多会话题参与过调参。

**检索。** 每题独立建库，只保留去除首尾空白的完整用户原话，相同文本取最近一次。两边各返回 20 条不同原文，排序时看不到参考答案、标注和日期。Mem0 OSS 3.3.1 使用显式写入，关闭推断。MindMem 结合带检索指令和不带指令的问题向量，降低常见表达的权重，兼顾低频词和事件描述。初排前八条保持原分，其余位置进一步下调长文本权重，可能漏掉较长证据。平均召回率先逐题计算找回的标注原话比例，再对题目等权平均。找全要求一题的全部证据都命中。候选 Token 用 o200k_base 逐条统计完整原文，不含日期和包装。

**用量。** 两边使用相同的本地 Qwen3-Embedding-0.6B Q8 权重，按完整输入文本缓存向量，因此不比较本轮建库时间和时延。两边筛选都未调用生成模型。[回答模型](../blind-input.ts)收到相同指令和 JSON 格式，按排名读取 20 条带日期的原文、当前日期和问题。筛选加回答用量统计 WorkBuddy 实际返回的全部输入和输出 Token，包含格式开销。原文已计入输入，候选估算不重复相加。自动提取和判分另列。两边逐题交替先答。WorkBuddy DS V4.1 Flash 对照参考答案独立评判首个回答，看不到系统名称和另一边的回答。模型判分可能出错。

**插件范围。** 本次测量生产排序函数和统一回答提示，未测完整 DSH 会话。使用时将补丁的 `semanticPort` 指向可信本机嵌入服务，开启 `localEvidence`，保持 `compactSemantic`、`evidenceCandidates` 和 `rerankPort` 关闭。仅对无近期对话、无写入意图、以问号结尾且可核验记录全为无槽位、无摘要的项目原话的请求跳过模型筛选。嵌入失败或输入过大时，在剩余时间内走原流程。仍会核对来源、保留期限、时间顺序和字节上限。示例补丁简单请求选 6 条，最多注入 16 条，每层保留 96 条。要使用同样的候选宽度，可将 `simpleCandidates`、`maxCandidates` 和 `maxEvidence` 设为 20，并为历史和上下文留足容量。回答模型可能收到额外无关原话。移除新增选项即可恢复原流程，存储格式不变。

## 复核

在项目根目录使用 Node 24.22.3 和 `npm ci`。将 LONG 指向[固定版本的 LongMemEval-S](../v5/protocol.md)。实测需消耗模型用量。将 RUN 设为新建的私有目录，参照[本地服务配置](../v5/README.md#reproduce)为长文本留足上下文。本轮用 llama.cpp 10964，普通文本上下文为 4,096，长文本为 9,216 或 16,384。分批方式和浮点精度可能影响接近的排名。本机 127.0.0.1 的 3425 端口需已配置 WorkBuddy 网关，通过环境变量 MAGPIE_GATEWAY_KEY 提供凭据。[适配器](../live-gateway.ts)核验返回的模型标识 `workbuddy/deepseek-v4.1-flash`。请求数据库、原始回答和网关细节请留在私有目录。两边的提取器共用一次生成的本地题组。模型重新出题时措辞可能不同。每条新结果记录输入的 SHA-256 摘要，计分时逐一与本地题组核对。先前没有摘要的记录需用对应原始输入补齐后复算。

```sh
npm ci --prefix research/mem0
export MINDMEM_SYNTHETIC_LIVE=yes MINDMEM_HOLDOUT_LIVE=yes MINDMEM_AUTO_LIVE=yes
mkdir -p "$RUN/auto"
for panel in temporal previous blind; do
  mkdir -p "$RUN/$panel"
  for engine in mindmem mem0; do
    node research/local-run.ts "$LONG" "$panel" "$engine" 48626 "$RUN/$panel"
  done
done
node research/blind-reader.ts "$LONG" "$RUN/temporal" --temporal
export MINDMEM_AUTO_PANEL=v7 MINDMEM_RUN_DIR="$RUN/auto"
node research/generate-team.ts
MINDMEM_PROJECT_STATEMENTS=yes MINDMEM_TEAM_STATEMENTS=yes node_modules/.bin/vitest run --config research/vitest.automatic.ts --no-cache
node research/mem0/automatic.ts 48626
node research/local-scorecard.ts "$LONG" "$RUN"
```

最后一条命令离线读取本地结果，加 `--pairs` 可导出逐题 CSV 并保留在本地。
