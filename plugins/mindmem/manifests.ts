/** Shared bare-runner to workspace manifest mapping for file-staleness grounding. */
const manifestByRunner: readonly [RegExp, readonly string[]][] = [
  [/^(?:pnpm|npm|yarn|bun|vitest|jest|tsc|eslint)$/u, ['package.json', 'tsconfig.json']],
  [/^(?:pytest|python3?|uv|poetry|ruff|mypy)$/u, ['pyproject.toml', 'setup.cfg', 'requirements.txt']],
  [/^cargo$/u, ['Cargo.toml']],
  [/^go$/u, ['go.mod']],
  [/^make$/u, ['Makefile']],
  [/^gradlew?$/u, ['build.gradle', 'build.gradle.kts']],
  [/^mvn$/u, ['pom.xml']],
]

export function inferManifestPaths(tokens: readonly string[]): string[] {
  const found: string[] = []
  for (const token of tokens) {
    const cmd = token.split('/').pop() ?? token
    for (const [pattern, manifests] of manifestByRunner) {
      if (!pattern.test(cmd)) continue
      for (const candidate of manifests) {
        if (!found.includes(candidate)) found.push(candidate)
      }
    }
  }
  return found
}

export function inferManifestPathsFromText(text: string): string[] {
  return inferManifestPaths(text.toLowerCase().split(/[\s"'`,;{}[\]()]+/u).filter(Boolean))
}
