/** Exercise the installed npm layout, including the OS-specific npm bin shim. */
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'

const plugin = resolve('plugins/mindmem')
const { name, version } = JSON.parse(readFileSync(join(plugin, 'package.json'), 'utf8'))
const home = mkdtempSync(join(tmpdir(), 'mindmem package '))
const cwd = join(home, 'project')
const npm = (dir, ...args) => execFileSync(process.execPath, [process.env.npm_execpath, ...args], {
  cwd: dir, encoding: 'utf8', timeout: 60000,
})
try {
  mkdirSync(cwd)
  npm(plugin, 'pack', '--pack-destination', home, '--silent')
  const tgz = join(home, name + '-' + version + '.tgz')
  npm(home, 'install', '--prefix', home, '--ignore-scripts', '--offline', '--no-audit', '--no-fund', tgz)
  const installed = join(home, 'node_modules', name)
  for (const path of readdirSync(installed, { recursive: true })) {
    assert.doesNotMatch(path, /(^|[\\/])(benchmarks|research|mem0|mem0ai)([\\/]|$)/i)
  }
  const windows = process.platform === 'win32'
  function run(command, input = '') {
    const args = windows ? ['/d', '/c', 'mindmem.cmd', ...command] : command
    return execFileSync(windows ? process.env.ComSpec : 'mindmem', args, {
      cwd, input, encoding: 'utf8', timeout: 18000,
      env: { HOME: home, USERPROFILE: home, SystemRoot: process.env.SystemRoot,
        PATH: join(home, 'node_modules', '.bin') + (windows ? ';' : ':') + process.env.PATH },
    })
  }
  assert.match(run(['--help']), /mindmem init/)
  assert.match(run(['init', '--local']), /OK/)
  const doctor = run(['doctor', '--offline'])
  for (const client of ['claude', 'codex', 'cursor']) assert.ok(doctor.includes('OK ' + client + ' bundled hooks'))
  const reply = JSON.parse(run(['mcp'], JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'initialize',
    params: { protocolVersion: '2025-03-26' } }) + '\n'))
  assert.equal(reply.result.serverInfo.version, version)
  const tools = JSON.parse(run(['mcp'], JSON.stringify({ jsonrpc: '2.0', id: 2, method: 'tools/list' }) + '\n'))
  assert.ok(tools.result.tools.some(tool => tool.name === 'mindmem_learn'))
  const denied = JSON.parse(run(['mcp'], JSON.stringify({ jsonrpc: '2.0', id: 3, method: 'tools/call',
    params: { name: 'mindmem_learn', arguments: { cwd, prompt: 'Run the release checks' } } }) + '\n'))
  assert.equal(denied.result.isError, true)
  assert.match(denied.result.content[0].text, /projectState/)
  console.log('Installed ' + name + '@' + version + ' and verified CLI, all three hooks and MCP.')
} finally {
  rmSync(home, { recursive: true, force: true })
}
