# 本地筛选与项目记忆自动提取

[English](README.md) · **简体中文** · [项目首页](../../README.zh-CN.md) · [汇总](summary.json) · [逐题对照](paired.csv) · [运行文件摘要](freeze.json)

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

[MindMem](temporal/mindmem.jsonl) 的召回率在 6 题上领先，其余 86 题与 [Mem0](temporal/mem0.jsonl) 持平。79 题用量更低。[判分](temporal/reader.jsonl)中，只有 MindMem 判对的有 8 题，只有 Mem0 判对的有 10 题。95% 的目标针对原话召回率，回答正确率单独计算。

## 旧多会话题回归

| 题组 | MindMem 平均召回率 · 找全题数 | Mem0 平均召回率 · 找全题数 |
|---|---:|---:|
| [调参子集 24 题](dev24/mindmem.jsonl) | 97.92% · 22 | 93.13% · 21 |
| [前 48 题，含上述 24 题](previous/mindmem.jsonl) | 93.89% · 40 | 92.19% · 40 |
| [其余 73 题](blind/mindmem.jsonl) | 95.39% · 65 | 94.02% · 63 |

[24 道开发题的配对回答](dev24/reader.jsonl)平均消耗 1,416.63 和 1,516.17 个 DS Token，分别判对 18 和 17 题。121 道旧题全部重新跑了本地排序。前 48 题和其余 73 题分别复用 [V5](../v5/mem0.jsonl) 和 [V6](../v6/blind-mem0.jsonl) 的 SDK 排名。除 24 题外，未重跑旧题回答模型。[V6 的额外模型筛选](../v6/README.zh-CN.md)仍可启用，代价是更多用量。这两组旧题当时的首轮召回率分别为 99.65% 和 97.90%。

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

[原始题目](panel.ts) · [生成提示及用量](generation.json) · [MindMem](auto/auto-team.jsonl) · [Mem0](auto/auto-mem0.jsonl)。每类中文和英文各 12 条，最终 72 条的句子和工具名均为新样本。生成提示针对项目陈述和长期规则，只验证单轮提取和工具名是否保留。完整语义、多轮纠错及托管版 Mem0 未测。出题和两边的提取使用同一模型。提取用量只统计实际模型输入和输出，未调用记零。生成题目、判分、本地嵌入和脚本确认单独处理。

### 此前各轮

下表对比各轮首测和最终分类器整组复测的长期标记命中数。首测中的漏记用于改进，复测沿用该批原始 Mem0 对照。没有用复测结果替换首测记录。

| 开发题组 | MindMem 首测 | MindMem 最终版 | Mem0 | 临时误存，最终版 / Mem0 |
|---|---:|---:|---:|---:|
| [第一批](pilot/panel.ts) | 23/32 | 32/32 | 31/32 | 0 / 14，共 16 条 |
| [第二批](round2/panel.ts) | 24/32 | 32/32 | 31/32 | 0 / 14，共 16 条 |
| [第三批](round3/panel.ts) | 39/48 | 48/48 | 47/48 | 0 / 24，共 24 条 |
| [第四批](round4/panel.ts) | 42/48 | 45/48 | 48/48 | 0 / 20，共 24 条 |
| [第五批](round5/panel.ts) | 41/48 | 48/48 | 48/48 | 0 / 24，共 24 条 |

[汇总文件](summary.json)还保留了中间版本的整组复测。早期实现容易漏掉常规要求和部门名称。最终可选路径允许较短的独立陈述带一个引导分句。符合条件的首轮由模型判断是否保存并建议主题，插件直接绑定原文，省去模型重抄。写入仍需通过原话核验和成功结束检查。无长期意图标记不能覆盖旧键。这个选项会让更多消息进入模型和会话日志，仍可能误记或漏记。

## 口径与适用范围

**数据。** 从[固定版本的 LongMemEval-S](../v5/protocol.md) 中选取全部有答案、至少两个会话含用户证据的时间推理题。[读取脚本](../holdout.ts)校验原文件及题号顺序摘要。92 题合计有 218 条题内去重的标注原话。去除首尾空白后，没有一条与此前 121 道多会话题的标注原话完全相同。语料库和干扰项可能重叠。本轮属于按原话判分的跨会话时间推理测试，题型与旧多会话题、LoCoMo 不同。新题计分前已固定排序算法。按题号 SHA-256 排序的前 24 道旧多会话题参与过调参。

**检索。** 每题独立建库，只保留去除首尾空白的完整用户原话，相同文本取最近一次。两边各返回 20 条不同原文，排序时看不到参考答案、标注和日期。Mem0 OSS 3.3.1 使用显式写入，关闭推断。MindMem 结合带检索指令和不带指令的问题向量，降低常见表达的权重，兼顾低频词和事件描述。初排前八条保持原分，其余位置进一步下调长文本权重，可能漏掉较长证据。平均召回率先逐题计算找回的标注原话比例，再对题目等权平均。找全要求一题的全部证据都命中。候选 Token 用 o200k_base 逐条统计完整原文，不含日期和包装。

**用量。** 两边使用相同的本地 Qwen3-Embedding-0.6B Q8 权重，按完整输入文本缓存向量，因此不比较本轮建库时间和时延。两边筛选都未调用生成模型。[回答模型](../blind-input.ts)收到相同指令和 JSON 格式，按排名读取 20 条带日期的原文、当前日期和问题。筛选加回答用量统计 WorkBuddy 实际返回的全部输入和输出 Token，包含格式开销。原文已计入输入，候选估算不重复相加。自动提取和判分另列。两边逐题交替先答。WorkBuddy DS V4.1 Flash 对照参考答案独立评判首个回答，看不到系统名称和另一边的回答。模型判分可能出错。

**插件范围。** 本次测量生产排序函数和统一回答提示，未测完整 DSH 会话。使用时将补丁的 `semanticPort` 指向可信本机嵌入服务，开启 `localEvidence`，保持 `compactSemantic`、`evidenceCandidates` 和 `rerankPort` 关闭。仅对无近期对话、无写入意图、以问号结尾且可核验记录全为无槽位、无摘要的项目原话的请求跳过模型筛选。嵌入失败或输入过大时，在剩余时间内走原流程。仍会核对来源、保留期限、时间顺序和字节上限。示例补丁简单请求选 6 条，最多注入 16 条，每层保留 96 条。要使用同样的候选宽度，可将 `simpleCandidates`、`maxCandidates` 和 `maxEvidence` 设为 20，并为历史和上下文留足容量。回答模型可能收到额外无关原话。移除新增选项即可恢复原流程，存储格式不变。

**复核依据。** [文件摘要](freeze.json)记录最终分类器、排序函数及相关文件。主要检索完成后，本地命令补充了两组旧题入口，并将 SDK 类型声明与可选安装分开，排序算法未变。前 24 题在 48 题复测中的排名文件逐字节一致。[样本](../holdout.ts)和[回答输入](../blind-input.ts)都已固定。新题的 368 次回答和判分已逐条与私有调用记录核对，没有替换答案或未披露的重试。早期提取版本各自保留结果。前五批均为开发数据。最后一批在分类规则固定后生成，没有据此调参。

第五批暴露了中文礼貌表达的漏记问题。分类器现区分礼貌措辞与临时范围，也区分生效日期与限时要求。第四批中两条涉及设计令牌的陈述触发了原有的中英文凭据过滤，仍计入漏记。为保护敏感输入，保留了该过滤。模型仍可能拒绝普通项目事实。关闭新增选项不会删除已保存记录。

## 复核

将 LONG 指向固定版本的清洗后 JSON，在项目根目录使用 Node 24.22.3 执行。以下命令无需密钥，可复核数据文件、题号、原话位置及去重、回答提示摘要、模型标识和用量字段。公开文件不能独立核实服务端账单，也无法对私有回答重新判分。

```sh
npm ci
node research/local-scorecard.ts "$LONG"
node research/local-scorecard.ts "$LONG" research/v7 --pairs
```

实测需消耗模型用量。将 RUN 设为新建的私有目录，参照[本地服务配置](../v5/README.md#reproduce)为长文本留足上下文。本轮用 llama.cpp 10964，普通文本上下文为 4,096，长文本为 9,216 或 16,384。分批方式和浮点精度可能影响接近的排名。本机 127.0.0.1 的 3425 端口需已配置 WorkBuddy 网关，通过环境变量 MAGPIE_GATEWAY_KEY 提供凭据。[适配器](../live-gateway.ts)核验返回的模型标识 `workbuddy/deepseek-v4.1-flash`。请求数据库、原始回答和网关细节请留在私有目录。下方命令只复制旧版自动提取实验记录。所有已公开的题组在后续优化中均应视为回归数据。

```sh
npm ci --prefix research/mem0
export MINDMEM_SYNTHETIC_LIVE=yes MINDMEM_HOLDOUT_LIVE=yes MINDMEM_AUTO_LIVE=yes
mkdir -p "$RUN/auto" "$RUN/dev24" "$RUN/temporal"
for P in dev24 temporal
do
  node research/local-run.ts "$LONG" "$P" mindmem 48626 "$RUN/$P"
  node research/local-run.ts "$LONG" "$P" mem0 48626 "$RUN/$P"
  node research/blind-reader.ts "$LONG" "$RUN/$P" "--$P"
done
export MINDMEM_AUTO_PANEL=v7 MINDMEM_RUN_DIR="$RUN/auto"
MINDMEM_PROJECT_STATEMENTS=yes MINDMEM_TEAM_STATEMENTS=yes node_modules/.bin/vitest run --config research/vitest.automatic.ts --no-cache
node research/mem0/automatic.ts 48626
cp -R research/v7/pilot research/v7/round2 research/v7/round3 research/v7/round4 research/v7/round5 "$RUN/"
for P in previous blind
do
  mkdir -p "$RUN/$P"
  node research/local-run.ts "$LONG" "$P" mindmem 48626 "$RUN/$P"
done
node research/local-scorecard.ts "$LONG" "$RUN"
```
