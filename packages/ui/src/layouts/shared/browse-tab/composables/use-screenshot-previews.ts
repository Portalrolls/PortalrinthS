import type { Labrinth } from '@modrinth/api-client'
import type { Ref, ShallowRef } from 'vue'
import { ref, watch } from 'vue'

type Result = Labrinth.Search.v3.ResultSearchProject

/** The first picture of a Markdown description, if it has one. */
const MARKDOWN_IMAGE = /!\[[^\]]*\]\((https?:\/\/[^)\s]+?)\)/

/**
 * Bodies already asked for, kept across pages so a project is only fetched
 * once for the whole browse session. `null` means "asked, none found".
 */
const bodyImages = new Map<string, string | null>()

export interface ScreenshotPreviewsOptions {
	enabled: Ref<boolean>
	hits: ShallowRef<Result[]>
	fetchProjectBodies?: (ids: string[]) => Promise<Record<string, string | null>>
}

/**
 * The picture each browse card previews when the screenshot previews are on:
 * the first image of the project's gallery, or — for a project whose gallery
 * is empty — the first picture found in its description. Fetching those
 * descriptions is one batched call per page of results, and only for the
 * projects that actually need it; a card without either picture falls back to
 * its icon colours, which the card itself already knows.
 */
export function useScreenshotPreviews(options: ScreenshotPreviewsOptions) {
	/** Reactive mirror of `bodyImages`, so a fetched picture repaints the cards. */
	const loaded = ref<Record<string, string>>({})
	let inFlight = false

	async function loadMissing(results: Result[]) {
		const fetchProjectBodies = options.fetchProjectBodies
		if (!fetchProjectBodies || inFlight) return
		const ids = [
			...new Set(
				results
					.filter(
						(result) =>
							!result.project_id.startsWith('cf-') &&
							!(result.gallery?.length ?? 0) &&
							!result.featured_gallery &&
							!bodyImages.has(result.project_id),
					)
					.map((result) => result.project_id),
			),
		]
		if (!ids.length) return
		inFlight = true
		try {
			const bodies = await fetchProjectBodies(ids)
			for (const [id, body] of Object.entries(bodies)) {
				const url = body?.match(MARKDOWN_IMAGE)?.[1] ?? null
				bodyImages.set(id, url)
				if (url) {
					loaded.value = { ...loaded.value, [id]: url }
				}
			}
		} catch {
			// The preview stays empty for these; the cards keep their icon colours.
		} finally {
			inFlight = false
		}
	}

	watch(
		[options.hits, options.enabled] as const,
		([results, enabled]) => {
			if (!enabled || !results?.length) return
			void loadMissing(results)
		},
		{ immediate: true },
	)

	function previewImageFor(result: Result): string | undefined {
		const fromGallery = result.gallery?.[0] ?? result.featured_gallery ?? undefined
		if (fromGallery) return fromGallery
		return loaded.value[result.project_id] || bodyImages.get(result.project_id) || undefined
	}

	return { previewImageFor }
}
