<script setup lang="ts">
/**
 * Флаги языков, отрисованные инлайн-SVG вместо картинок с flagcdn.com.
 * flagcdn живёт на Fastly, который недоступен из части сетей — из-за этого
 * в панели языков пропадали все иконки. Локальные упрощённые флаги работают
 * всегда, включая офлайн-запуск.
 */
import { computed } from 'vue'

const props = defineProps<{ tag: string }>()

/** Особые соответствия тега локали региону флага. */
const REGION_OVERRIDES: Record<string, string> = {
	'es-419': 'mx',
	'sr-CS': 'rs',
}

const region = computed(() => {
	const override = REGION_OVERRIDES[props.tag]
	if (override) return override
	return (props.tag.split('-').at(-1) ?? '').toLowerCase()
})

/** Сколько частей занимает каждая полоса. */
function stripes(colors: string[], vertical = false): string {
	const total = vertical ? 24 : 18
	const step = total / colors.length
	return colors
		.map((fill, i) =>
			vertical
				? `<rect x="${(i * step).toFixed(2)}" y="0" width="${step.toFixed(2)}" height="18" fill="${fill}"/>`
				: `<rect x="0" y="${(i * step).toFixed(2)}" width="24" height="${step.toFixed(2)}" fill="${fill}"/>`,
		)
		.join('')
}

/** Скандинавский крест со смещением к древку. */
function nordicCross(bg: string, cross: string, thickness = 3.4, offset = 7): string {
	return (
		(bg ? `<rect width="24" height="18" fill="${bg}"/>` : '') +
		`<rect x="${offset}" y="0" width="${thickness}" height="18" fill="${cross}"/>` +
		`<rect x="0" y="${(18 - thickness) / 2}" width="24" height="${thickness}" fill="${cross}"/>`
	)
}

function starPoints(cx: number, cy: number, outer: number): string {
	const inner = outer * 0.382
	const pts: string[] = []
	for (let i = 0; i < 10; i++) {
		const radius = i % 2 === 0 ? outer : inner
		const angle = -Math.PI / 2 + (i * Math.PI) / 5
		pts.push(
			`${(cx + radius * Math.cos(angle)).toFixed(2)},${(cy + radius * Math.sin(angle)).toFixed(2)}`,
		)
	}
	return pts.join(' ')
}

function star(cx: number, cy: number, outer: number, fill: string): string {
	return `<polygon points="${starPoints(cx, cy, outer)}" fill="${fill}"/>`
}

const FLAG_SVGS: Record<string, string> = {
	/* Чехия */
	cz: stripes(['#ffffff', '#d7141a']) + `<polygon points="0,0 11,9 0,18" fill="#11457e"/>`,
	/* Дания */
	dk: nordicCross('#c8102e', '#ffffff'),
	/* Швейцария */
	ch:
		`<rect width="24" height="18" fill="#da291c"/>` +
		`<rect x="9.7" y="4" width="4.6" height="10" fill="#ffffff"/>` +
		`<rect x="7" y="6.7" width="10" height="4.6" fill="#ffffff"/>`,
	/* Германия */
	de: stripes(['#000000', '#dd0000', '#ffce00']),
	/* США */
	us:
		`<rect width="24" height="18" fill="#b22234"/>` +
		[1, 3, 5, 7, 9, 11]
			.map(
				(i) =>
					`<rect x="0" y="${(i * (18 / 13)).toFixed(2)}" width="24" height="${(18 / 13).toFixed(2)}" fill="#ffffff"/>`,
			)
			.join('') +
		`<rect width="10.4" height="9" fill="#3c3b6e"/>`,
	/* Мексика (и es-419) */
	mx: stripes(['#006847', '#ffffff', '#ce1126'], true),
	/* Испания */
	es:
		`<rect width="24" height="18" fill="#aa151b"/>` +
		`<rect x="0" y="4.5" width="24" height="9" fill="#f1bf00"/>`,
	/* Финляндия */
	fi: nordicCross('#ffffff', '#003580'),
	/* Филиппины */
	ph:
		`<rect width="24" height="9" fill="#0038a8"/>` +
		`<rect y="9" width="24" height="9" fill="#ce1126"/>` +
		`<polygon points="0,0 10,9 0,18" fill="#ffffff"/>` +
		star(3.4, 9, 1.9, '#fcd116'),
	/* Франция */
	fr: stripes(['#002395', '#ffffff', '#ed2939'], true),
	/* Израиль */
	il:
		`<rect width="24" height="18" fill="#ffffff"/>` +
		`<rect y="2.2" width="24" height="2.2" fill="#0038b8"/>` +
		`<rect y="13.6" width="24" height="2.2" fill="#0038b8"/>` +
		`<polygon points="12,5.6 15.2,11.2 8.8,11.2" fill="none" stroke="#0038b8" stroke-width="1"/>` +
		`<polygon points="12,12.4 8.8,6.8 15.2,6.8" fill="none" stroke="#0038b8" stroke-width="1"/>`,
	/* Венгрия */
	hu: stripes(['#cd2a3e', '#ffffff', '#436f4d']),
	/* Индонезия */
	id: stripes(['#ce1126', '#ffffff']),
	/* Италия */
	it: stripes(['#009246', '#ffffff', '#ce2b37'], true),
	/* Япония */
	jp: `<rect width="24" height="18" fill="#ffffff"/><circle cx="12" cy="9" r="4.6" fill="#bc002d"/>`,
	/* Южная Корея */
	kr:
		`<rect width="24" height="18" fill="#ffffff"/>` +
		`<path d="M 8.4 9 A 3.6 3.6 0 0 1 15.6 9 Z" fill="#cd2e3a"/>` +
		`<path d="M 8.4 9 A 3.6 3.6 0 0 0 15.6 9 Z" fill="#0047a0"/>` +
		`<rect x="3.4" y="3.4" width="3.4" height="0.9" fill="#000000" transform="rotate(33 5.1 3.85)"/>` +
		`<rect x="3.4" y="5" width="3.4" height="0.9" fill="#000000" transform="rotate(33 5.1 5.45)"/>` +
		`<rect x="17.2" y="13.7" width="3.4" height="0.9" fill="#000000" transform="rotate(33 18.9 14.15)"/>` +
		`<rect x="17.2" y="15.3" width="3.4" height="0.9" fill="#000000" transform="rotate(33 18.9 15.75)"/>`,
	/* Малайзия */
	my:
		`<rect width="24" height="18" fill="#cc0001"/>` +
		[1, 3, 5, 7, 9, 11]
			.map(
				(i) =>
					`<rect y="${(i * (18 / 14)).toFixed(2)}" width="24" height="${(18 / 14).toFixed(2)}" fill="#ffffff"/>`,
			)
			.join('') +
		`<rect width="12" height="10.3" fill="#010066"/>` +
		`<circle cx="4.6" cy="5.1" r="2.6" fill="#ffcc00"/>` +
		`<circle cx="5.6" cy="5.1" r="2.1" fill="#010066"/>` +
		star(8.6, 5.1, 1.7, '#ffcc00'),
	/* Нидерланды */
	nl: stripes(['#ae1c28', '#ffffff', '#21468b']),
	/* Норвегия */
	no: nordicCross('#ba0c2f', '#ffffff', 4.2, 6.4) + nordicCross('transparent', '#00205b', 2, 7.5),
	/* Польша */
	pl: stripes(['#ffffff', '#dc143c']),
	/* Бразилия */
	br:
		`<rect width="24" height="18" fill="#009c3b"/>` +
		`<polygon points="12,2.5 21.5,9 12,15.5 2.5,9" fill="#ffdf00"/>` +
		`<circle cx="12" cy="9" r="3.4" fill="#002776"/>`,
	/* Португалия */
	pt:
		`<rect width="24" height="18" fill="#ff0000"/>` +
		`<rect width="9.6" height="18" fill="#006600"/>` +
		`<circle cx="9.6" cy="9" r="3" fill="#ffff00"/>`,
	/* Румыния */
	ro: stripes(['#002b7f', '#fcd116', '#ce1126'], true),
	/* Россия */
	ru: stripes(['#ffffff', '#0039a6', '#d52b1e']),
	/* Сербия */
	rs: stripes(['#c6363c', '#0c4076', '#ffffff']),
	/* Швеция */
	se: nordicCross('#006aa7', '#fecc02'),
	/* Таиланд */
	th:
		`<rect width="24" height="18" fill="#a51931"/>` +
		`<rect y="3" width="24" height="12" fill="#f4f5f8"/>` +
		`<rect y="6" width="24" height="6" fill="#2d2a4a"/>`,
	/* Турция */
	tr:
		`<rect width="24" height="18" fill="#e30a17"/>` +
		`<circle cx="9.4" cy="9" r="4.4" fill="#ffffff"/>` +
		`<circle cx="10.8" cy="9" r="3.5" fill="#e30a17"/>` +
		star(15.6, 9, 2, '#ffffff'),
	/* Украина */
	ua: stripes(['#005bbb', '#ffd500']),
	/* Вьетнам */
	vn: `<rect width="24" height="18" fill="#da251d"/>` + star(12, 9, 4.4, '#ffff00'),
	/* Китай */
	cn: `<rect width="24" height="18" fill="#de2910"/>` + star(5.2, 5.4, 3, '#ffde00'),
	/* Тайвань */
	tw:
		`<rect width="24" height="18" fill="#fe0000"/>` +
		`<rect width="12" height="9" fill="#000095"/>` +
		`<circle cx="6" cy="4.5" r="2.2" fill="#ffffff"/>`,
}

const svg = computed(() => FLAG_SVGS[region.value] ?? '')
</script>

<template>
	<svg viewBox="0 0 24 18" aria-hidden="true" preserveAspectRatio="xMidYMid slice" v-html="svg" />
</template>

<style scoped>
svg {
	display: block;
	flex-shrink: 0;
	border-radius: 0.25rem;
	box-shadow: 0 0 0 1px rgb(0 0 0 / 0.15);
	background: var(--color-bg);
}
</style>
