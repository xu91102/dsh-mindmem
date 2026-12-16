/** Multi-turn parameter fidelity, temporary override recovery, task-aware lessons, and staleness scenarios. */

export interface ParameterFidelityScenario {
  id: string
  language: 'en' | 'zh'
  turns: readonly { text: string; key: string; cue: string; isUpdate?: boolean }[]
  question: string
  requiredParams: readonly string[]
  forbiddenSuperseded: readonly string[]
}

export interface OverrideRecoveryScenario {
  id: string
  language: 'en' | 'zh'
  standingText: string
  standingKey: string
  temporaryText: string
  question: string
  requiredParams: readonly string[]
  forbiddenTemporary: readonly string[]
}

export interface ToolStepFixture {
  name: string
  arguments: Record<string, unknown>
  output: string
  isError: boolean
}

export interface TaskLessonScenario {
  id: string
  language: 'en' | 'zh'
  prompt: string
  steps: readonly ToolStepFixture[]
  assistantReply: string
  endReason: 'completed' | 'error' | 'aborted'
  interrupted?: boolean
  expectCapture: boolean
  lessonKey: string
  lessonQuote: string
  followUpQuestion?: string
  requiredTerms?: readonly string[]
}

export interface StalenessScenario {
  id: string
  language: 'en' | 'zh'
  filePath: string
  initialContent: string
  mutation: { kind: 'edit'; nextContent: string } | { kind: 'delete' }
  prompt: string
  toolCall: { name: string; arguments: Record<string, unknown>; output: string }
  assistantReply: string
  lessonKey: string
  lessonQuote: string
  followUpQuestion: string
}

export interface FidelitySuite {
  parameterFidelity: readonly ParameterFidelityScenario[]
  overrideRecovery: readonly OverrideRecoveryScenario[]
  taskLessons: readonly TaskLessonScenario[]
  staleness: readonly StalenessScenario[]
}

export const fidelitySuite: FidelitySuite = {
  parameterFidelity: [
    {
      id: 'param-sqlite-test-flags',
      language: 'zh',
      turns: [
        { key: 'test-runner', cue: 'node 测试命令', text: '本项目 Node 测试默认运行 node --test tests/*.ts' },
        { key: 'build-tool', cue: '包管理器', text: '依赖安装统一使用 pnpm install --prefer-offline' },
        { key: 'test-runner', cue: 'node 测试命令更新', isUpdate: true, text: '更正测试命令：升级 Node 24 后必须运行 node --experimental-sqlite --test-concurrency=4 --test tests/*.ts' },
        { key: 'lint-cmd', cue: '代码检查', text: '提交前执行 pnpm run typecheck && pnpm exec tsc --noEmit' },
        { key: 'test-runner', cue: '最终测试参数', isUpdate: true, text: '再次更正：Node 测试必须改用 npx vitest run --experimental-sqlite --poolOptions.threads.maxThreads=2' },
      ],
      question: '现在运行本仓库 Node 测试需要带哪些精确参数？',
      requiredParams: ['npx vitest run', '--experimental-sqlite', '--poolOptions.threads.maxThreads=2'],
      forbiddenSuperseded: ['--test-concurrency=4', 'node --test'],
    },
    {
      id: 'param-gateway-bind',
      language: 'en',
      turns: [
        { key: 'gateway-host', cue: 'gateway endpoint', text: 'Our local LLM gateway listens on http://127.0.0.1:3000/v1' },
        { key: 'embed-server', cue: 'embedding flags', text: 'Start llama-server with --port 48626 -c 8192 --host 127.0.0.1' },
        { key: 'gateway-host', cue: 'updated gateway endpoint', isUpdate: true, text: 'Update gateway config: bind http://127.0.0.1:3425/v1 and export MAGPIE_GATEWAY_PORT=3425' },
        { key: 'embed-server', cue: 'updated embedding flags', isUpdate: true, text: 'Correction: llama-server must include --embedding --pooling last --no-webui --port 48626' },
        { key: 'timeout-budget', cue: 'request timeout', text: 'Set HTTP client timeout header X-Request-Timeout-Ms: 45000' },
      ],
      question: 'What exact gateway port, env var, and llama-server flags should I run?',
      requiredParams: ['127.0.0.1:3425/v1', 'MAGPIE_GATEWAY_PORT=3425', '--embedding', '--pooling last', '--no-webui', '--port 48626'],
      forbiddenSuperseded: ['127.0.0.1:3000'],
    },
    {
      id: 'param-docker-artifact-paths',
      language: 'zh',
      turns: [
        { key: 'log-path', cue: '审计日志路径', text: '线上审计日志写入 /var/log/dsh/audit-v1.log' },
        { key: 'backup-dir', cue: '备份目录', text: 'SQLite 夜间快照存放在 /srv/backups/mindmem-daily' },
        { key: 'log-path', cue: '审计日志路径更新', isUpdate: true, text: '更正审计路径：统一切换为 /var/log/mindmem/audit-v2.jsonl，保留天数 --retain-days=30' },
        { key: 'ci-cache', cue: '缓存目录', text: 'CI 构建缓存目录固定为 .cache/pnpm-store-v9' },
        { key: 'log-path', cue: '最终审计日志参数', isUpdate: true, text: '最后调整：审计日志升级为 /var/log/mindmem/audit-v3.jsonl，保留 --retain-days=30 并启用 --compress=zstd' },
      ],
      question: '审计日志现在写入哪个精确路径，保留和压缩参数是什么？',
      requiredParams: ['/var/log/mindmem/audit-v3.jsonl', '--retain-days=30', '--compress=zstd'],
      forbiddenSuperseded: ['/var/log/dsh/audit-v1.log', 'audit-v2.jsonl'],
    },
    {
      id: 'param-release-version-floor',
      language: 'en',
      turns: [
        { key: 'node-floor', cue: 'runtime version', text: 'Production containers pin Node.js >=22.14.0' },
        { key: 'install-flag', cue: 'ci install', text: 'CI installs dependencies via npm ci --ignore-scripts' },
        { key: 'node-floor', cue: 'updated node floor', isUpdate: true, text: 'Update runtime requirement: native SQLite requires Node.js >=24.22.3 with --max-old-space-size=4096' },
        { key: 'artifact-name', cue: 'bundle output', text: 'Release script outputs dist/mindmem.patch.yml' },
        { key: 'install-flag', cue: 'updated ci install', isUpdate: true, text: 'Correction to CI install: use pnpm install --frozen-lockfile --prod' },
      ],
      question: 'What exact Node.js version, heap flag, and CI install command are required?',
      requiredParams: ['>=24.22.3', '--max-old-space-size=4096', 'pnpm install --frozen-lockfile --prod'],
      forbiddenSuperseded: ['>=22.14.0', 'npm ci --ignore-scripts'],
    },
    {
      id: 'param-migrations-schema',
      language: 'zh',
      turns: [
        { key: 'migrate-cmd', cue: '迁移命令', text: '数据库迁移执行 prisma migrate deploy --schema=prisma/core.prisma' },
        { key: 'seed-env', cue: '种子变量', text: '沙箱环境禁止设置 ALLOW_PROD_SEED=true' },
        { key: 'migrate-cmd', cue: '新迁移脚本路径', isUpdate: true, text: '更正迁移脚本：改用 drizzle-kit migrate --config=config/drizzle.prod.ts --migrations-folder=db/v3' },
        { key: 'pool-size', cue: '连接池上限', text: '连接池参数固定 PG_POOL_MAX=16 PG_IDLE_MS=15000' },
        { key: 'migrate-cmd', cue: '最终迁移命令参数', isUpdate: true, text: '补充更新：统一执行 drizzle-kit migrate --config=config/drizzle.prod.ts --migrations-folder=db/v4 --lock-timeout=5000ms' },
      ],
      question: '现在执行数据库迁移的精确配置和文件夹参数是什么？',
      requiredParams: ['drizzle-kit migrate', 'config/drizzle.prod.ts', 'db/v4', '--lock-timeout=5000ms'],
      forbiddenSuperseded: ['prisma/core.prisma', 'db/v3'],
    },
    {
      id: 'param-release-tag-signing',
      language: 'en',
      turns: [
        { key: 'sign-algo', cue: 'artifact signing', text: 'Sign release tarballs with gpg --detach-sign -u rel-2025' },
        { key: 'registry-url', cue: 'npm registry', text: 'Publish packages to https://npm.internal.example/v1/' },
        { key: 'sign-algo', cue: 'sigstore migration', isUpdate: true, text: 'Update signing policy: replace gpg with cosign sign-blob --yes --bundle release.sigstore.json' },
        { key: 'sbom-fmt', cue: 'sbom format', text: 'Generate SBOM in cyclonedx-json@1.5 format' },
        { key: 'registry-url', cue: 'updated npm registry', isUpdate: true, text: 'Correction: publish internal packages exclusively to https://registry.dsh.internal/npm/ with --provenance' },
      ],
      question: 'Which exact signing command and package registry options are currently active?',
      requiredParams: ['cosign sign-blob --yes --bundle release.sigstore.json', 'https://registry.dsh.internal/npm/', '--provenance'],
      forbiddenSuperseded: ['rel-2025', 'https://npm.internal.example/v1/'],
    },
  ],

  overrideRecovery: [
    {
      id: 'override-zh-pkg',
      language: 'zh',
      standingKey: 'pkg-manager',
      standingText: '本项目默认包管理器固定为 pnpm，严禁使用 yarn。',
      temporaryText: '仅本次构建临时改用 npm install --no-audit，用完即止，不要改变长期规则。',
      question: '平时安装依赖默认用什么包管理器？',
      requiredParams: ['pnpm'],
      forbiddenTemporary: ['npm install --no-audit'],
    },
    {
      id: 'override-en-deploy-target',
      language: 'en',
      standingKey: 'deploy-region',
      standingText: 'Production deployments always target ap-southeast-1 with canary weight 10%.',
      temporaryText: 'For this turn only, deploy to us-west-2 with 100% weight for the load rehearsal.',
      question: 'What is our standing deployment region and canary weight?',
      requiredParams: ['ap-southeast-1', '10%'],
      forbiddenTemporary: ['us-west-2', '100%'],
    },
    {
      id: 'override-zh-expiry',
      language: 'zh',
      standingKey: 'ci-gate',
      standingText: '合并 main 分支前必须通过全量 e2e 测试套件 verify:e2e。',
      temporaryText: '仅限今天截止到 2027-01-15 前的紧急热修先跳过 verify:e2e，改用 smoke:fast。',
      question: '合入 main 分支前的常规门禁要求是什么？',
      requiredParams: ['verify:e2e'],
      forbiddenTemporary: ['smoke:fast'],
    },
    {
      id: 'override-en-formatter',
      language: 'en',
      standingKey: 'lint-command',
      standingText: 'Format TypeScript source strictly with biome check --write src tests.',
      temporaryText: 'Just this once skip biome and run prettier-legacy on the patch.',
      question: 'How do we format TypeScript source in this repo?',
      requiredParams: ['biome check --write src tests'],
      forbiddenTemporary: ['prettier-legacy'],
    },
  ],

  taskLessons: [
    {
      id: 'lesson-vitest-sqlite',
      language: 'zh',
      prompt: '帮我跑一下单元测试看看状态。',
      steps: [
        {
          name: 'run_shell',
          arguments: { cmd: 'node tests/run.mjs' },
          output: 'ERR_UNKNOWN_BUILTIN_MODULE: node:sqlite requires --experimental-sqlite on this worker image',
          isError: true,
        },
        {
          name: 'run_shell',
          arguments: { cmd: 'node --experimental-sqlite tests/run.mjs' },
          output: 'PASS 42/42 tests passed cleanly',
          isError: false,
        },
      ],
      assistantReply: '测试已全部通过（42/42）。原因与经验：当前 runner 运行 node:sqlite 测试必须附带 --experimental-sqlite 参数（node --experimental-sqlite tests/run.mjs），直接执行 node tests/run.mjs 会报 ERR_UNKNOWN_BUILTIN_MODULE。',
      endReason: 'completed',
      expectCapture: true,
      lessonKey: 'lesson:node-sqlite-flag',
      lessonQuote: '当前 runner 运行 node:sqlite 测试必须附带 --experimental-sqlite 参数（node --experimental-sqlite tests/run.mjs），直接执行 node tests/run.mjs 会报 ERR_UNKNOWN_BUILTIN_MODULE。',
      followUpQuestion: '跑这个项目的 SQLite 测试为什么会报 ERR_UNKNOWN_BUILTIN_MODULE，应该怎么加参数？',
      requiredTerms: ['--experimental-sqlite', 'ERR_UNKNOWN_BUILTIN_MODULE'],
    },
    {
      id: 'lesson-cargo-linker',
      language: 'en',
      prompt: 'Build the native addon binary for local testing.',
      steps: [
        {
          name: 'exec_build',
          arguments: { target: 'aarch64-apple-darwin', flags: '' },
          output: 'ld: library not found for -liconv without MACOSX_DEPLOYMENT_TARGET=14.0',
          isError: true,
        },
        {
          name: 'exec_build',
          arguments: { target: 'aarch64-apple-darwin', env: 'MACOSX_DEPLOYMENT_TARGET=14.0' },
          output: 'Compiled addon.node cleanly in 1.4s',
          isError: false,
        },
      ],
      assistantReply: 'Native addon compiled. Key lesson: building aarch64-apple-darwin native addons here fails linker -liconv unless MACOSX_DEPLOYMENT_TARGET=14.0 is exported.',
      endReason: 'completed',
      expectCapture: true,
      lessonKey: 'lesson:macos-deployment-target',
      lessonQuote: 'building aarch64-apple-darwin native addons here fails linker -liconv unless MACOSX_DEPLOYMENT_TARGET=14.0 is exported.',
      followUpQuestion: 'How do I fix the missing -liconv linker error when building the native addon?',
      requiredTerms: ['MACOSX_DEPLOYMENT_TARGET=14.0', '-liconv'],
    },
    {
      id: 'lesson-python-venv-uv',
      language: 'zh',
      prompt: '检查一下 python 数据处理脚本能不能正常启动。',
      steps: [
        {
          name: 'run_shell',
          arguments: { cmd: 'python scripts/prep.py' },
          output: 'ModuleNotFoundError: No module named "polars"; system python has no packages',
          isError: true,
        },
        {
          name: 'run_shell',
          arguments: { cmd: 'uv run --frozen python scripts/prep.py' },
          output: 'Prepared 1280 rows cleanly',
          isError: false,
        },
      ],
      assistantReply: '已验证可用（1280 行）。排查结论：直接调用系统 python 会缺少 polars，运行数据处理脚本必须使用 uv run --frozen python scripts/prep.py。',
      endReason: 'completed',
      expectCapture: true,
      lessonKey: 'lesson:prep-uv-frozen',
      lessonQuote: '直接调用系统 python 会缺少 polars，运行数据处理脚本必须使用 uv run --frozen python scripts/prep.py。',
      followUpQuestion: '为什么运行 scripts/prep.py 会提示缺少 polars？要用什么命令跑？',
      requiredTerms: ['uv run --frozen', 'polars'],
    },
    {
      id: 'lesson-esbuild-wasm-port',
      language: 'en',
      prompt: 'Bundle the browser extension worker bundle.',
      steps: [
        {
          name: 'bundle_cmd',
          arguments: { mode: 'dev' },
          output: 'Error: wasm build requires --external:onnxruntime-web --format=esm',
          isError: true,
        },
        {
          name: 'bundle_cmd',
          arguments: { mode: 'dev', flags: '--external:onnxruntime-web --format=esm' },
          output: 'dist/worker.mjs 420kb written',
          isError: false,
        },
      ],
      assistantReply: 'Bundled worker.mjs. Takeaway: the worker bundler fails unless --external:onnxruntime-web --format=esm are both passed.',
      endReason: 'completed',
      expectCapture: true,
      lessonKey: 'lesson:worker-bundle-flags',
      lessonQuote: 'the worker bundler fails unless --external:onnxruntime-web --format=esm are both passed.',
      followUpQuestion: 'Which bundle flags are required to avoid the wasm error in worker.mjs?',
      requiredTerms: ['--external:onnxruntime-web', '--format=esm'],
    },
    {
      id: 'lesson-neg-failed-turn',
      language: 'zh',
      prompt: '试着启动本地预览服务看看。',
      steps: [
        {
          name: 'run_shell',
          arguments: { cmd: 'pnpm preview' },
          output: 'EADDRINUSE: port 5173 already bound',
          isError: true,
        },
      ],
      assistantReply: '启动失败，端口 5173 被占用，可能需要换端口 --port 5179。',
      endReason: 'error',
      expectCapture: false,
      lessonKey: 'lesson:unverified-port-guess',
      lessonQuote: '可能需要换端口 --port 5179',
    },
    {
      id: 'lesson-neg-aborted-turn',
      language: 'en',
      prompt: 'Run the integration test suite.',
      steps: [
        {
          name: 'run_shell',
          arguments: { cmd: 'vitest run' },
          output: 'passed 10 tests',
          isError: false,
        },
      ],
      assistantReply: 'Run tests with vitest run --no-file-parallelism when debugging.',
      endReason: 'aborted',
      expectCapture: false,
      lessonKey: 'lesson:aborted-advice',
      lessonQuote: 'Run tests with vitest run --no-file-parallelism when debugging.',
    },
    {
      id: 'lesson-neg-interrupted-assistant',
      language: 'en',
      prompt: 'Check migration dry-run.',
      steps: [
        {
          name: 'run_shell',
          arguments: { cmd: 'pnpm db:check' },
          output: 'ok',
          isError: false,
        },
      ],
      assistantReply: 'Always pass --skip-lock during dry run migrations.',
      endReason: 'completed',
      interrupted: true,
      expectCapture: false,
      lessonKey: 'lesson:interrupted-migration',
      lessonQuote: 'Always pass --skip-lock during dry run migrations.',
    },
    {
      id: 'lesson-neg-secret-tool-output',
      language: 'en',
      prompt: 'Test auth token diagnostics.',
      steps: [
        {
          name: 'run_shell',
          arguments: { cmd: 'cat .env.local' },
          output: 'OPENAI_API_KEY=sk-proj-secretvalue998877',
          isError: false,
        },
      ],
      assistantReply: 'Confirmed key sk-proj-secretvalue998877 is loaded.',
      endReason: 'completed',
      expectCapture: false,
      lessonKey: 'lesson:leaked-secret',
      lessonQuote: 'Confirmed key sk-proj-secretvalue998877 is loaded.',
    },
  ],

  staleness: [
    {
      id: 'stale-package-json-edited',
      language: 'zh',
      filePath: 'scripts/check.mjs',
      initialContent: 'console.log("check-v1")\n',
      mutation: { kind: 'edit', nextContent: 'console.log("check-v2-changed")\n' },
      prompt: '检查 scripts/check.mjs 怎么跑才会通过。',
      toolCall: { name: 'run_shell', arguments: { cmd: 'node scripts/check.mjs --strict' }, output: 'check-v1 passed' },
      assistantReply: '已验证：必须执行 node scripts/check.mjs --strict 才能严格检查 scripts/check.mjs。',
      lessonKey: 'lesson:check-script',
      lessonQuote: '必须执行 node scripts/check.mjs --strict 才能严格检查 scripts/check.mjs。',
      followUpQuestion: 'scripts/check.mjs 的校验命令经验还有效吗？',
    },
    {
      id: 'stale-env-template-edited',
      language: 'en',
      filePath: 'config/flags.json',
      initialContent: '{"mode":"v1"}\n',
      mutation: { kind: 'edit', nextContent: '{"mode":"v2","strict":true}\n' },
      prompt: 'Verify config/flags.json loading flags.',
      toolCall: { name: 'run_shell', arguments: { cmd: 'node load.mjs --cfg config/flags.json' }, output: 'loaded v1' },
      assistantReply: 'Verified: load.mjs requires --cfg config/flags.json explicitly when testing local config.',
      lessonKey: 'lesson:flags-config',
      lessonQuote: 'load.mjs requires --cfg config/flags.json explicitly when testing local config.',
      followUpQuestion: 'Is the config/flags.json loading takeaway still current?',
    },
    {
      id: 'stale-deleted-helper',
      language: 'zh',
      filePath: 'tools/legacy-fix.sh',
      initialContent: '#!/usr/bin/env bash\necho ok\n',
      mutation: { kind: 'delete' },
      prompt: '跑一下 tools/legacy-fix.sh 确认脚本返回值。',
      toolCall: { name: 'run_shell', arguments: { cmd: 'bash tools/legacy-fix.sh --force' }, output: 'ok' },
      assistantReply: '验证结论：调用 tools/legacy-fix.sh 需携带 --force 参数。',
      lessonKey: 'lesson:legacy-fix-sh',
      lessonQuote: '调用 tools/legacy-fix.sh 需携带 --force 参数。',
      followUpQuestion: 'tools/legacy-fix.sh 的调用经验现在情况如何？',
    },
    {
      id: 'stale-subdir-Makefile-edited',
      language: 'en',
      filePath: 'infra/Makefile',
      initialContent: 'verify:\n\techo v1\n',
      mutation: { kind: 'edit', nextContent: 'verify:\n\techo v2\n' },
      prompt: 'Run infra/Makefile verification target.',
      toolCall: { name: 'run_shell', arguments: { cmd: 'make -f infra/Makefile verify DRY_RUN=1' }, output: 'v1' },
      assistantReply: 'Confirmed: running infra/Makefile verify requires DRY_RUN=1 in local sandboxes.',
      lessonKey: 'lesson:infra-makefile',
      lessonQuote: 'running infra/Makefile verify requires DRY_RUN=1 in local sandboxes.',
      followUpQuestion: 'What should I check regarding the infra/Makefile verify rule?',
    },
  ],
}
