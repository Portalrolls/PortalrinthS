import {
	cloneVNode,
	Comment,
	defineComponent,
	Fragment,
	h,
	mergeProps,
	type Component,
	type FunctionalComponent,
	type Slots,
	type VNode,
} from 'vue'

export type RenderPart = { props: Record<string, unknown>; children: FunctionalComponent }
export type PartProps<T> = T extends new (...args: never[]) => { $props: infer P }
	? P & { className?: string }
	: never

/** Preserve the SDK part's slots, v-model, listeners and element attributes. */
export function styledPart<T extends Component>(
	name: string,
	part: T,
	classes: string,
	extra: Record<string, unknown> = {},
) {
	return defineComponent(
		(_: PartProps<T>, { attrs, slots }) =>
			() => {
				const { className, ...rest } = attrs
				return h(
					part as Component,
					mergeProps({ class: [classes, className], ...extra }, rest),
					slots,
				)
			},
		{ name, inheritAttrs: false },
	)
}

/** Template v-for and v-if leave fragments and comments between the actual controls. */
export function elements(children: VNode[] = []): VNode[] {
	return children.flatMap((v) => {
		if (v.type === Comment) return []
		if (v.type === Fragment && Array.isArray(v.children)) return elements(v.children as VNode[])
		return [v]
	})
}

export function renderChild(slots: Slots, props: Record<string, unknown>) {
	const children = elements(slots.default?.())
	if (children.length !== 1) throw new Error('asChild requires a single element.')
	return cloneVNode(children[0], props, true)
}
