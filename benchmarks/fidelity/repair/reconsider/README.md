# 失败后的纠错与重复任务复用

2026-12-17，16 个新开源项目，三轮四组。**MindMem 在本轮首稿和两次内总分领先，未达到稳定领先标准。** 优势集中在重做已经解决的问题。首次会话两稿都失败时，四组在新会话的首稿都只解决了 2/12。网关故障和输出截断进一步限制了结论。

## 真实修复任务

每组 96 次修复，含 48 次空库任务和 48 次原题重做。首稿未通过才允许再试一次，无效输出也占次数。首次会话用相同输入共享模型回答，四组首稿都通过 33/48，两次内通过 36/48。重做使用原始代码、新会话和本组自己的存储。

| 组别 | 首稿 /96 | 两次内 /96 | 重做首稿 /48 | 重做两次内 /48 | 先前已解决，重做首稿 /36 | 先前未解决，重做首稿 /12 |
|---|---:|---:|---:|---:|---:|---:|
| MindMem | 71 | 76 | 38 | 40 | 36 | 2 |
| 简化 MindMem | 70 | 75 | 37 | 39 | 35 | 2 |
| Mem0 默认 | 68 | 75 | 35 | 39 | 33 | 2 |
| Mem0 编程 | 67 | 74 | 34 | 38 | 32 | 2 |

| 每轮首稿、两次内、重做首稿 | 第一轮 | 第二轮 | 第三轮 |
|---|---|---|---|
| MindMem | 23、24、12 | 26、27、14 | 22、25、12 |
| 简化 MindMem | 22、23、11 | 26、27、14 | 22、25、12 |
| Mem0 默认 | 22、24、11 | 26、27、14 | 20、24、10 |
| Mem0 编程 | 22、25、11 | 25、26、13 | 20、23、10 |

[预先固定的规则](protocol.md)要求每轮首稿和重做首稿严格领先，两次内通过数至少持平。按项目汇总三轮首稿差异后，胜多于负，去掉平局的双侧精确符号检验对两个 Mem0 配置均需 p < 0.025。每个项目只投一票。

- 对默认组 3 胜、0 负、13 平，p = 0.25。第二轮首稿和重做首稿持平。
- 对编程组 5 胜、1 负、10 平，p = 0.21875。第一轮两次内少过一题。
- 对简化组 3 胜、2 负、11 平，p = 1。该组使用同一版检查器和模型，保留模型选择与反馈，移除了历史解释中的执行路径和额外经验归纳。两组没有一次额外归纳建议送达，无法据此估计归纳功能的价值。

## 记忆和纠错

曾经通过的 36 项中，MindMem 在列表和重做输入中各有 34 项能找到原替换文本，34 项重做首稿与先前通过的编辑完全相同。简化组对应 35、35、34，Mem0 默认组 22、22、30，编程组 23、23、28。原文出现或编辑一致都无法证明模型依赖了记忆。MindMem 重做时首次选读有 21 份可核验的复用判断、6 份适配判断、21 份没有有效判断。未采纳、缺少材料、无效输出及请求异常都可能使判断缺失。

重做时，MindMem 首稿发生了 7 次实际回归失败，第二稿救回 2 次，另有 3 次首稿编辑无效。默认组回归失败后救回 1/7，编程组 0/8。若对齐同题同轮，纳入所有首稿未通过情形，MindMem 对默认组和编程组各有 9 对共同首稿失败，均为 MindMem 救回 2 次、对方救回 1 次。这些配对中没有双方交出相同非空失败编辑的实例。各组面对的反例不同。

独立回放了上一轮 `codeowners 0.4.1` 的三份 MindMem 失败补丁，逐一核对原编辑摘要。旧版三次都缺少进度。新版显示两次前进到后续断言，另一次仍在原断言失败。只复核证据定位，未用旧题重新给模型计分。

## 同一个失败补丁下的单次纠错

每个项目预先选定[一份错误补丁](failures.json)，确认替换行实际执行，原先失败的检查已通过，后面的断言仍失败。单独比较上一版和本轮诊断，各三轮。两版每对任务的原始源码、上下文、要求和失败编辑哈希相同。按轮次和项目交替先后顺序。无历史、无选读、无上次模型假设，每组各调用一次模型，回到原文件修改。该实验比较共享诊断能力，没有给任何记忆系统加分。

| 版本 | 每轮通过 /16 | 总通过 /48 | 真实回归失败 | 无效编辑（含请求失败） | 无异常的配对通过 /35 |
|---|---|---:|---:|---:|---:|
| 上一版 | 11、11、12 | 34 | 5 | 9 | 30 |
| 本轮 | 12、13、13 | 38 | 5 | 5 | 31 |

本轮按项目 5 胜、1 负、10 平，双侧 p = 0.21875。上一版有 4 次网关故障、4 次超时，本轮 4 次故障、1 次超时。去掉任一侧受影响的配对，剩 35 对，按项目 1 胜、1 负、14 平，p = 1。双方各有 4 次实际回归失败。35 对中，29 对都通过，3 对都未通过。新版修好了旧版未通过的 2 对，也丢掉了旧版通过的 1 对，净多通过 1 次。旧版唯一的无效编辑在新版仍未通过。该结果无法证明根因判断稳定改善。两版均未原样重交预设失败编辑。

这 16 个错误都使断言进度变为 `later`，两版均能观察到进度。新版另能区分在失败断言中执行过替换行的 12 题、只在此前执行过的 2 题和无法判定的 2 题。该样本无法单独衡量只断言已保存结果时的位置修复，也不能代表所有自然产生的错误。

## 请求与敏感性分析

| 组别 | 实发 | 网关故障 | 超时 | 截断 | 已知输入 token | 已知输出 token |
|---|---:|---:|---:|---:|---:|---:|
| MindMem | 242 | 28 | 4 | 2 | 403,298 | 299,105 |
| 简化 MindMem | 242 | 35 | 0 | 1 | 319,923 | 284,326 |
| Mem0 默认 | 252 | 35 | 1 | 4 | 1,040,969 | 456,622 |
| Mem0 编程 | 250 | 54 | 0 | 9 | 869,620 | 424,936 |

主实验共 986 次请求，报告 4,098,799 个输入和输出 token。共享冷启动只记在发起方，未报告用量的失败不补估，本地嵌入未计入。按[调用顺序](sdk-status.json)及脚本推算，默认组 96 次记忆写入中有 9 次不可用、3 次截断，编程组有 27 次不可用、9 次截断。其中分别有 2 次和 16 次写入不可用发生在重做之前。请求成功也不能证明写入有效。

48 个项目与轮次组合中，37 个至少有一组受请求异常影响。配对复核时，两组任一请求中断或截断即去掉该轮该项目，也保守排除由第三组发起、可能受影响的共享冷启动。

| 对比 | 剩余项目 | 剩余任务 /96 | 首稿通过（MindMem、对方） | 两次内通过（MindMem、对方） |
|---|---:|---:|---|---|
| 默认组 | 11 | 36 | 36、35 | 36、36 |
| 编程组 | 8 | 22 | 22、22 | 22、22 |

排除后没有共同首稿失败样本，剩余任务集中在容易一次修复的情形。服务稳定时的真实纠错差异仍然未知。

## 范围与复核

[题库](cases.json)绑定 32 个 PyPI 发行包摘要，16 个规范化包名与历史筛过的 298 个不重合。采样前 `bottle` 未通过现有检查，替换为 `cronsim`。每题原版失败、修复版通过、只移植参考修改也通过。问题描述和聚焦测试由本实验编写。模型可见已定位的上下各 24 行源码，每次最多再选两个片段，单次修改 1 至 4 行、替换为最多 6 行。模型看不到测试正文和参考补丁。评分覆盖指定回归，不能外推到自主定位、全仓测试、跨项目迁移或其他模型。补充检查发现 `h11` 的原测试没有核对报错范围。对主实验所有通过的 17 条记录（2 个不同编辑）[单独回放](check_messages.py)，在状态码 199 和 1000 下都报告正确的 `[200, 1000)`，不改变主分。

四组共同使用 `workbuddy/hy4flash-free`、温度 0、JSON 输出、每次 4,096 输出 token 含推理、120 秒超时、最多六个并发请求。每稿一次选读和一次起草，历史输入上限 8,000 个 UTF-16 码元。实际存储请求数和输入长度随系统变化。Mem0 OSS JS 3.3.1 两组都对完整修复对话执行推断，用 Qwen3-Embedding-0.6B Q8_0 搜索最多 20 条。编程组使用[缩短的编程指令](../run.ts)，保留成功经验、失败反例和适用条件。四组共享新版纠错证据。控制实验只比较诊断版本。

主实验冻结后，生产代码统一了旧回执的事件引用下界，避免无可引用事件的检查耗掉重审机会。采样版与完成这两项修正的版本各自重放 109 个不同判定，生成的主报告逐字节相同。随后又修正了待写入记忆的撤回、取消检查时的子进程清理、通过状态与输入的绑定以及有效反例的配对。这些采样后改动均未重新请求模型，表中成绩仅对应采样版。

公开的[主记录](results.json)、[用量](usage.json)和[诊断对照](probe-results.jsonl)包含摘要与结构化计数。复核须同时执行评分器和审计脚本。摘要只能核对记录一致性，无法重建私有模型回答或独立证明请求来源。用 Node 24、CPython 3.12，在[主仓库根目录](../../../README.md#setup)安装依赖后执行以下离线检查。

```sh
D=benchmarks/fidelity/repair
R="$D/reconsider"
export MINDMEM_REPAIR_COHORT=path MINDMEM_CALL_STUDY=yes MINDMEM_CONTRAST_STUDY=yes
export MINDMEM_CONDITION_STUDY=yes MINDMEM_OBSERVED_STUDY=yes MINDMEM_WITNESS_STUDY=yes
export MINDMEM_REVISION_STUDY=yes MINDMEM_RECONSIDER_STUDY=yes
unset MINDMEM_LOCAL_REPAIR_STUDY MINDMEM_TRANSFER_INPUTS MINDMEM_REPAIR_LIVE MINDMEM_SYNTHETIC_LIVE
shasum -a 256 -c "$R/verification.sha256"
node "$D/score.ts" --verify "$R/results.json"
python3.12 -IB "$D/observed/paired.py" "$R/results.json"
python3.12 -IB "$R/audit.py"
python3.12 -IB "$R/probe-audit.py"
python3.12 -IB -m unittest discover -s "$R" -p 'test_audit.py'
```

### 重新采样

先按[归档步骤](../../../README.md#archive)导出评测时的完整仓库并进入副本。在副本中保留上述变量，再用[采样版还原补丁](recorded.patch)恢复冻结文件。以下命令会在 macOS 上执行审核过的上游代码并调用模型，需要本机 3425 端口提供相同的免密网关和[48626 端口的嵌入服务](../../../v38/README.md#reproduction)。重新采样结果可能不同。

```sh
D=research/fidelity/repair
R="$D/reconsider"
git apply "$R/recorded.patch"
npm ci --prefix research/v38/mem0
export INPUTS="$(mktemp -d /tmp/mindmem-reconsider.XXXXXXXX)"
export INPUTS="$(cd "$INPUTS" && pwd -P)"
uv venv --python 3.12 "$INPUTS/py"
uv pip install --python "$INPUTS/py/bin/python" -r "$R/requirements.txt"
"$INPUTS/py/bin/python" -IB "$D/prepare.py" "$INPUTS"
"$INPUTS/py/bin/python" -IB "$D/worker.py" verify
unset MAGPIE_GATEWAY_KEY OPENAI_API_KEY
export MINDMEM_LOCAL_GATEWAY=yes MINDMEM_RUNNERS=6
MINDMEM_REPAIR_LIVE=yes RUN="$INPUTS/live" bash "$D/run.sh"
node "$D/score.ts" "$INPUTS/live" > "$INPUTS/results.json"
node "$D/score.ts" --verify "$INPUTS/results.json"
python3.12 -IB "$D/observed/usage.py" "$INPUTS/live" "$INPUTS/results.json" > "$INPUTS/usage.json"
python3.12 -IB "$R/audit.py" "$INPUTS"
"$INPUTS/py/bin/python" -IB "$R/check_messages.py"
```

对照组使用[前一版还原补丁](previous.patch)中的三个诊断文件。将当前采样版另复制一份到仓库外，作为 `CONTROL`。保留相同的题目、依赖与调用脚本。以下命令用主实验的目录创建独立的纠错记录。

```sh
export CONTROL="$(mktemp -d /tmp/mindmem-before.XXXXXXXX)"
while read -r hash name; do
  mkdir -p "$CONTROL/$(dirname "$name")"
  cp "$name" "$CONTROL/$name"
done < "$INPUTS/live/versions"
cp package.json "$CONTROL/"
cp "$R/probe.ts" "$R/previous.patch" "$CONTROL/$R/"
ln -s "$PWD/node_modules" "$CONTROL/node_modules"
(cd "$CONTROL" && git apply --include='src/investigation.ts' --include='plugins/mindmem/runner/*.py' "$R/previous.patch")
bash "$R/probe.sh" check
MINDMEM_REPAIR_LIVE=yes bash "$R/probe.sh" sample > "$INPUTS/sampled.jsonl"
bash "$R/probe.sh" verify > "$INPUTS/probe-results.jsonl"
python3.12 -IB "$R/probe-audit.py" "$INPUTS/probe-results.jsonl"
```
