import { it, expect, onTestFinished } from 'vitest'
import { createServer } from 'node:http'
import { execFile } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'

it.skipIf(process.platform !== 'darwin' || !process.env.MINDMEM_TEST_PYTHON).each([
  ['claude', 'remember'], ['codex', 'remember'], ['claude', 'outage'], ['codex', 'skip'],
])(
  'learns a checked repair and an exact convention in the installed %s hook interface, first decision %s', async (host, first) => {
    const home = realpathSync(mkdtempSync(join(tmpdir(), 'client-')))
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
    writeFileSync(profile, JSON.stringify({ root: cwd, file: 'case.py', line: 2, python: process.env.MINDMEM_TEST_PYTHON,
      test: "from case import parse\nassert parse('') == ''\nassert parse(None) is None", model: 'fixture',
      port: (server.address() as { port: number }).port }), { mode: 0o600 })
    const hook = (prompt?: string, retry = false, session = 's', configured = true) => new Promise<Record<string, unknown>>((ok, fail) => {
      const p = execFile(process.execPath, [resolve('plugins/mindmem/hook.ts'), host], {
        cwd, env: { HOME: home, MINDMEM_AGENT_PROFILE: configured ? profile : undefined, PATH: process.env.PATH },
      }, (error, stdout) => error ? fail(error) : ok(JSON.parse(stdout)))
      p.stdin!.end(JSON.stringify({ cwd, session_id: session, prompt, hook_event_name: prompt ? 'UserPromptSubmit' : 'Stop',
        last_assistant_message: prompt ? undefined : 'Applied', stop_hook_active: retry }))
    })
    if (first === 'remember') {
      const original = readFileSync(profile, 'utf8')
      const { port, model, ...withoutModel } = JSON.parse(original)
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
          cwd: target, env: { HOME: home, MINDMEM_AGENT_PROFILE: peer, PATH: process.env.PATH },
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
  const home = realpathSync(mkdtempSync(join(tmpdir(), 'client-universal-')))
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
      env: { HOME: home, MINDMEM_CONFIG: cfgPath, MINDMEM_TEST_KEY: 'env-secret-value', PATH: process.env.PATH },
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
  const home = realpathSync(mkdtempSync(join(tmpdir(), 'cfg-sec-')))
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
  expect(() => loadClientConfig(writeCfg('perm.json', { scope: 'all', endpoint: 'https://example.com/v1', model: 'm' }, 0o644), cwd))
    .toThrow('Unsafe config')
  expect(() => loadClientConfig(writeCfg('secret.json', { scope: 'all', endpoint: 'https://example.com/v1', model: 'sk-proj-1234567890abcdef' }), cwd))
    .toThrow('Sensitive')
  const normalized = loadClientConfig(writeCfg('slash.json', { scope: 'all', endpoint: 'https://example.com/v1/chat/completions/', model: 'gpt-compatible' }), cwd)
  expect(normalized?.model?.url).toBe('https://example.com/v1/chat/completions')
})

it('pre-ranks >131 KB cold archived notes in universal mode without dropping or failing revision checks', async () => {
  const { hash, initialize, open } = await import('../plugins/mindmem/store.ts')
  const home = realpathSync(mkdtempSync(join(tmpdir(), 'client-archive-cap-')))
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

  const prevHome = process.env.HOME
  process.env.HOME = home
  try {
    const db = open('claude', 'write')!
    try {
      initialize(db, { archive: true })
      const now = Date.now()
      const project = hash(cwd)
      const insert = db.prepare('INSERT INTO archived_notes VALUES (?, ?, ?, ?, ?, NULL)')
      const pad = 'x'.repeat(1100)
      for (let i = 0; i < 130; i++) {
        insert.run(project, `arch-pad-${i}`, `Filler note ${i} ${pad}`, 'auto:1', now - 1000 - i)
      }
      insert.run(project, 'arch-target', 'Use zig build release-safe for firmware binaries', 'auto:1', now - 5000)
    } finally { db.close() }
  } finally { process.env.HOME = prevHome }

  const cfgPath = join(home, 'universal.json')
  const port = (server.address() as { port: number }).port
  writeFileSync(cfgPath, JSON.stringify({
    scope: 'all', endpoint: `http://127.0.0.1:${port}/v1`, model: 'gpt-compatible', archive: true,
  }), { mode: 0o600 })

  const reply = await new Promise<Record<string, unknown>>((ok, fail) => {
    const p = execFile(process.execPath, [resolve('plugins/mindmem/hook.ts'), 'claude'], {
      cwd,
      env: { HOME: home, MINDMEM_CONFIG: cfgPath, PATH: process.env.PATH },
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
