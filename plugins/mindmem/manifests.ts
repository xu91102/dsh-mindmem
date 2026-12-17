/** Candidate names only. Model selection is limited to files the host has actually observed. */
export const manifests = [
  'package.json', 'pyproject.toml', 'Cargo.toml', 'go.mod', 'Makefile', 'pom.xml',
  'build.gradle', 'build.gradle.kts', 'setup.cfg', 'requirements.txt', 'tsconfig.json',
] as const

/** If a model omits file selection, conservatively keep the observed configuration snapshots. */
export function selectManifests<T extends { path: string }>(files: T[], selected?: readonly string[], keepToolInputs = true) {
  const paths = new Set((selected ?? manifests).map(p => p.replace(/^\.\//u, '')))
  return files.filter(ref => paths.has(ref.path) || (keepToolInputs && !manifests.some(name => name === ref.path)))
}
