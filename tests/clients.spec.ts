import { it, expect, onTestFinished } from 'vitest'
import { DatabaseSync } from 'node:sqlite'
import { createServer } from 'node:http'
import { execFile } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'

it.skipIf(process.platform !== 'darwin' || !process.env.MINDMEM_TEST_PYTHON).each([
  ['claude', 'remember'], ['codex', 'remember'], ['claude', 'outage'], ['codex', 'skip'],
])(
  'learns a checked repair and an exact convention in the installed %s hook interface, first decision %s', async (host, first) => {
    const home = realpathSync.native(mkdtempSync(join(tmpdir(), 'client-')))
    const cwd = join(home, 'project')
    const file = join(cwd, 'case.py')
    mkdirSync(cwd)
    const baseline = 'def parse(x):\n    if x:\n        return x.strip()\n    return None\n'
    writeFileSync(file, baseline)
    const sent: string[] = []
    let interrupt = false
    let disableLink: (() => void) | undefined
    const server = createServer(async (request, response) => {
      let text = ''
      for await (const chunk of request) text += chunk
      sent.push(text)
      const { messages } = JSON.parse(text)
      const payload = JSON.parse(messages[1].content)
      if (payload.outcome === 'regression' && first === 'outage') {
        response.end('incomplete')
        return
      }
      if (payload.cases) disableLink?.()
      if (payload.cases && interrupt) {
        response.end('incomplete')
        return
      }
      const answer = payload.cases ? { event: payload.target?.events[0].event, condition: 'Nullable text', counterexample: 'Empty string', verify: 'Pass null and blank',
        passed: payload.cases.find((x: { passed: boolean }) => x.passed).id, failed: payload.cases.find((x: { passed: boolean }) => !x.passed)?.id }
        : payload.outcome === 'regression' && first === 'skip' ? { decision: 'skip' }
        : payload.outcome && payload.originalLines?.[1]?.[1] !== '    if x:' ? { decision: 'skip' }
        : payload.outcome ? { decision: 'remember',
          correction: { event: host === 'codex' ? 9999 : 1, change: 'Keep the observed text case.' },
          earlier: { decision: 'remember', wrongAssumption: 'Premature guard', appliesWhen: 'Blank input is valid.', verify: 'Try empty text.' },
          wrongAssumption: 'Blank text is absent.', appliesWhen: 'Only null is missing.', verify: 'Check blank input.' }
        : { selected: payload.notes.map((row: { key: string }) => row.key), repair: true,
          remember: { key: 'test', quote: 'Run pnpm test', scope: 'durable' } }
      response.end(JSON.stringify({ choices: [{ finish_reason: 'stop', message: { content: JSON.stringify(answer) } }] }))
    })
    onTestFinished(() => { server.close(); rmSync(home, { recursive: true, force: true }) })
    await new Promise<void>(done => server.listen(0, '127.0.0.1', done))
    const profile = join(home, 'profile.json')
    const port = (server.address() as { port: number }).port
    const service = host === 'codex' && first === 'remember' ? { endpoint: `http://127.0.0.1:${port}/v1` } : { port }
    writeFileSync(profile, JSON.stringify({ root: cwd, file: 'case.py', line: 2, python: process.env.MINDMEM_TEST_PYTHON,
      test: "from case import parse\nassert parse('') == ''\nassert parse(None) is None", model: 'fixture',
      ...service }), { mode: 0o600 })
    const hook = (prompt?: string, retry = false, session = 's', configured = true) => new Promise<Record<string, unknown>>((ok, fail) => {
      const p = execFile(process.execPath, [resolve('plugins/mindmem/hook.ts'), host], {
        cwd, env: { HOME: home, USERPROFILE: home, MINDMEM_AGENT_PROFILE: configured ? profile : undefined, PATH: process.env.PATH },
      }, (error, stdout) => error ? fail(error) : ok(JSON.parse(stdout)))
      p.stdin!.end(JSON.stringify({ cwd, session_id: session, prompt, hook_event_name: prompt ? 'UserPromptSubmit' : 'Stop',
        last_assistant_message: prompt ? undefined : 'Applied', stop_hook_active: retry }))
    })
    if (first === 'remember') {
      const original = readFileSync(profile, 'utf8')
      const { port, model, endpoint, ...withoutModel } = JSON.parse(original)
      for (const mode of ['disabled', 'missing', 'no model']) {
        await hook('Fix blank inputs. Run pnpm test')
        const count = sent.length
        if (mode === 'missing') rmSync(profile)
        if (mode === 'no model') writeFileSync(profile, JSON.stringify(withoutModel))
        expect(await hook('不要记住这条信息', false, 's', mode !== 'disabled')).toEqual({})
        writeFileSync(profile, original, { mode: 0o600 })
        writeFileSync(file, baseline.replace('if x:', 'if x is not None:'))
        expect(await hook()).toEqual({})
        expect(sent, mode).toHaveLength(count)
        expect((await hook('mindmem list')).reason).not.toContain('pnpm')
        writeFileSync(file, baseline)
      }
      await hook('Fix blank inputs. Run pnpm test')
      writeFileSync(profile, JSON.stringify({ ...JSON.parse(original), archive: true }))
      await hook()
      expect((await hook('mindmem list')).reason).not.toContain('pnpm')
      writeFileSync(profile, original)
      await hook('Fix blank inputs')
      const before = sent.length
      writeFileSync(file, baseline.replace('    return None', '    unused = 0\n'.repeat(7) + '    return x'))
      const oversized = await hook()
      expect(oversized.decision).toBe('block')
      expect(oversized.reason).toContain('8 inserted')
      expect(oversized.reason).not.toContain('unused')
      expect(await hook(undefined, true)).toEqual({})
      expect(sent).toHaveLength(before)
      writeFileSync(file, baseline)
    }
    expect(JSON.stringify(await hook('Fix blank inputs. Run pnpm test'))).toContain('execution')
    expect((await hook('mindmem list')).reason).not.toContain('pnpm')
    await hook('Fix blank inputs. Run pnpm test')
    writeFileSync(file, baseline.replace('if x:', 'if x and x.strip():'))
    const rejected = await hook()
    expect(rejected.decision).toBe('block')
    const rejectedData = JSON.parse(String(rejected.reason).split('\n').at(-1)!)
    expect(rejectedData.rejectedPatch).toMatchObject({ first: 2, last: 2, replacement: '    if x and x.strip():' })
    expect(rejectedData.fault.execution.failure).toMatchObject({ moved: 'same' })
    expect(rejectedData.fault.execution.frames[0].testTypes).toEqual(['str'])
    if (host === 'claude' && first === 'remember') {
      expect(rejectedData.tentativeCorrection).toMatchObject({
        event: 1, line: 2, call: 1, change: 'Keep the observed text case.',
      })
    } else expect(rejectedData.tentativeCorrection).toBeUndefined()
    writeFileSync(file, baseline.replace('if x:', 'if x is not None:'))
    expect(await hook(undefined, true)).toEqual({})
    const diagnoses = sent.map(text => JSON.parse(JSON.parse(text).messages[1].content)).filter(item => item.outcome)
    expect(diagnoses).toHaveLength(2)
    expect(diagnoses[0].firstRejection).toBeUndefined()
    expect(diagnoses[0].failureEvents[0]).toMatchObject({ event: 1, line: 2, call: 1, testTypes: ['str'] })
    expect(diagnoses[1].failureEvents).toBeUndefined()
    expect(diagnoses[1]).toMatchObject({
      outcome: 'passed',
      firstRejection: { patch: { replacement: '    if x and x.strip():' }, reason: 'regression', fault: { exception: 'AssertionError' } },
    })
    writeFileSync(file, baseline)
    const reuse = await hook('修好了，帮我验证')
    const recalled = JSON.stringify(reuse)
    const { additionalContext } = reuse.hookSpecificOutput as { additionalContext: string }
    const outcomes = additionalContext.split('\n').filter(line => line.startsWith('{"key":"check-'))
      .map(line => JSON.parse(line).quote)
    expect(outcomes).toContainEqual(expect.objectContaining({
      sameInput: true, sameCheck: true, outcome: 'passed', matchingRange: { first: 2, last: 2 },
      patch: expect.objectContaining({ replacement: '    if x is not None:' }),
    }))
    for (const outcome of outcomes) {
      expect(outcome).not.toHaveProperty('candidate')
      expect(outcome).not.toHaveProperty('removed')
      if (outcome.outcome !== 'passed') expect(outcome).not.toHaveProperty('matchingRange')
      expect(outcome).not.toHaveProperty('check')
      expect(outcome).not.toHaveProperty('input')
    }
    expect(recalled).toContain('Run pnpm test')
    expect(recalled).not.toContain('Keep the observed text case.')
    expect(recalled).toContain('is not None')
    expect(recalled).toContain('regression')
    expect(diagnoses[1].reconsiderFirst === true).toBe(first === 'outage')
    const instructions = sent.map(text => JSON.parse(text).messages)
      .find(m => JSON.parse(m[1].content).outcome === 'passed')[0].content
    expect(instructions.includes('"earlier":')).toBe(first === 'outage')
    if (first === 'skip') {
      expect(recalled).not.toContain('Premature guard')
      expect(recalled).not.toContain('if x and x.strip()')
      return
    }
    if (first === 'outage') expect(recalled).toContain('Premature guard')
    else expect(recalled).not.toContain('Premature guard')
    expect(recalled).toContain('Nullable text')
    const synthesis = JSON.parse(JSON.parse(sent.at(-1)!).messages[1].content)
    expect(synthesis.target.events[0]).toMatchObject({ line: 2, source: '    if x:' })
    expect(JSON.stringify(sent)).not.toContain('assert parse')
    if (first === 'remember') {
      const target = join(home, 'other')
      const peer = join(home, 'other.json')
      mkdirSync(target)
      writeFileSync(join(target, 'case.py'), baseline)
      const settings = JSON.parse(readFileSync(profile, 'utf8'))
      const install = (learnFrom?: unknown) => writeFileSync(peer,
        JSON.stringify({ ...settings, root: target, learnFrom }), { mode: 0o600 })
      const borrow = () => new Promise<string>((ok, fail) => {
        const p = execFile(process.execPath, [resolve('plugins/mindmem/hook.ts'), host], {
          cwd: target, env: { HOME: home, USERPROFILE: home, MINDMEM_AGENT_PROFILE: peer, PATH: process.env.PATH },
        }, (error, stdout) => error ? fail(error) : ok(stdout))
        p.stdin!.end(JSON.stringify({ cwd: target, session_id: 'target', prompt: 'Fix optional text', hook_event_name: 'UserPromptSubmit' }))
      })
      install()
      expect(await borrow()).not.toContain('Nullable text')
      const links = [{ root: cwd, profile }]
      install(links)
      writeFileSync(file, baseline.replace('if x:', 'if x is not None:'))
      const mark = sent.length
      const shared = await borrow()
      expect(shared).toContain('Nullable text')
      expect(shared).not.toContain('is not None')
      expect(shared).not.toContain('pnpm')
      const requests = sent.slice(mark).map(s => JSON.parse(JSON.parse(s).messages[1].content))
      expect(requests[0].notes).toHaveLength(0)
      expect(requests[1].cases).toMatchObject([{ sameInput: 1 }, { sameInput: 1 }])
      for (const attempt of requests[1].cases) {
        expect(attempt.failedCheck).toMatchObject({ phase: attempt.passed ? 'original' : 'candidate',
          branches: [{ call: 1, type: 'str', truthy: false }] })
      }
      expect(JSON.stringify(requests)).not.toMatch(/pnpm|project|check-|is not None|patch|assert parse/u)
      writeFileSync(profile, JSON.stringify({ ...settings, sharedStore: true }))
      expect(await borrow()).not.toContain('Nullable text')
      writeFileSync(profile, JSON.stringify(settings))
      writeFileSync(file, baseline + '# unverified change\n')
      expect(await borrow()).not.toContain('Nullable text')
      writeFileSync(file, baseline)
      await hook('mindmem pause')
      expect(await borrow()).not.toContain('Nullable text')
      await hook('mindmem resume')
      disableLink = () => install()
      expect(await borrow()).not.toContain('Nullable text')
      disableLink = undefined
      install(links)
      disableLink = () => writeFileSync(file, baseline + '# changed during generation\n')
      expect(await borrow()).not.toContain('Nullable text')
      disableLink = undefined
      writeFileSync(file, baseline)
    }
    interrupt = true
    const fallback = await hook('Check the edit again')
    expect(JSON.stringify(fallback)).toContain('Host regression failed')
    expect(JSON.stringify(fallback)).toContain('Run pnpm test')
    expect(JSON.stringify(fallback)).not.toContain('Nullable text')
    writeFileSync(file, '# changed source\n' + baseline)
    const beforeChange = sent.length
    const changed = await hook('Try a different version')
    expect(JSON.stringify(changed)).toContain('sameInput')
    const menu = JSON.parse(JSON.parse(sent[beforeChange]!).messages[1].content)
    const alternative = JSON.parse(JSON.parse(sent[beforeChange + 1]!).messages[1].content)
    expect(alternative.cases).toMatchObject([{ differentVersion: true }, { differentVersion: true }])
    expect(alternative.cases.find((c: { passed: boolean }) => !c.passed).rejected).toMatchObject({
      moved: 'same', branches: [{ call: 1, type: 'str', truthy: false }],
    })
    expect(JSON.stringify(alternative.cases)).not.toMatch(/strip|assert parse|replacement|case\.py/u)
    expect(menu.notes.filter((r: { key: string }) => r.key.startsWith('check-'))).toEqual([
      expect.objectContaining({ sameInput: false, sameCheck: true }),
      expect.objectContaining({ sameInput: false, sameCheck: true }),
    ])
    const pass = menu.notes.find((row: { quote: string }) => row.quote.includes('is not None'))
    expect(pass.matchingRange).toEqual({ first: 3, last: 3 })
    expect(JSON.parse(pass.quote)).not.toHaveProperty('removed')
    const details = (changed.hookSpecificOutput as { additionalContext: string }).additionalContext
    expect(details).toContain('"matchingRange":{"first":3,"last":3}')
    writeFileSync(file, baseline + '\n' + baseline.replace('parse(', 'other('))
    const ambiguous = await hook('Another copy of the check')
    expect(JSON.stringify(ambiguous)).not.toContain('matchingRange')
    // A user can revoke a patch in another session while this one is editing.
    if (first === 'remember') {
      const success = menu.notes.find((row: { quote: string }) => row.quote.includes('is not None'))
      expect(success).toBeDefined()
      writeFileSync(file, baseline)
      await hook('Verify the original again')
      await hook('mindmem forget ' + success.key, false, 'other-session')
      writeFileSync(file, baseline.replace('if x:', 'if x is not None:'))
      await hook()
      expect(JSON.stringify(await hook('mindmem list'))).not.toContain(success.key)
      writeFileSync(file, baseline + '# next release\n')
      const beforeInspect = sent.length
      await hook('Inspect the new release')
      const after = JSON.parse(JSON.parse(sent[beforeInspect]!).messages[1].content)
      const changedCases = JSON.parse(JSON.parse(sent[beforeInspect + 1]!).messages[1].content).cases
      expect(changedCases).toMatchObject([{ passed: false, differentVersion: true }])
      expect(after.notes.some((row: { key: string }) => row.key === success.key)).toBe(false)
    }
    const calls = sent.length
    expect(await hook('不要记住这条信息')).toEqual({})
    expect(await hook()).toEqual({})
    await hook('mindmem pause')
    expect(await hook('Fix this')).toEqual({})
    expect(sent).toHaveLength(calls)
  }, 30000,
)

it('supports universal auto-memory in non-Python repos with endpoint + apiKeyEnv + fileRefs staleness', async () => {
  const home = realpathSync.native(mkdtempSync(join(tmpdir(), 'client-universal-')))
  const cwd = join(home, 'ts-app')
  mkdirSync(cwd)
  const pkg = join(cwd, 'package.json')
  writeFileSync(pkg, JSON.stringify({ name: 'ts-app', scripts: { test: 'vitest run' } }))

  const requests: { auth?: string; body: Record<string, unknown> }[] = []
  const server = createServer(async (request, response) => {
    let text = ''
    for await (const chunk of request) text += chunk
    const body = JSON.parse(text) as Record<string, unknown>
    requests.push({ auth: request.headers.authorization, body })
    const payload = JSON.parse((body.messages as { content: string }[])[1]!.content) as { notes: { key: string }[] }
    const answer = payload.notes.length
      ? { selected: [payload.notes[0]!.key] }
      : {
          selected: [],
          remember: {
            key: 'test-cmd',
            quotes: ['Always run pnpm test', 'check package.json scripts'],
            scope: 'durable',
          },
        }
    response.end(JSON.stringify({ choices: [{ finish_reason: 'stop', message: { content: JSON.stringify(answer) } }] }))
  })
  onTestFinished(() => { server.close(); rmSync(home, { recursive: true, force: true }) })
  await new Promise<void>(done => server.listen(0, '127.0.0.1', done))

  const cfgPath = join(home, 'universal.json')
  const port = (server.address() as { port: number }).port
  writeFileSync(cfgPath, JSON.stringify({
    scope: 'all',
    endpoint: `http://127.0.0.1:${port}/v1`,
    model: 'gpt-compatible',
    apiKeyEnv: 'MINDMEM_TEST_KEY',
    archive: true,
  }), { mode: 0o600 })

  const hook = (prompt?: string) => new Promise<Record<string, unknown>>((ok, fail) => {
    const p = execFile(process.execPath, [resolve('plugins/mindmem/hook.ts'), 'claude'], {
      cwd,
      env: { HOME: home, USERPROFILE: home, MINDMEM_CONFIG: cfgPath, MINDMEM_TEST_KEY: 'env-secret-value', PATH: process.env.PATH },
    }, (error, stdout) => error ? fail(error) : ok(JSON.parse(stdout)))
    p.stdin!.end(JSON.stringify({
      cwd, session_id: 'univ-1', prompt,
      hook_event_name: prompt ? 'UserPromptSubmit' : 'Stop',
      last_assistant_message: prompt ? undefined : 'Done.',
    }))
  })

  expect(await hook('Always run pnpm test before pushing, and check package.json scripts.')).toEqual({})
  expect(requests).toHaveLength(1)
  expect(requests[0]!.auth).toBe('Bearer env-secret-value')
  expect(requests[0]!.body).not.toHaveProperty('thinking')
  expect(await hook()).toEqual({})

  const recalledFresh = await hook('How do I test?')
  expect(recalledFresh.hookSpecificOutput).toMatchObject({
    hookEventName: 'UserPromptSubmit',
    additionalContext: expect.stringContaining('Always run pnpm test … check package.json scripts'),
  })
  expect(JSON.stringify(recalledFresh)).not.toContain('staleFiles')

  writeFileSync(pkg, JSON.stringify({ name: 'ts-app', scripts: { test: 'node --test' } }))
  const recalledStale = await hook('How do I test now?')
  const staleContext = (recalledStale.hookSpecificOutput as { additionalContext: string }).additionalContext
  expect(staleContext).toContain('"staleFiles":["package.json"]')
})

it('rejects insecure universal configs (non-loopback http, world-readable mode, or literal secrets)', async () => {
  const { loadClientConfig } = await import('../plugins/mindmem/config.ts')
  const { chmodSync } = await import('node:fs')
  const home = realpathSync.native(mkdtempSync(join(tmpdir(), 'cfg-sec-')))
  const cwd = join(home, 'app')
  mkdirSync(cwd)
  onTestFinished(() => rmSync(home, { recursive: true, force: true }))

  const writeCfg = (name: string, obj: unknown, mode = 0o600) => {
    const file = join(home, name)
    writeFileSync(file, JSON.stringify(obj), { mode })
    chmodSync(file, mode)
    return file
  }
  expect(() => loadClientConfig(writeCfg('http.json', { scope: 'all', endpoint: 'http://example.com/v1', model: 'm' }), cwd))
    .toThrow('https or loopback')
  expect(() => loadClientConfig(writeCfg('literal.json', { scope: 'all', endpoint: 'https://example.com/v1', model: 'm', apiKey: 'sk-123' }), cwd))
    .toThrow('apiKeyEnv')
  if (process.platform !== 'win32') {
    expect(() => loadClientConfig(writeCfg('perm.json', { scope: 'all', endpoint: 'https://example.com/v1', model: 'm' }, 0o644), cwd))
      .toThrow('Unsafe config')
  }
  expect(() => loadClientConfig(writeCfg('secret.json', { scope: 'all', endpoint: 'https://example.com/v1', model: 'sk-proj-1234567890abcdef' }), cwd))
    .toThrow('Sensitive')
  const normalized = loadClientConfig(writeCfg('slash.json', { scope: 'all', endpoint: 'https://example.com/v1/chat/completions/', model: 'gpt-compatible' }), cwd)
  expect(normalized?.model?.url).toBe('https://example.com/v1/chat/completions')
})

it('pre-ranks >131 KB cold archived notes in universal mode without dropping or failing revision checks', async () => {
  const { hash, initialize } = await import('../plugins/mindmem/store.ts')
  const home = realpathSync.native(mkdtempSync(join(tmpdir(), 'client-archive-cap-')))
  const cwd = join(home, 'app')
  mkdirSync(cwd)

  const seenBytes: number[] = []
  const sentArchivedCounts: number[] = []
  const server = createServer(async (request, response) => {
    let text = ''
    for await (const chunk of request) text += chunk
    seenBytes.push(Buffer.byteLength(text))
    const body = JSON.parse(text) as { messages: { content: string }[] }
    const payload = JSON.parse(body.messages[1]!.content) as { notes: { key: string; archived?: boolean }[] }
    const archivedHits = payload.notes.filter(n => n.archived)
    sentArchivedCounts.push(archivedHits.length)
    const target = archivedHits.find(n => n.key === 'arch-target')
    response.end(JSON.stringify({
      choices: [{ finish_reason: 'stop', message: { content: JSON.stringify({ selected: target ? [target.key] : [] }) } }],
    }))
  })
  onTestFinished(() => { server.close(); rmSync(home, { recursive: true, force: true }) })
  await new Promise<void>(done => server.listen(0, '127.0.0.1', done))

  mkdirSync(join(home, '.mindmem'), { recursive: true })
  {
    const db = new DatabaseSync(join(home, '.mindmem', 'claude.sqlite'))
    try {
      db.exec('BEGIN')
      initialize(db, { archive: true })
      const now = Date.now()
      const project = hash(cwd)
      const insert = db.prepare('INSERT INTO archived_notes VALUES (?, ?, ?, ?, ?, NULL)')
      const pad = 'x'.repeat(1100)
      for (let i = 0; i < 130; i++) {
        insert.run(project, `arch-pad-${i}`, `Filler note ${i} ${pad}`, 'auto:1', now - 1000 - i)
      }
      insert.run(project, 'arch-target', 'Use zig build release-safe for firmware binaries', 'auto:1', now - 5000)
      db.exec('COMMIT')
    } finally { db.close() }
  }

  const cfgPath = join(home, 'universal.json')
  const port = (server.address() as { port: number }).port
  writeFileSync(cfgPath, JSON.stringify({
    scope: 'all', endpoint: `http://127.0.0.1:${port}/v1`, model: 'gpt-compatible', archive: true,
  }), { mode: 0o600 })

  const reply = await new Promise<Record<string, unknown>>((ok, fail) => {
    const p = execFile(process.execPath, [resolve('plugins/mindmem/hook.ts'), 'claude'], {
      cwd,
      env: { HOME: home, USERPROFILE: home, MINDMEM_CONFIG: cfgPath, PATH: process.env.PATH },
    }, (error, stdout) => error ? fail(error) : ok(JSON.parse(stdout)))
    p.stdin!.end(JSON.stringify({ cwd, session_id: 'arch-1', prompt: 'How do we build firmware binaries?', hook_event_name: 'UserPromptSubmit' }))
  })

  expect(seenBytes).toHaveLength(1)
  expect(seenBytes[0]!).toBeLessThan(131072)
  expect(sentArchivedCounts[0]!).toBeGreaterThan(0)
  expect(sentArchivedCounts[0]!).toBeLessThanOrEqual(8)
  expect(reply.hookSpecificOutput).toMatchObject({
    hookEventName: 'UserPromptSubmit',
    additionalContext: expect.stringContaining('Use zig build release-safe for firmware binaries'),
  })
})

type ClientFrame = { prompt: string; notes: { key: string; archived?: boolean }[]; observedFiles?: string[] }

async function clientFixture(reply?: (payload: ClientFrame) => object | string) {
  const home = realpathSync.native(mkdtempSync(join(tmpdir(), 'client-shared-')))
  const cwd = join(home, 'project')
  mkdirSync(cwd)
  const file = join(home, 'private.json')
  const sent: ClientFrame[] = []
  const batches: string[][] = []
  const server = createServer(async (request, response) => {
    let text = ''
    for await (const chunk of request) text += chunk
    if (request.url === '/v1/embeddings') {
      const { input } = JSON.parse(text) as { input: string[] }
      batches.push(input)
      response.end(JSON.stringify({ data: input.map((_, index) => ({ index, embedding: [1, 0, 0, 0, 0, 0, 0, 0] })) }))
      return
    }
    const payload = JSON.parse(JSON.parse(text).messages[1].content)
    sent.push(payload)
    const answer = reply?.(payload) ?? { selected: ['auto-release'], remember: { key: 'release', quote: payload.prompt, scope: 'durable' } }
    const content = typeof answer === 'string' ? answer : JSON.stringify(answer)
    response.end(JSON.stringify({ choices: [{ finish_reason: 'stop', message: { content } }] }))
  })
  onTestFinished(() => { server.close(); rmSync(home, { recursive: true, force: true }) })
  await new Promise<void>(done => server.listen(0, '127.0.0.1', done))
  const config = {
    root: cwd, model: 'mock', port: (server.address() as { port: number }).port,
    sharedStore: true, archive: true,
  }
  const configure = (overrides: object = {}) =>
    writeFileSync(file, JSON.stringify({ ...config, ...overrides }), { mode: 0o600 })
  configure()
  function hook(prompt?: string, host = 'codex', session = 's') {
    return new Promise<{ reason?: string; hookSpecificOutput?: { additionalContext: string } }>((ok, fail) => {
      const p = execFile(process.execPath, [resolve('plugins/mindmem/hook.ts'), host], {
        cwd, env: { HOME: home, USERPROFILE: home, MINDMEM_CONFIG: file, PATH: process.env.PATH },
      }, (error, stdout) => error ? fail(error) : ok(JSON.parse(stdout)))
      p.stdin!.end(JSON.stringify({
        cwd, session_id: session, prompt, hook_event_name: prompt ? 'UserPromptSubmit' : 'Stop',
        last_assistant_message: prompt ? undefined : 'Done.',
      }))
    })
  }
  const embedding = { endpoint: 'http://127.0.0.1:' + config.port, model: 'fixture-vector' }
  return { hook, sent, configure, cwd, file, embedding, batches, dbPath: join(home, '.mindmem', 'shared.sqlite') }
}

it.each(['claude', 'codex'])('keeps a no-save request local in %s with embeddings enabled', async host => {
  const { hook, configure, embedding, dbPath, sent, batches } = await clientFixture()
  configure({ embedding })
  await hook('mindmem set policy Release with pnpm', host)
  const output = await hook('Do not save this to memory. How to release?', host)
  expect(output.hookSpecificOutput?.additionalContext).toContain('Release with pnpm')
  expect({ sent, batches }).toEqual({ sent: [], batches: [] })
  const db = new DatabaseSync(dbPath, { readOnly: true })
  try {
    expect(db.prepare("SELECT name FROM sqlite_master WHERE name='note_vectors'").get()).toBeUndefined()
  } finally { db.close() }
})

it.each(['claude', 'codex'])('keeps refusal read-only in %s and revokes an earlier shared write even when settings disappear', async host => {
  const { hook, sent, configure, file } = await clientFixture()
  await hook('mindmem set policy Release with pnpm', host)
  const recall = await hook('Do not save this to memory. How to release?', host)
  expect(recall.hookSpecificOutput?.additionalContext).toContain('Release with pnpm')
  expect(await hook('Do not use memory to release', host)).toEqual({})
  expect(sent).toHaveLength(0)
  await hook('Always use cargo test', host)
  rmSync(file)
  await hook('不要记住这条信息', host)
  configure()
  await hook(undefined, host)
  expect((await hook('mindmem show auto-release', host)).reason).toContain('No matching')
  expect(sent).toHaveLength(1)
})

it('shares committed notes without sharing the pending write of a same-ID host session', async () => {
  const { hook } = await clientFixture()
  await hook('Run pnpm test', 'codex')
  await hook(undefined, 'claude')
  expect((await hook('mindmem show auto-release', 'claude')).reason).toContain('No matching')
  await hook(undefined, 'codex')
  expect((await hook('mindmem show auto-release', 'claude')).reason).toContain('Run pnpm test')
})

it('keeps a newer turn if an older model response fails to parse', async () => {
  const replacement = JSON.stringify({ claim: 'newer-request' })
  const { hook, dbPath } = await clientFixture(() => {
    const db = new DatabaseSync(dbPath)
    try { db.prepare('UPDATE turns SET data = ?').run(replacement) }
    finally { db.close() }
    return '{invalid'
  })
  await hook('Always run pnpm test')
  const db = new DatabaseSync(dbPath, { readOnly: true })
  try {
    expect(db.prepare('SELECT data FROM turns').get()?.data).toBe(replacement)
    expect(db.prepare('SELECT * FROM notes').all()).toEqual([])
  } finally { db.close() }
})

it('never embeds, offers or injects a corrupt automatic repair while keeping manual check keys', async () => {
  const { hook, dbPath, cwd, configure, embedding, sent, batches } = await clientFixture(() => ({
    selected: ['check-broken', 'check-incomplete', 'check-manual'],
  }))
  writeFileSync(join(cwd, 'subject.py'), 'def normalize(value): return value')
  configure({ embedding, file: 'subject.py', line: 1, test: 'assert False', python: process.execPath })
  await hook('mindmem set check-manual Please run pytest')
  const db = new DatabaseSync(dbPath)
  try {
    const { project } = db.prepare('SELECT project FROM notes').get()!
    const add = db.prepare('INSERT INTO notes VALUES (?, ?, ?, ?, ?, 0)')
    add.run(project!, 'check-broken', '{"candidate":"private-broken"', 'auto:42', Date.now())
    add.run(project!, 'check-incomplete', '{"candidate":"private-incomplete"}', 'auto:43', Date.now())
  } finally { db.close() }
  const context = (await hook('Inspect the test commands')).hookSpecificOutput?.additionalContext
  expect(context).toContain('Please run pytest')
  expect(sent).toHaveLength(1)
  expect(batches).toHaveLength(1)
  expect(JSON.stringify({ batches, sent, context })).not.toMatch(/private-broken|private-incomplete|check-broken|check-incomplete/u)
})

it('discards a corrupt pending record without committing it or blocking the next prompt', async () => {
  const { hook, dbPath } = await clientFixture()
  await hook('Always run npm test')
  const db = new DatabaseSync(dbPath)
  try {
    db.prepare('UPDATE turns SET data = ?').run('{invalid')
    expect(await hook()).toEqual({})
    expect(db.prepare('SELECT * FROM turns').all()).toEqual([])
    expect(db.prepare('SELECT * FROM notes').all()).toEqual([])
    await hook('Always run pnpm test')
    await hook()
    expect((await hook('mindmem show auto-release')).reason).toContain('Always run pnpm test')
  } finally { db.close() }
})

it('sends no prompt or notes if the explicitly required credential is absent', async () => {
  const { hook, sent, configure } = await clientFixture()
  configure({ apiKeyEnv: 'UNSET_TEST_VARIABLE' })
  await hook('mindmem set policy Release with pnpm')
  await hook('Always use cargo test')
  await hook()
  expect(sent).toHaveLength(0)
  expect((await hook('mindmem show auto-release')).reason).toContain('No matching')
})

it('ignores selections and replacements of a key cut from the actual model input', async () => {
  const { hook, sent, dbPath } = await clientFixture()
  await hook('Release with pnpm')
  await hook()
  const db = new DatabaseSync(dbPath)
  try {
    const row = db.prepare("SELECT project, time FROM notes WHERE key='auto-release'").get()!
    db.prepare("UPDATE notes SET time = time - 10000 WHERE key = 'auto-release'").run()
    const add = db.prepare('INSERT INTO notes VALUES (?, ?, ?, ?, ?, 0)')
    db.exec('BEGIN')
    for (let i = 0; i < 95; i++) add.run(String(row.project), 'z'.repeat(50) + i, 'x'.repeat(1199), 'aux-' + i, Number(row.time))
    db.exec('COMMIT')
  } finally { db.close() }
  const response = await hook('Deploy every Monday')
  expect(sent.at(-1)!.notes.length).toBeGreaterThan(0)
  expect(sent.at(-1)!.notes.some(n => n.key === 'auto-release')).toBe(false)
  expect(response.hookSpecificOutput).toBeUndefined()
  await hook()
  expect((await hook('mindmem show auto-release')).reason).toContain('Release with pnpm')
}, 20000)

it('uses the observed manifest version from submit even if the file changes before Stop', async () => {
  const { cwd, hook, sent } = await clientFixture()
  writeFileSync(join(cwd, 'package.json'), '{}')
  await hook('Run pnpm --filter @scope/app test')
  writeFileSync(join(cwd, 'package.json'), '{"name":"new"}')
  await hook()
  expect(sent[0]?.observedFiles).toContain('package.json')
  expect((await hook('mindmem show auto-release')).reason).toContain('"staleFiles":["package.json"]')
})

it.each([false, true])('lets the model correct an offered archived rule across clients (embeddings %s)', async enabled => {
  const { hook, sent, dbPath, configure, embedding, batches } = await clientFixture(({ prompt, notes }) => ({
    decision: notes.some(n => n.key === 'auto-release') ? 'update' : 'store',
    selected: ['auto-release', 'active'], remember: { key: 'release', quote: prompt, scope: 'durable' },
  }))
  if (enabled) configure({ embedding })
  await hook('mindmem set active Run project tests')
  await hook('Use pnpm for deployment')
  await hook()
  const db = new DatabaseSync(dbPath)
  try {
    db.exec("INSERT INTO archived_notes SELECT project, key, quote, session, time, NULL FROM notes WHERE key='auto-release'")
    db.exec("DELETE FROM notes WHERE key='auto-release'")
  } finally { db.close() }
  const reply = await hook('发布流程改为通过构建平台执行', 'claude')
  expect(sent.at(-1)?.notes).toContainEqual(expect.objectContaining({ key: 'auto-release', archived: true }))
  expect(reply.hookSpecificOutput?.additionalContext).toContain('Run project tests')
  expect(batches).toHaveLength(enabled ? 2 : 0)
  expect(reply.hookSpecificOutput?.additionalContext).toContain('Use pnpm for deployment')
  await hook(undefined, 'claude')
  expect((await hook('mindmem show auto-release')).reason).toContain('发布流程改为通过构建平台执行')
  expect((await hook('mindmem status')).reason).not.toContain('archived')
})

it('binds only configuration files chosen by the model from observed project inputs', async () => {
  const { cwd, hook, sent } = await clientFixture(({ prompt }) => ({
    remember: { key: 'release', quote: prompt, scope: 'durable', filePaths: ['config/ci.yml', 'package.json'] },
  }))
  mkdirSync(join(cwd, 'config'))
  for (const name of ['config/ci.yml', 'package.json', 'pyproject.toml']) writeFileSync(join(cwd, name), 'old')
  await hook('Build with config/ci.yml and the workspace runner')
  await hook()
  expect(sent.at(-1)?.observedFiles).toEqual(expect.arrayContaining(['config/ci.yml', 'package.json', 'pyproject.toml']))
  for (const name of ['config/ci.yml', 'package.json', 'pyproject.toml']) writeFileSync(join(cwd, name), 'new')
  const note = (await hook('mindmem show auto-release')).reason
  expect(note).toContain('config/ci.yml')
  expect(note).toContain('package.json')
  expect(note).not.toContain('pyproject.toml')
})

it('does not link independent manual notes by a shared session string across hosts', async () => {
  const { hook, dbPath } = await clientFixture()
  await hook('mindmem set policy Release with pnpm', 'claude')
  await hook('mindmem set formatting Prefer black', 'codex')
  const db = new DatabaseSync(dbPath)
  try {
    expect(db.prepare('SELECT count(DISTINCT session) AS n FROM notes').get()?.n).toBe(2)
  } finally { db.close() }
})

it.each([false, true])('keeps the same file warnings and update rules under a repair profile (archived %s)', async archived => {
  const { cwd, hook, configure, dbPath, sent } = await clientFixture(({ prompt }) => ({
    decision: prompt.startsWith('Replace') ? 'update' : 'store',
    selected: ['auto-release'], remember: { key: 'release', quote: prompt, scope: 'durable', filePaths: ['package.json'] },
  }))
  writeFileSync(join(cwd, 'package.json'), '{}')
  await hook('Use pnpm for deployment')
  await hook()
  if (archived) {
    const db = new DatabaseSync(dbPath)
    try {
      db.exec('INSERT INTO archived_notes SELECT n.project,n.key,n.quote,n.session,n.time,r.file_refs FROM notes n JOIN note_refs r USING(project,key)')
      db.exec('DELETE FROM notes')
      db.exec('DELETE FROM note_refs')
    } finally { db.close() }
  }
  writeFileSync(join(cwd, 'package.json'), '{"changed":true}')
  writeFileSync(join(cwd, 'case.py'), 'x = 1\n')
  configure({ file: 'case.py', line: 1, test: 'assert True', python: process.execPath })
  const recall = await hook('Deploy with yarn', 'claude')
  await hook(undefined, 'claude')
  expect((await hook('mindmem show auto-release', 'codex')).reason).toContain('Use pnpm for deployment')
  expect(sent.at(-1)?.notes).toContainEqual(expect.objectContaining({ key: 'auto-release', staleFiles: ['package.json'] }))
  expect(recall.hookSpecificOutput?.additionalContext).toContain('"staleFiles":["package.json"]')
  await hook('Replace the deployment step with bun', 'claude')
  await hook(undefined, 'claude')
  const corrected = (await hook('mindmem show auto-release')).reason
  expect(corrected).toContain('Replace the deployment step with bun')
  expect(corrected).not.toContain('staleFiles')
})

it('validates one model transport for repair profiles while preserving legacy checker receipts', async () => {
  const { cwd, configure, file } = await clientFixture()
  const { loadClientConfig } = await import('../plugins/mindmem/config.ts')
  const { loadProfile } = await import('../plugins/mindmem/check.ts')
  const settings = { root: cwd, file: 'case.py', python: process.execPath, line: 1, test: 'assert True' }
  const read = (overrides: object) => {
    configure({ ...settings, ...overrides })
    return loadClientConfig(file, cwd)
  }
  const legacy = read({ port: 1234 })
  expect(JSON.stringify(legacy?.repair)).toBe(JSON.stringify({ ...settings, port: 1234, model: 'mock' }))
  const remote = read({ port: undefined, endpoint: 'https://example.com/v1/', apiKeyEnv: 'MODEL_KEY' })
  expect(remote?.model).toEqual({
    url: 'https://example.com/v1/chat/completions', apiKeyEnv: 'MODEL_KEY', model: 'mock', disableThinking: false,
  })
  expect(remote?.repair).toMatchObject(settings)
  expect(loadProfile(file, cwd)).toEqual(remote?.repair)
  expect(() => read({ endpoint: 'https://example.com/v1' })).toThrow('either port or endpoint')
  expect(() => read({ port: undefined })).toThrow('either port or endpoint')
  expect(() => read({ port: undefined, endpoint: 'http://example.com' })).toThrow('loopback')
  expect(() => read({ port: undefined, endpoint: 'https://example.com', model: undefined })).toThrow('Invalid model')
  expect(read({ port: undefined, model: undefined })?.repair).toMatchObject(settings)
})
