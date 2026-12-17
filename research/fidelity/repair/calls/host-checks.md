# 宿主与模型接入复核

这些检查使用独立临时目录和合成样例，不计入[开源项目对比](README.md)。环境为 macOS、Node 24.22.3、CPython 3.12.13。测试用工作区和客户端配置与日常账户分开。

## DSH

- 用构建后的 `mindmem.repair.patch.yml` 和真实 DSH CLI 启动新进程。通过测试适配器把两个检查工具暴露给真实 WorkBuddy DeepSeek V4.1 Flash。只允许调用 `mindmem_inspect` 和 `mindmem_check`。样例中 `clamp` 把数字零当成未指定上限。首轮检查通过，下一进程看到了历史补丁，重新检查通过。读取 SQLite 得到一条修复经验和一次通过的复用记录。调整回归要求后，布尔值 `False` 表示不限制，数值 `0` 仍是上限。模型改用两个身份比较，通过新的回归。新旧检查记录分开，工作区原文件未改变。
- 先前用 JSON 模拟工具选择时，模型有一次仅观察原版就声称通过。数据库没有记录虚假成功。补上结束前的单次缺失回执提醒后，两次 JSON 复测都报告未验证，模型仍没有主动调用检查器。上段使用原生工具调用接口。提醒不能强制模型遵循，可信判断须读取工具回执。
- 真实模型曾用三行和一行写出相同文件，造成重复记录。现在用实际受检文件摘要识别相同结果。相同文件、检查设置和任务下的不同写法，以及一段过长的解释由离线 CLI 测试覆盖。
- 另用普通 DSH 配置，在九个独立进程中只将选择请求交给真实模型，主回答固定。中文问句形式的长期交接约定被保留，英语提问召回原话。一次性替换未覆盖历史，后续长期修订使用原键。撤销产生手动删除建议，随后仍可查到记录。明确拒存且禁用读取的消息没有触发选择请求。

## Claude Code 和 Codex

Claude Code 2.1.332 和 Codex CLI 0.178.0 使用实际插件，在临时主目录里运行。Codex 安装或更新后须在客户端审核钩子。主回复服务和两次文件变更由测试程序控制。记忆筛选和失败诊断使用真实 WorkBuddy DeepSeek V4.1 Flash。每端各有一次提交筛选和两次结束诊断。检查器拒绝第一份修改，要求一次纠正。第二次诊断同时收到首个失败编辑和原始失败观测。复核两端各自的 SQLite，均保留项目约定、失败和通过记录。经过一次 Claude Code 本地测试代理超时后另外复测。此检查不证明两个客户端的主模型能独立写出正确补丁。

## 本地回归入口

在仓库根目录安装依赖。使用绝对路径指定可信的 Python 环境和 DSH CLI 入口。常规离线测试使用固定模型回复，不需要网关。未配置 Python 或在非 macOS 上运行时，会跳过部分集成检查。

```sh
export MINDMEM_TEST_PYTHON=/absolute/venv/bin/python
npm run typecheck
npm test -- --maxWorkers=2 --testTimeout=30000
npm run build
npm run smoke -- /absolute/path/to/dsh/lib/bin.js
D=research/fidelity/repair
"$MINDMEM_TEST_PYTHON" -IB "$D/path/test_path.py"
"$MINDMEM_TEST_PYTHON" -IB "$D/context/test_evidence.py"
"$MINDMEM_TEST_PYTHON" -IB "$D/recovery/test_worker.py"
```

本次共通过 652 个 Vitest 用例、16 个 Python 回归测试和 12 个脚本化 DSH CLI 进程检查。详见 [DSH 测试入口](../../../../scripts/smoke.mjs)、[原生钩子回归](../../../../tests/clients.spec.ts)和[检查器用例](../../../../tests/checker.spec.ts)。
