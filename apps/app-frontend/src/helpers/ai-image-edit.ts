/**
 * Настоящий редактор PNG для песочницы Портуса — «Python-Edit Tool» для
 * текстур: модель видит пиксели (карта цветов), правит их командами
 * (перекраска, заливка, обводка, масштаб пиксель-арта, повороты, наложение)
 * и получает файл обратно. Всё бинарное делается здесь — текстом PNG не
 * записать, и модель честно узнаёт об этом из подсказок.
 *
 * Декодирование и кодирование идут через canvas вебвью (OffscreenCanvas
 * там, где он есть, иначе обычный canvas), поэтому никаких внешних
 * зависимостей не добавляется, а размер и прозрачность сохраняются.
 */
import * as fs from '@tauri-apps/plugin-fs'

import { registerAiToolHandler } from './ai-assistant'
import { errorText } from './ai-error-text'
import { noteSandboxBinaryChange, sandboxAbsolutePath } from './ai-sandbox'

const NAMED_COLORS: Record<string, [number, number, number, number]> = {
	black: [0, 0, 0, 255],
	white: [255, 255, 255, 255],
	red: [255, 0, 0, 255],
	green: [0, 170, 0, 255],
	lime: [85, 255, 85, 255],
	blue: [0, 0, 255, 255],
	cyan: [0, 255, 255, 255],
	magenta: [255, 0, 255, 255],
	yellow: [255, 255, 0, 255],
	orange: [255, 165, 0, 255],
	purple: [128, 0, 128, 255],
	pink: [255, 105, 180, 255],
	gray: [128, 128, 128, 255],
	grey: [128, 128, 128, 255],
	lightgray: [192, 192, 192, 255],
	brown: [139, 69, 19, 255],
	transparent: [0, 0, 0, 0],
}

/** `#rgb`, `#rgba`, `#rrggbb`, `#rrggbbaa`, «прозрачный», названные цвета. */
function parseColor(token: string): [number, number, number, number] | null {
	const named = NAMED_COLORS[token.trim().toLowerCase()]
	if (named) return named
	const hex = token.trim().replace(/^#/, '')
	if (!/^[0-9a-fA-F]{3,8}$/.test(hex)) return null
	const expand = (part: string) => Number.parseInt(part.length === 1 ? part + part : part, 16)
	const channels = hex.match(/.{1,2}/g) ?? []
	if (hex.length === 3 || hex.length === 4) {
		const [r, g, b, a = 'f'] = hex.split('')
		return [expand(r), expand(g), expand(b), expand(a)]
	}
	if (channels.length === 3)
		return [expand(channels[0]), expand(channels[1]), expand(channels[2]), 255]
	if (channels.length === 4)
		return [expand(channels[0]), expand(channels[1]), expand(channels[2]), expand(channels[3])]
	return null
}

function rgbaKey(data: Uint8ClampedArray, offset: number): string {
	return `${data[offset]},${data[offset + 1]},${data[offset + 2]},${data[offset + 3]}`
}

function toHexRgba(r: number, g: number, b: number, a: number): string {
	const byte = (value: number) => value.toString(16).padStart(2, '0')
	return `#${byte(r)}${byte(g)}${byte(b)}${a < 255 ? byte(a) : ''}`
}

type Canvas2D = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D

type AnyCanvas = OffscreenCanvas | HTMLCanvasElement

function newCanvas(width: number, height: number): { canvas: AnyCanvas; ctx: Canvas2D } {
	if (typeof OffscreenCanvas === 'function') {
		const canvas = new OffscreenCanvas(width, height)
		return { canvas, ctx: canvas.getContext('2d') as Canvas2D }
	}
	const canvas = document.createElement('canvas')
	canvas.width = width
	canvas.height = height
	return { canvas, ctx: canvas.getContext('2d') as Canvas2D }
}

async function decodeImage(bytes: Uint8Array): Promise<ImageBitmap | HTMLImageElement> {
	const blob = new Blob([bytes.slice().buffer as ArrayBuffer], { type: 'image/png' })
	if (typeof createImageBitmap === 'function') {
		return await createImageBitmap(blob)
	}
	return await new Promise((resolve, reject) => {
		const image = new Image()
		image.onload = () => resolve(image)
		image.onerror = () => reject(new Error('PNG не читается'))
		image.src = URL.createObjectURL(blob)
	})
}

async function encodePng(canvas: AnyCanvas): Promise<Uint8Array> {
	if ('convertToBlob' in canvas) {
		const blob = await canvas.convertToBlob({ type: 'image/png' })
		return new Uint8Array(await blob.arrayBuffer())
	}
	const blob = await new Promise<Blob | null>((resolve) =>
		(canvas as HTMLCanvasElement).toBlob(resolve, 'image/png'),
	)
	if (!blob) throw new Error('PNG не собрался')
	return new Uint8Array(await blob.arrayBuffer())
}

function drawSource(
	ctx: Canvas2D,
	source: ImageBitmap | HTMLImageElement,
	x = 0,
	y = 0,
	width?: number,
	height?: number,
): void {
	ctx.imageSmoothingEnabled = false
	ctx.drawImage(source, x, y, width, height)
}

interface LoadedTexture {
	width: number
	height: number
	pixels: Uint8ClampedArray
}

/** Читает PNG из песочницы в пиксели: всё, что дальше, правит массив. */
async function loadTexture(path: string): Promise<LoadedTexture> {
	const bytes = new Uint8Array(await fs.readFile(path))
	const source = await decodeImage(bytes)
	const width = source.width
	const height = source.height
	const { ctx } = newCanvas(width, height)
	drawSource(ctx, source)
	const image = ctx.getImageData(0, 0, width, height)
	if ('close' in source && typeof source.close === 'function') source.close()
	return { width, height, pixels: image.data }
}

const MAP_CHARS = 'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789#@$%&*+=?'

/** Сетка пикселей с легендой цветов: модель наконец «видит» текстуру.
 * Крупные текстуры прореживаются, у мелких показан каждый пиксель. */
function pixelMap(texture: LoadedTexture, legendLimit = 16): string {
	const { width, height, pixels } = texture
	const cols = Math.min(width, 48)
	const rows = Math.min(height, 24)
	const stepX = width / cols
	const stepY = height / rows
	const counts = new Map<string, number>()
	for (let py = 0; py < height; py++) {
		for (let px = 0; px < width; px++) {
			const offset = (py * width + px) * 4
			if (pixels[offset + 3] === 0) {
				counts.set('transparent', (counts.get('transparent') ?? 0) + 1)
				continue
			}
			const key = rgbaKey(pixels, offset)
			counts.set(key, (counts.get(key) ?? 0) + 1)
		}
	}
	const ordered = [...counts.entries()].sort((a, b) => b[1] - a[1])
	const legend = new Map<string, string>()
	ordered.forEach(([key], index) => legend.set(key, MAP_CHARS[index] ?? '~'))
	const lines: string[] = []
	for (let row = 0; row < rows; row++) {
		let line = ''
		for (let col = 0; col < cols; col++) {
			const px = Math.min(width - 1, Math.floor(col * stepX))
			const py = Math.min(height - 1, Math.floor(row * stepY))
			const offset = (py * width + px) * 4
			if (pixels[offset + 3] === 0) {
				line += '·'
				continue
			}
			line += legend.get(rgbaKey(pixels, offset)) ?? '~'
		}
		lines.push(line)
	}
	const legendLines = ordered.slice(0, legendLimit).map(([key, count]) => {
		if (key === 'transparent') return `· = прозрачный (${count})`
		const [r, g, b, a] = key.split(',').map((part) => Number(part))
		return `${legend.get(key)} = ${toHexRgba(r, g, b, a)} (${count})`
	})
	const hidden = ordered.length - Math.min(ordered.length, legendLimit)
	return [
		`${width}×${height}${width > cols || height > rows ? ' (показано прорежено)' : ''}:`,
		...lines,
		legendLines.join(', '),
		hidden > 0 ? `…и ещё ${hidden} редких цветов = ~` : '',
	]
		.filter(Boolean)
		.join('\n')
}

function textureInfo(texture: LoadedTexture): string {
	const { width, height, pixels } = texture
	let colors = 0
	let transparent = 0
	const seen = new Set<string>()
	for (let offset = 0; offset < pixels.length; offset += 4) {
		if (pixels[offset + 3] === 0) {
			transparent++
			continue
		}
		seen.add(rgbaKey(pixels, offset))
	}
	colors = seen.size
	return `${width}×${height}, цветов: ${colors}, прозрачных пикселей: ${transparent}`
}

/** Числа из аргумента операции: «x,y,w,h», «#цвет,x,y», «допуск». */
function numbers(value: string, limit: number): number[] {
	return value
		.split(',')
		.map((part) => Number(part.trim()))
		.filter((part) => Number.isFinite(part))
		.slice(0, limit)
}

/** Ключ правки: каждая операция получает пиксели и возвращает новый массив. */
async function applyOperation(
	texture: LoadedTexture,
	op: string,
	value: string,
	helpers: {
		loadOther(path: string): Promise<{ width: number; height: number; pixels: Uint8ClampedArray }>
	},
): { pixels: Uint8ClampedArray; width: number; height: number; note?: string } | string {
	const { width, height, pixels } = texture
	switch (op) {
		case 'fill': {
			const color = parseColor(value.split(',')[0] ?? '')
			const rect = value
				.split(',')
				.slice(1)
				.map((part) => Number(part.trim()))
			if (!color || rect.length < 4 || rect.some((n) => !Number.isFinite(n))) {
				return 'fill: нужен формат цвет,x,y,w,h — например #ff0000,0,0,8,8'
			}
			const [x, y, w, h] = rect
			for (let py = Math.max(0, y); py < Math.min(height, y + h); py++) {
				for (let px = Math.max(0, x); px < Math.min(width, x + w); px++) {
					const offset = (py * width + px) * 4
					pixels[offset] = color[0]
					pixels[offset + 1] = color[1]
					pixels[offset + 2] = color[2]
					pixels[offset + 3] = color[3]
				}
			}
			return { pixels, width, height }
		}
		case 'swap': {
			const parts = value.split(',').map((part) => part.trim())
			const from = parseColor(parts[0] ?? '')
			const to = parseColor(parts[1] ?? '')
			const tolerance = Number(parts[2] ?? 0) || 0
			if (!from || !to) return 'swap: нужен формат старый_цвет,новый_цвет,допуск(0-120)'
			let changed = 0
			for (let offset = 0; offset < pixels.length; offset += 4) {
				const close =
					Math.abs(pixels[offset] - from[0]) <= tolerance &&
					Math.abs(pixels[offset + 1] - from[1]) <= tolerance &&
					Math.abs(pixels[offset + 2] - from[2]) <= tolerance &&
					Math.abs(pixels[offset + 3] - from[3]) <= tolerance
				if (!close) continue
				pixels[offset] = to[0]
				pixels[offset + 1] = to[1]
				pixels[offset + 2] = to[2]
				pixels[offset + 3] = to[3]
				changed++
			}
			return { pixels, width, height, note: `перекрашено ${changed} пикселей` }
		}
		case 'tint': {
			const parts = value.split(',').map((part) => part.trim())
			const color = parseColor(parts[0] ?? '')
			const strength = Math.max(0, Math.min(100, Number(parts[1]?.replace('%', '') ?? 50))) / 100
			if (!color) return 'tint: нужен формат цвет,сила% — например #88aaff,40%'
			for (let offset = 0; offset < pixels.length; offset += 4) {
				pixels[offset] = Math.round(pixels[offset] * (1 - strength) + color[0] * strength)
				pixels[offset + 1] = Math.round(pixels[offset + 1] * (1 - strength) + color[1] * strength)
				pixels[offset + 2] = Math.round(pixels[offset + 2] * (1 - strength) + color[2] * strength)
			}
			return { pixels, width, height }
		}
		case 'brightness':
		case 'contrast': {
			const percent = Number(value.trim())
			if (!Number.isFinite(percent)) return `${op}: нужен процент, например 20 или -15`
			const factor = (100 + percent) / 100
			for (let offset = 0; offset < pixels.length; offset += 4) {
				for (let channel = 0; channel < 3; channel++) {
					const raw = pixels[offset + channel]
					pixels[offset + channel] =
						op === 'brightness'
							? Math.max(0, Math.min(255, Math.round(raw * factor)))
							: Math.max(0, Math.min(255, Math.round((raw - 128) * factor + 128)))
				}
			}
			return { pixels, width, height }
		}
		case 'grayscale': {
			for (let offset = 0; offset < pixels.length; offset += 4) {
				const gray = Math.round(
					pixels[offset] * 0.299 + pixels[offset + 1] * 0.587 + pixels[offset + 2] * 0.114,
				)
				pixels[offset] = gray
				pixels[offset + 1] = gray
				pixels[offset + 2] = gray
			}
			return { pixels, width, height }
		}
		case 'invert': {
			for (let offset = 0; offset < pixels.length; offset += 4) {
				pixels[offset] = 255 - pixels[offset]
				pixels[offset + 1] = 255 - pixels[offset + 1]
				pixels[offset + 2] = 255 - pixels[offset + 2]
			}
			return { pixels, width, height }
		}
		case 'outline': {
			const color = parseColor(value.trim() || 'black')
			if (!color) return 'outline: нужен цвет обводки'
			const result = new Uint8ClampedArray(pixels)
			const solid = (x: number, y: number) =>
				x >= 0 && y >= 0 && x < width && y < height && pixels[(y * width + x) * 4 + 3] > 127
			for (let y = 0; y < height; y++) {
				for (let x = 0; x < width; x++) {
					const offset = (y * width + x) * 4
					if (result[offset + 3] > 0) continue
					const near = solid(x - 1, y) || solid(x + 1, y) || solid(x, y - 1) || solid(x, y + 1)
					if (!near) continue
					pixels[offset] = color[0]
					pixels[offset + 1] = color[1]
					pixels[offset + 2] = color[2]
					pixels[offset + 3] = color[3]
				}
			}
			return { pixels, width, height }
		}
		case 'overlay': {
			const parts = value.split(',').map((part) => part.trim())
			const otherPath = parts[0] ?? ''
			const x = Number(parts[1] ?? 0) || 0
			const y = Number(parts[2] ?? 0) || 0
			if (!otherPath) return 'overlay: нужен формат файл.png,x,y'
			const other = await helpers.loadOther(otherPath)
			const { ctx } = newCanvas(width, height)
			const base = ctx.createImageData(width, height)
			base.data.set(pixels)
			ctx.putImageData(base, 0, 0)
			const otherCanvas = newCanvas(other.width, other.height)
			const otherImage = otherCanvas.ctx.createImageData(other.width, other.height)
			otherImage.data.set(other.pixels)
			otherCanvas.ctx.putImageData(otherImage, 0, 0)
			drawSource(ctx, otherCanvas.canvas as unknown as CanvasImageSource, x, y)
			const merged = ctx.getImageData(0, 0, width, height)
			return { pixels: merged.data, width, height }
		}
		default:
			return `Операции «${op}» нет. Есть: info, pixels, new, fill, swap, tint, brightness, contrast, grayscale, invert, scale, crop, flip_x, flip_y, rotate, outline, overlay`
	}
}

/** Геометрические операции — через canvas: поворот, обрезка, масштаб. */
function reshape(
	source: ImageBitmap | HTMLImageElement,
	width: number,
	height: number,
	op: string,
	value: string,
): { canvas: AnyCanvas; width: number; height: number } | string {
	switch (op) {
		case 'scale': {
			const match = /^(\d+)\s*[x×]\s*(\d+)$/i.exec(value.trim())
			const times = /^(\d+)\s*[x×]$/i.exec(value.trim())
			let targetW = 0
			let targetH = 0
			if (match) {
				targetW = Number(match[1])
				targetH = Number(match[2])
			} else if (times) {
				targetW = width * Number(times[1])
				targetH = height * Number(times[1])
			} else {
				return 'scale: нужен размер 32x32 или кратность 2x (пиксель-арт — только целые кратные, иначе размытие)'
			}
			const { canvas, ctx } = newCanvas(targetW, targetH)
			drawSource(ctx, source, 0, 0, targetW, targetH)
			return { canvas, width: targetW, height: targetH }
		}
		case 'crop': {
			const [x, y, w, h] = numbers(value, 4)
			if ([x, y, w, h].some((n) => !Number.isFinite(n))) return 'crop: нужен формат x,y,w,h'
			if (x < 0 || y < 0 || w <= 0 || h <= 0 || x + w > width || y + h > height) {
				return `crop: прямоугольник ${x},${y},${w},${h} выходит за границы ${width}×${height}`
			}
			const { canvas, ctx } = newCanvas(w, h)
			ctx.drawImage(source, x, y, w, h, 0, 0, w, h)
			return { canvas, width: w, height: h }
		}
		case 'flip_x':
		case 'flip_y': {
			const { canvas, ctx } = newCanvas(width, height)
			ctx.save()
			if (op === 'flip_x') {
				ctx.translate(width, 0)
				ctx.scale(-1, 1)
			} else {
				ctx.translate(0, height)
				ctx.scale(1, -1)
			}
			ctx.drawImage(source, 0, 0)
			ctx.restore()
			return { canvas, width, height }
		}
		case 'rotate': {
			const degrees = Number(value.trim())
			if (![90, 180, 270].includes(degrees)) return 'rotate: только 90, 180 или 270'
			const swap = degrees === 90 || degrees === 270
			const targetW = swap ? height : width
			const targetH = swap ? width : height
			const { canvas, ctx } = newCanvas(targetW, targetH)
			ctx.save()
			ctx.translate(targetW / 2, targetH / 2)
			ctx.rotate((degrees * Math.PI) / 180)
			ctx.drawImage(source, -width / 2, -height / 2)
			ctx.restore()
			return { canvas, width: targetW, height: targetH }
		}
		default:
			return null as unknown as string
	}
}

const HELP = 'Формат: <<sandbox_image_edit|файл.png::операция::значение>>'

async function runImageEdit(args: string): Promise<string> {
	const first = args.indexOf('::')
	if (first < 0) return HELP
	const rel = args.slice(0, first).trim()
	const rest = args.slice(first + 2)
	const second = rest.indexOf('::')
	const op = (second < 0 ? rest : rest.slice(0, second)).trim().toLowerCase()
	const value = second < 0 ? '' : rest.slice(second + 2).trim()
	if (!rel || !op) return HELP
	if (!/\.png$/i.test(rel)) {
		return 'Редактор правит .png: распакуй пак (instance_unpack), правь assets/minecraft/textures/…, собери обратно (sandbox_pack)'
	}
	const path = await sandboxAbsolutePath(rel)

	// «new» создаёт чистый холст: файл может ещё не существовать.
	if (op === 'new') {
		const size = /^(\d+)\s*[x×]\s*(\d+)/i.exec(value.trim())
		if (!size) return 'new: нужен размер 16x16 и цвет (необязательно) — new::16x16::#ffffff'
		const width = Number(size[1])
		const height = Number(size[2])
		const color = parseColor(value.slice(size[0].length).trim() || 'transparent') ?? [0, 0, 0, 0]
		const { canvas, ctx } = newCanvas(width, height)
		if (color[3] > 0) {
			ctx.fillStyle = `rgba(${color[0]},${color[1]},${color[2]},${color[3] / 255})`
			ctx.fillRect(0, 0, width, height)
		}
		const bytes = await encodePng(canvas)
		await fs.writeFile(path, bytes)
		noteSandboxBinaryChange(rel, true)
		return `создана текстура ${rel} ${width}×${height}\n${pixelMap({
			width,
			height,
			pixels: ctx.getImageData(0, 0, width, height).data,
		})}`
	}

	let existed = true
	try {
		await fs.stat(path)
	} catch {
		existed = false
	}
	if (!existed) return `Файла ${rel} в песочнице нет: создай холст через new`

	const texture = await loadTexture(path)

	if (op === 'info') {
		return `${rel}: ${textureInfo(texture)}`
	}
	if (op === 'pixels') {
		return `${rel}\n${pixelMap(texture)}`
	}

	const loadOther = async (otherRel: string) =>
		loadTexture(await sandboxAbsolutePath(otherRel.trim()))

	let result: { pixels: Uint8ClampedArray; width: number; height: number; note?: string } | string
	if (
		[
			'fill',
			'swap',
			'tint',
			'brightness',
			'contrast',
			'grayscale',
			'invert',
			'outline',
			'overlay',
		].includes(op)
	) {
		result = await applyOperation(texture, op, value, { loadOther })
	} else if (['scale', 'crop', 'flip_x', 'flip_y', 'rotate'].includes(op)) {
		const source = await decodeImage(new Uint8Array(await fs.readFile(path)))
		const shaped = reshape(source, texture.width, texture.height, op, value)
		if (typeof shaped === 'string') return shaped
		const { canvas, width, height } = shaped
		const ctx = (
			'getContext' in canvas
				? (canvas as HTMLCanvasElement).getContext('2d')
				: (canvas as OffscreenCanvas).getContext('2d')
		) as Canvas2D
		const image = ctx.getImageData(0, 0, width, height)
		result = { pixels: image.data, width, height }
		if ('close' in source && typeof source.close === 'function') source.close()
	} else {
		result = await applyOperation(texture, op, value, { loadOther })
	}
	if (typeof result === 'string') return result

	const { canvas, ctx } = newCanvas(result.width, result.height)
	const imageData = ctx.createImageData(result.width, result.height)
	imageData.data.set(result.pixels)
	ctx.putImageData(imageData, 0, 0)
	const bytes = await encodePng(canvas)
	await fs.writeFile(path, bytes)
	noteSandboxBinaryChange(rel, false)

	const changed = `${rel}: операция ${op} применена, теперь ${result.width}×${result.height}${result.note ? `, ${result.note}` : ''}`
	return result.width * result.height <= 64 * 64
		? `${changed}\n${pixelMap({ width: result.width, height: result.height, pixels: result.pixels })}`
		: changed
}

registerAiToolHandler(async (tool, args) => {
	if (tool !== 'sandbox_image_edit') return null
	try {
		return await runImageEdit(args)
	} catch (error) {
		return `Правка текстуры не удалась: ${errorText(error).slice(0, 240)}`
	}
})
