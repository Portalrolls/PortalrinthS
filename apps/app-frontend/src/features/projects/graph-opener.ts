import type { InjectionKey } from 'vue'

/**
 * Opens the project's dependency graph. Provided by the project pages
 * (Modrinth, CurseForge and FTB), consumed by pieces rendered inside them -
 * e.g. the description's action strip next to the translate button.
 */
export type DependencyGraphOpener = (event?: MouseEvent) => void

export const dependencyGraphOpenerKey: InjectionKey<DependencyGraphOpener> =
	Symbol('dependency-graph-opener')
