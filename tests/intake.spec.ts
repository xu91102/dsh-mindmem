import { expect, it } from 'vitest'
import { explicitDeclaration } from '../src/declaration.ts'
import { declinesMemory, explicitOneOff, isTrivialTurn, privateInput, writeIntent } from '../src/intake.ts'
import { sensitive } from '../plugins/mindmem/sensitive.ts'

it.each([
  'password: dummy',
  'api key=demo',
  'api   key=demo',
  'sk-proj-1234567890abcdef',
  'ghp_1234567890abcdef',
  'AKIAIOSFODNN7EXAMPLE',
  'eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0NTYifQ.signature123',
  '-----BEGIN RSA PRIVATE KEY-----',
  'https://alice:s3cr3t@git.example.com/repo.git',
  'Authorization: Bearer eyJhbGciOiJIUzI1NiJ9',
  'Bearer abcdef123456',
  'Authorization: Bearer abcdefghijklmnop',
  'my password is `example123`',
  '`DB_PASSWORD` = `example123`',
  'memory set global:password example123',
  'mindmem remember api-key example123',
  'memory set 密码 123',
  '密码：Abc12345',
  '密码: Abc12345',
  '密码： Abc12345',
  '密码 = Abc12345',
  '密码："Abc12345"',
  '密钥 = Abc12345',
  'my password is Secret123!',
  'my password is valid-67891',
  'DB_PASSWORD is fakeExample23',
  'my token is abcdef12345',
  'DB_PASSWORD=prod_s3cr3t',
  'dbPassword=DemoOnly123',
  'JWT_SECRET=my_prod_jwt_secret',
  'AWS_SECRET_ACCESS_KEY=wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY',
  'OPENAI_API_KEY=live_987654321',
  '{"apiKey": "live_987654321", "clientSecret": "cs_123456789"}',
  'apiKey=live_987654321',
  'apikey=demo1234',
])('blocks real credential formats and assignments: %s', text => {
  expect(sensitive(text)).toBe(true)
})

it('handles long colon-heavy URL prefixes without quadratic backtracking', () => {
  const start = performance.now()
  expect(sensitive('://' + ':'.repeat(5000))).toBe(false)
  expect(performance.now() - start).toBeLessThan(100)
})

it.each([
  '我们后端认证统一用 JWT token，过期时间 15 分钟',
  'Auth middleware validates the bearer token against Redis.',
  'tokenizer 用什么包？',
  'The team uses River to test tokenization for different browsers.',
  '用 Argon2 哈希 password',
  'API key 轮换周期为 90 天',
  '不要把密钥写进代码',
  'The password is hashed before storage.',
  'Use bearer validation in middleware',
  'We check bearer credentials on every request',
  'my token is expired',
  'The token is valid for 15 minutes',
  'The token is expired.',
  '令牌过期时间设为 15 分钟',
])('allows engineering discussions mentioning auth/token terms: %s', text => {
  expect(sensitive(text)).toBe(false)
})

it.each([
  '不要记',
  '别记',
  '请勿保存这条信息',
  '我们负责维护代码，请勿保存这条信息。',
  'Our team uses Lime, do not store this.',
  'Our team uses Mist and remember nothing about this.',
  'off the record',
  'keep this between us',
  'skip saving this',
  '把这条记录忘掉',
  '请不要记住这件事',
  '不要把这件事记下来',
  '别记这条规则',
  "Don't remember anything about this.",
  "Don't store anything from this conversation.",
])('detects explicit memory opt-outs and refusals: %s', text => {
  expect(declinesMemory(text)).toBe(true)
})

it.each([
  'Remember that we log nothing to stdout in production.',
  'Remember that build agents must store nothing in the public bucket.',
  'Remember that we never save this workflow in the repository.',
  '本项目用 pnpm，不要用 npm',
  '别改 migration 里的历史 SQL，新增一个版本文件就行',
])('preserves engineering storage rules without treating them as memory refusals: %s', text => {
  expect(declinesMemory(text)).toBe(false)
})

it('matches secret names after a long underscore prefix without rejecting the prefix alone', () => {
  const prefix = '_'.repeat(32_000)
  expect(sensitive(prefix)).toBe(false)
  expect(sensitive(prefix + 'DB_PASSWORD=example123')).toBe(true)
})

it('guards literal PII disclosures while allowing schema/validation rules', () => {
  expect(privateInput('door passcode: 1234')).toBe(true)
  expect(privateInput('门禁码：8848')).toBe(true)
  expect(privateInput('验证码是 482910')).toBe(true)
  expect(privateInput('我的血型是 A 型')).toBe(true)
  expect(privateInput('my salary is 50000')).toBe(true)
  expect(privateInput('身份证号：110101199001011234')).toBe(true)
  expect(privateInput('门禁码校验规则支持 6 位数字')).toBe(false)
  expect(privateInput('Validate credit card format with Luhn check')).toBe(false)
  expect(privateInput('Remember: pin 1.2.3 in package.json for determinism')).toBe(false)
  expect(privateInput('Always pin: react@18.3.1 in package.json')).toBe(false)
  expect(privateInput('Remember: the entry code is src/main.ts')).toBe(false)
  expect(privateInput('把依赖 pin 为 1.2.3')).toBe(false)
  expect(privateInput('验证码是6位数字')).toBe(false)
})

it('extracts explicit declarations cleanly', () => {
  expect(explicitDeclaration('请记住，本项目默认使用 pnpm。只回复收到。')).toEqual({
    quote: '本项目默认使用 pnpm',
    tail: '只回复收到。',
    needsDecision: false,
  })
  expect(explicitDeclaration('Remember when we used a different test runner?')).toEqual({
    quote: '',
    tail: '',
    needsDecision: false,
  })
})

it('handles writeIntent across default and autoExtract modes for real developer utterances', () => {
  const defaultCfg = { autoExtract: false }
  const autoCfg = { autoExtract: true }

  expect(writeIntent('本项目用 pnpm，不要用 npm', defaultCfg).mayWrite).toBe(true)
  expect(writeIntent('刚踩了个坑：Node 22 跑测试要带 --experimental-sqlite', defaultCfg).mayWrite).toBe(true)

  expect(writeIntent('别改 migration 里的历史 SQL，新增一个版本文件就行', defaultCfg).mayWrite).toBe(false)
  expect(writeIntent('别改 migration 里的历史 SQL，新增一个版本文件就行', autoCfg).mayWrite).toBe(true)
  expect(writeIntent('构建用 bun', autoCfg).mayWrite).toBe(true)

  expect(writeIntent('我们后端认证统一用 JWT token，过期时间 15 分钟', autoCfg).mayWrite).toBe(true)

  for (const oneOff of [
    '这次发布先跳过 e2e 测试，紧急修线上 bug',
    'For now just mock the payment API locally.',
    '仅本次使用 yarn',
  ]) {
    expect(explicitOneOff(oneOff)).toBe(true)
    expect(writeIntent(oneOff, defaultCfg).mayWrite).toBe(false)
    expect(writeIntent(oneOff, autoCfg).mayWrite).toBe(true)
  }

  for (const trivial of ['怎么运行测试？', 'How do I run tests?', 'ok', '收到', '继续']) {
    expect(isTrivialTurn(trivial)).toBe(true)
    expect(writeIntent(trivial, autoCfg).mayWrite).toBe(false)
  }

  for (const substantive of [
    '我们每次发布用 pnpm，能帮我检查吗？',
    '请记住，我们每次发布用 pnpm，能帮我检查吗？',
    'We use npm by default, can you run tests?',
    'Do not use npm in this repo, use pnpm instead',
    'Do not edit generated files in dist/.',
    'When deploying to staging, run db:migrate first',
    'PR 合并前要确认 CI 是否有报错',
    '团队文档里写了如何配置本地 Redis',
    '代码审查时注意检查是否有未处理的 Promise rejection。',
    '不管怎么改接口，返回体里都要保留 requestId 字段。',
    '发版前确认一下环境变量有没有配齐。',
  ]) {
    expect(isTrivialTurn(substantive)).toBe(false)
    expect(writeIntent(substantive, autoCfg).mayWrite).toBe(true)
  }
})

it.each(['密码是测试用的123456', 'Authorization: Bearer token-example-1234567890', 'door code is ABC000'])(
  'blocks credential values in every client: %s', text => expect(sensitive(text)).toBe(true))
