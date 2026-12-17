// Vue port of Liquid Glass UI by Bilal Abdullah Gürşen (MIT)
// https://github.com/bilalgursen/liquid-glass
// Slide motion based on Arc UI's Carousel (uiarc.dev/components/carousel, MIT, © Arc UI).
// Dots based on Chánh Đại's Apple Carousel (chanhdai.com/components/apple-carousel, MIT).
import {
  Carousel,
  CarouselContent,
  CarouselIndicator,
  CarouselIndicatorGroup,
  CarouselItem,
  CarouselNext,
  CarouselPlayToggle,
  CarouselPrevious,
  CarouselViewport,
  createCarouselController,
  type CarouselController,
  type CarouselItemState,
} from '@ui-sdk/vue/carousel'
import {
  computed, defineComponent, h, inject, mergeProps, onMounted, onUpdated, provide, ref, shallowRef, watch,
  type Component, type ComponentPublicInstance, type ComputedRef, type CSSProperties, type HTMLAttributes, type InjectionKey, type PropType,
} from 'vue'
import { useGlassStyles } from './glass-layer'
import { drawDom } from './dom-snapshot'
import { BUD, SPRINGS, getGlassEngine, stepSpring, type Spring } from './engine'
import { GlassButton } from './glass-button'
import { GlassLayer, followGlass, type GlassDroplet, type GlassMaterial } from './glass-layer'

export { createCarouselController }

/** The look, in numbers (Arc UI's Carousel). */
export const CAROUSEL = {
  /** A slide one whole step from the middle: its scale and its opacity. Further ones stay there. */
  scale: 0.9,
  dim: 0.5,
  /** A dot and the current one's bar: their width (px), and how long and on what curve one becomes the other (Chánh Đại's Apple Carousel). */
  dot: 8,
  bar: 24,
  /** The same in a carousel narrower than `narrow` (px), where the controls are 32 px and not 48. */
  small: { dot: 6, bar: 18 },
  narrow: 420,
  morph: '400ms cubic-bezier(0.645, 0.045, 0.355, 1)',
  /** A press that moves less than this (px) is a tap: on a neighbour, it brings that slide to the middle. */
  slop: 6,
  /** The ends of the window, where the slides blur and fade: how wide each is, the blur at the very edge (px), and in how many layers it gets there. (`fade` on GlassCarouselSlides takes the first two in an object; tried out in /carousel-lab.) */
  edge: 'min(20cqw, 240px)',
  blur: 16,
  layers: 4,
  /**
   * The glass on the ends (`bend`), in shares of a slide's width. The law is that of HorizonX's
   * Glass Edge Slider; the numbers are ours, set in /carousel-lab on 2026-12-10 (theirs: push
   * 0.38, reach 0.132, swell 0.31, swellReach 0.157, bow 0.04, and no split): a long, soft push,
   * a little stronger along the middle line, a lighter swell over a longer way, and the colours parted a quarter wider than the push.
   * How far the edge pushes what is under it towards the middle (`push`) and over what length that
   * falls to 1/e (`reach`); how much taller a slide is at the very edge (`swell`) and that one's
   * length (`swellReach`); how much stronger the push is along the middle line than at the slides'
   * top and bottom (`bow`); and how deep the glass is, in reaches (`depth`): there the bend is
   * nothing. A window with less room beside its middle slide than
   * that gets a shallower glass of the same shape. `split` is ours: how far the glass parts the
   * colours, as a share of the push (red is pushed that much more, blue that much less; 0: not at
   * all). Tuned in /carousel-lab.
   */
  bend: { push: 2, reach: 2, swell: 0.095, swellReach: 0.89, bow: 0.31, depth: 3.15, split: 1.255 },
  /** How long the slides go on being read after the last time they were seen to move (ms): a spring's slow end falls within it. */
  watch: 240,
  /**
   * How softly the row comes to a slide it was sent to (a dot, a neighbour tapped, an arrow key,
   * the rotation): a critically damped spring of this many rad/s, which is the step of HorizonX's
   * Glass Edge Slider, read off its running preview on 2026-12-10 (the place it hands its shader,
   * frame by frame over three steps: 5.0 fits it to 0.0004 of a card). UI SDK's own spring to a
   * slide is 18.5 (a response of 0.34 s) and is not ours to set, so the row is only shown gliding: see GlassCarouselSlides.
   * A drag let go keeps UI SDK's spring.
   */
  glide: 5,
  /**
   * How the play button and the pill of dots arrive, the first time the carousel is seen: one
   * body, from `rise` px below, on `spring`; once that has `part` of its way left (0–1), the
   * button buds off the pill's end. That part is GlassSearch's, to the number: the
   * engine's BUD and SPRINGS.bud*, and how the icon comes with the droplet (`icon`: it begins
   * when the droplet is `from` of the way out and is all there at `to`, fading up, growing from
   * `scale` × its size and clearing out of `blur` px).
   */
  arrive: { rise: 40, spring: { omega: 10, zeta: 0.8 }, part: 0.15, icon: { from: 0.7, to: 0.99, scale: 0.4, blur: 7 } },
}

export type GlassCarouselProps = {
  className?: string
  /**
   * A slide's width, as a CSS length (default `min(72cqw, 308px)`; `cqw` is a share of the
   * carousel's width). In a vertical carousel it is a slide's height (default `min(60cqh, 308px)`;
   * `cqh` is a share of the carousel's height).
   */
  slideSize?: string
  /** How tall a vertical carousel is, as a CSS length (default `32rem`; `100%` fills what it is in). A horizontal one is as tall as its slides. */
  height?: string
} & Omit<InstanceType<typeof Carousel>['$props'], 'children' | 'className' | 'render' | 'align' | 'slidesPerPage'>

export type GlassCarouselSlidesProps = {
  /** The window onto the slides (its corners: `rounded-[20px]` by default). */
  className?: string
  /** The row of slides inside it (the gap between two: `gap-4` by default). */
  contentClassName?: string
  /**
   * The slides go out of focus and fade away at the window's two ends (default true). `false`
   * cuts them off. An object changes how wide an end is (`edge`, a CSS length: `cqw` is a share
   * of the carousel's own width) and how blurred a slide is at the very edge (`blur`, px; 0: the
   * ends only fade).
   */
  fade?: boolean | { edge?: string; blur?: number }
  /**
   * Thick glass on the window's two ends, which bends the slides that pass under it; the blur and
   * the fade lie over it (default false). `true` is the kit's glass (`CAROUSEL.bend`); an object
   * changes some of its numbers.
   */
  bend?: boolean | Partial<typeof CAROUSEL.bend>
} & Omit<InstanceType<typeof CarouselViewport>['$props'], 'children' | 'className' | 'render'>

export type GlassCarouselItemProps = {
  /** What the slide shows, or a function of its state: its `index`, whether it is `active` (the current one) and `inView`. */
  className?: string
} & Omit<InstanceType<typeof CarouselItem>['$props'], 'children' | 'className' | 'render'>

export type GlassCarouselControlsProps = {
  /** The controls, when you write them yourself. Left out: play (when the carousel has an `interval`), the dots, previous and next. */
  className?: string
} & Omit<HTMLAttributes, 'children' | 'className'>

type Disc = {
  className?: string
  /** The button's glass: `clear` bends the page behind it, `tinted` takes its colour from your `bg-*` class (default `clear`). */
  material?: GlassMaterial
  /** Clear glass: how much tint covers the page behind it (0–1). */
  tint?: number
}

export type GlassCarouselIndicatorsProps = Disc & {
  /** How many slides there are, for the first paint on the server: the carousel knows only once it has measured them. */
  count?: number
  /** Names a slide's dot for screen readers (default `Slide 1`, `Slide 2`…). */
  label?: (slide: number) => string
} & Omit<InstanceType<typeof CarouselIndicatorGroup>['$props'], 'children' | 'className' | 'render'>

export type GlassCarouselStepProps = Disc & Omit<InstanceType<typeof CarouselPrevious>['$props'], 'children' | 'className' | 'render'>

export type GlassCarouselPlayProps = Disc & {
  /** What the button is called while the carousel stands still and while it turns (default `Start slide rotation`, `Pause slide rotation`). */
  labels?: { play: string; pause: string }
} & Omit<InstanceType<typeof CarouselPlayToggle>['$props'], 'children' | 'className' | 'render'>

const Arrival: InjectionKey<ComputedRef<GlassDroplet>> = Symbol('GlassCarouselArrival')
type SharedState = { controller: CarouselController; rotates: boolean; vertical: boolean }
const Shared: InjectionKey<ComputedRef<SharedState>> = Symbol('GlassCarousel')
const className = { type: String, default: '' }

/** The window fades to nothing over each end, `edge` wide (the top and the bottom of a vertical one). */
const fadeOf = (edge: string, vertical: boolean) => `linear-gradient(to ${vertical ? 'bottom' : 'right'}, transparent, black ${edge}, black calc(100% - ${edge}), transparent)`

// A vertical carousel (UI SDK's data-orientation on the carousel and its window): the same rules
// turned. The window is cut for the glass from its top and bottom, a dot grows into its bar
// downwards, the fill runs down the bar, and the small dots are for a carousel short of height. (They come after the rules they turn, and name the
// carousel, so they win where both apply.)
const UPRIGHT = '[data-glass-carousel][data-orientation=vertical]'
const UPRIGHT_CSS = `[data-glass-carousel-bent]>[data-glass-carousel-window][data-orientation=vertical]{-webkit-mask-image:linear-gradient(to bottom,transparent var(--b),black var(--m),black calc(100% - var(--m)),transparent calc(100% - var(--b)));mask-image:linear-gradient(to bottom,transparent var(--b),black var(--m),black calc(100% - var(--m)),transparent calc(100% - var(--b)))}
${UPRIGHT} [data-glass-carousel-dot]>span{width:${CAROUSEL.dot}px;height:${CAROUSEL.dot}px;transition-property:height,background-color}
${UPRIGHT} [data-glass-carousel-dot][data-selected]>span{width:${CAROUSEL.dot}px;height:${CAROUSEL.bar}px}
@container (max-height:${CAROUSEL.narrow}px){${UPRIGHT} [data-glass-carousel-dot]>span{width:${CAROUSEL.small.dot}px;height:${CAROUSEL.small.dot}px}${UPRIGHT} [data-glass-carousel-dot][data-selected]>span{width:${CAROUSEL.small.dot}px;height:${CAROUSEL.small.bar}px}}
${UPRIGHT} [data-glass-carousel-fill]{transform:scaleY(0);transform-origin:50% 0}
${UPRIGHT} [data-glass-carousel-dot][data-selected] [data-glass-carousel-fill]{transform:scaleY(1)}
@keyframes glass-carousel-fill-down{from{transform:scaleY(0)}}
${UPRIGHT}[data-playing] [data-glass-carousel-dot][data-selected] [data-glass-carousel-fill]{animation-name:glass-carousel-fill-down}
[data-glass-carousel-arriving]{opacity:0}
[data-glass-carousel-buds=dots] [data-glass-carousel-play],[data-glass-carousel-buds=steps] [data-glass-carousel-step]{opacity:0}
[data-glass-carousel]:not([data-playing]) [data-glass-carousel-bud-pause],[data-glass-carousel][data-playing] [data-glass-carousel-bud-play]{display:none}
@media (prefers-reduced-motion:reduce){${UPRIGHT} [data-glass-carousel-dot]>span{transition-property:background-color}}
`

// The current dot is a bar, and its fill runs along it from its start while the carousel turns by
// itself, over the time a slide is shown (UI SDK's --carousel-interval on the carousel); it waits
// while the turning is paused (the pointer over the carousel, the tab hidden), and a carousel
// that stands still shows the bar full. The slides are written by GlassCarouselSlides; before it
// has read them once (the server's paint) the neighbours are already small and dim.
const CAROUSEL_CSS = `
[data-glass-carousel-face]{transform-origin:50% 50%;will-change:scale,opacity}
[data-glass-carousel-item]:not([data-active])>[data-glass-carousel-face]{scale:${CAROUSEL.scale};opacity:${CAROUSEL.dim}}
[data-glass-carousel-item] img{-webkit-user-drag:none}
[data-glass-carousel-bent]>[data-glass-carousel-window]{--b:var(--glass-carousel-bend);--m:var(--glass-carousel-meet);-webkit-mask-image:linear-gradient(to right,transparent var(--b),black var(--m),black calc(100% - var(--m)),transparent calc(100% - var(--b)));mask-image:linear-gradient(to right,transparent var(--b),black var(--m),black calc(100% - var(--m)),transparent calc(100% - var(--b)))}
[data-glass-carousel-glass]{visibility:hidden}
[data-glass-carousel-bent]>[data-glass-carousel-glass]{visibility:visible}
[data-glass-carousel-dot]>span{width:${CAROUSEL.dot}px;transition:width ${CAROUSEL.morph},background-color 150ms ease}
[data-glass-carousel-dot][data-selected]>span{width:${CAROUSEL.bar}px}
@container (max-width:${CAROUSEL.narrow}px){[data-glass-carousel-dot]>span{width:${CAROUSEL.small.dot}px}[data-glass-carousel-dot][data-selected]>span{width:${CAROUSEL.small.bar}px}}
[data-glass-carousel-fill]{transform:scaleX(0);transform-origin:0 50%}
[dir=rtl] [data-glass-carousel-fill]{transform-origin:100% 50%}
[data-glass-carousel-dot][data-selected] [data-glass-carousel-fill]{transform:scaleX(1)}
@keyframes glass-carousel-fill{from{transform:scaleX(0)}}
[data-glass-carousel][data-playing] [data-glass-carousel-dot][data-selected] [data-glass-carousel-fill]{animation:glass-carousel-fill var(--carousel-interval,5000ms) linear both}
[data-glass-carousel][data-paused] [data-glass-carousel-fill]{animation-play-state:paused!important}
@media (prefers-reduced-motion:reduce){[data-glass-carousel-fill]{animation:none!important}[data-glass-carousel-dot]>span{transition:background-color 150ms ease}}
${UPRIGHT_CSS}`

/** The side room that puts a slide in the middle of the carousel; the controls line up with that slide's edges. */
const ROOM = 'px-[calc((100cqw-var(--glass-carousel-slide))/2)]'
/** The same above and below, in a vertical carousel. */
const ROOM_UPRIGHT = 'py-[calc((100cqh-var(--glass-carousel-slide))/2)]'


export const GlassCarousel = defineComponent({
  name: 'GlassCarousel',
  // Vue filters model listeners from automatic fallthrough for declared props.
  // Forward them to the SDK alongside all other native and carousel events.
  inheritAttrs: false,
  props: {
    className,
    orientation: { type: String as PropType<'vertical' | 'horizontal'>, default: 'horizontal' },
    controller: Object as PropType<CarouselController>,
    height: { type: String, default: '32rem' },
    slideSize: String,
    playing: { type: Boolean, default: undefined },
    defaultPlaying: { type: Boolean, default: undefined },
    interval: Number,
    modelValue: Number,
    page: Number,
    defaultPage: Number,
  },
  setup(props, { slots, attrs }) {
    useGlassStyles('liquid-glass-carousel', CAROUSEL_CSS)
    const own = createCarouselController()
    const shared = computed(() => ({
      controller: props.controller ?? own,
      rotates: props.interval !== undefined || props.playing !== undefined || !!props.defaultPlaying,
      vertical: props.orientation === 'vertical',
    }))
    provide(Shared, shared)
    return () => {
      const { orientation, playing, defaultPlaying, interval, modelValue, page, defaultPage, className, height, slideSize } = props
      const { vertical, controller } = shared.value
      return h(Carousel, mergeProps({
        'data-glass-carousel': '', align: 'center',
        orientation, controller, playing, defaultPlaying, interval, modelValue, page, defaultPage,
        class: vertical ? `flex w-full min-w-0 gap-4 [container-type:size] ${className}` : `@container grid w-full min-w-0 grid-cols-[minmax(0,1fr)] gap-4 ${className}`,
        style: {
          height: vertical ? height : undefined,
          '--glass-carousel-slide': slideSize ?? (vertical ? 'min(60cqh, 308px)' : 'min(72cqw, 308px)'),
        },
      }, attrs), slots)
    }
  },
})

function edgeBlur(side: 'left' | 'right' | 'top' | 'bottom', edge: string, blur: number) {
  const upright = side === 'top' || side === 'bottom'
  return h('div', {
    'aria-hidden': true,
    class: `pointer-events-none absolute ${upright ? 'inset-x-0' : 'inset-y-0'} hidden select-none sm:block`,
    style: { [side]: 0, [upright ? 'height' : 'width']: edge },
  }, Array.from({ length: CAROUSEL.layers }, (_, i) => {
    const mask = `linear-gradient(to ${side}, transparent ${(i / CAROUSEL.layers) * 100}%, black ${((i + 1) / CAROUSEL.layers) * 100}%)`
    const filter = `blur(${blur / 2 ** (CAROUSEL.layers - 1 - i)}px)`
    return h('div', { class: 'absolute inset-0', style: { maskImage: mask, WebkitMaskImage: mask, backdropFilter: filter, WebkitBackdropFilter: filter } })
  }))
}

/** The most slides the glass at the ends draws (a uniform array's length). */
const BENT = 16
/** The share of the glass's depth, at its inner end, over which it fades into the slides themselves. */
const MEET = 0.4
/** Clear room around a slide's picture among the others (device px), so one never shows in its neighbour's blur. */
const GUTTER = 8

const BEND_VERTEX = `#version 300 es
in vec2 p;
void main(){gl_Position=vec4(p,0.,1.);}`

// A point of the glass shows the page at another point: pushed towards the window's middle by an
// amount that falls off exponentially from the edge (so much at the edge itself that the picture
// turns over there), and nearer the middle line, so what is under the edge looks taller. Both are
// brought to exactly nothing at the glass's inner end (uDepth). Then: which slide is at that
// point, and its picture's colour there. In a vertical carousel (uTurn) the edges are the top and
// the bottom: the same sums with the two axes changed over, and changed back to look a slide up.
const BEND_FRAGMENT = `#version 300 es
precision highp float;
uniform vec2 uOrigin,uWindow,uAtlas,uCell;
uniform float uRatio,uCanvas,uDepth,uMeet,uPush,uReach,uSwell,uSwellReach,uBow,uCols,uSplit,uTurn;
uniform int uCount;
uniform vec4 uBox[${BENT}];
uniform vec2 uLook[${BENT}];
uniform sampler2D uPictures;
out vec4 o;
float fall(float d,float l){float e=exp(-uDepth/l);return max(0.,(exp(-d/l)-e)/(1.-e));}
vec4 slide(vec2 s,vec2 gx,vec2 gy){
for(int i=0;i<${BENT};i++){
if(i>=uCount)break;
vec4 b=uBox[i];
vec2 l=(s-b.xy)/b.zw;
if(abs(l.x)<1.&&abs(l.y)<1.){
float n=uLook[i].y;
vec2 cell=vec2(mod(n,uCols),floor(n/uCols))*(uCell+${GUTTER * 2}.)+${GUTTER}.;
vec2 k=uCell/(2.*b.zw)/uAtlas;
return textureGrad(uPictures,(cell+(l*.5+.5)*uCell)/uAtlas,gx*k,gy*k)*uLook[i].x;}}
return vec4(0.);}
vec2 turn(vec2 a){return uTurn>.5?a.yx:a;}
void main(){
vec2 at=turn(uOrigin+vec2(gl_FragCoord.x,uCanvas-gl_FragCoord.y)/uRatio);
float left=at.x,right=uWindow.x-at.x,mid=uWindow.y*.5;
float yn=clamp((at.y-mid)/(mid*1.3),-1.,1.);
float push=uPush*(1.+uBow*(1.-yn*yn))*(fall(left,uReach)-fall(right,uReach));
float swell=1.+uSwell*(fall(left,uSwellReach)+fall(right,uSwellReach));
vec2 s=turn(vec2(at.x+push,mid+(at.y-mid)/swell));
vec2 gx=dFdx(s),gy=dFdy(s);
vec4 c=slide(s,gx,gy);
if(uSplit>0.){
// (Each colour from its own place: red pushed further, blue less. Only where there is a slide
// at the point itself, and as solid as it is there: a colour that finds no slide at its own
// place keeps the point's, so no patch of one colour lies on the page beside a slide.)
vec2 far=turn(vec2(push*uSplit,0.));
vec4 r=slide(s+far,gx,gy),b=slide(s-far,gx,gy);
if(c.a>0.)c=vec4(r.a>0.?r.r/r.a*c.a:c.r,c.g,b.a>0.?b.b/b.a*c.a:c.b,c.a);}
// Past where the bend ends the glass hands over to the page: the slides come in under it (a mask,
// m) and the glass goes out by as much as keeps the two together exactly as solid as a slide is.
float m=clamp((min(left,right)-uDepth)/max(uMeet-uDepth,1.),0.,1.);
c*=(1.-m)/max(1.-c.a*m,1e-4);
o=c;}`

type Bent = { x: number; y: number; w: number; h: number; scale: number; opacity: number }

/** What the shader is handed at every draw, by name: each one's place in the program is looked up once. */
const BEND_UNIFORMS = ['uOrigin', 'uWindow', 'uAtlas', 'uCell', 'uRatio', 'uCanvas', 'uDepth', 'uMeet', 'uPush', 'uReach', 'uSwell', 'uSwellReach', 'uBow', 'uSplit', 'uTurn', 'uCols', 'uCount', 'uBox', 'uLook'] as const

/** One end's program, and the texture the slides' pictures go to, on that end's context. */
function buildBend(gl: WebGL2RenderingContext) {
  const program = gl.createProgram()
  for (const [type, source] of [
    [gl.VERTEX_SHADER, BEND_VERTEX],
    [gl.FRAGMENT_SHADER, BEND_FRAGMENT],
  ] as const) {
    const shader = gl.createShader(type)
    if (!shader) return null
    gl.shaderSource(shader, source)
    gl.compileShader(shader)
    gl.attachShader(program, shader)
    // (It goes with the program.)
    gl.deleteShader(shader)
  }
  gl.linkProgram(program)
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    gl.deleteProgram(program)
    return null
  }
  gl.useProgram(program)
  const buffer = gl.createBuffer()
  gl.bindBuffer(gl.ARRAY_BUFFER, buffer)
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW)
  gl.enableVertexAttribArray(0)
  gl.bindAttribLocation(program, 0, 'p')
  gl.vertexAttribPointer(gl.getAttribLocation(program, 'p'), 2, gl.FLOAT, false, 0, 0)
  const texture = gl.createTexture()
  gl.bindTexture(gl.TEXTURE_2D, texture)
  gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true)
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR)
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE)
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE)
  const at = {} as Record<(typeof BEND_UNIFORMS)[number], WebGLUniformLocation | null>
  for (const name of BEND_UNIFORMS) at[name] = gl.getUniformLocation(program, name)
  return { program, buffer, texture, at }
}

/** Lets the browser hand back a context it took. (One function: adding it to a canvas again adds nothing.) */
const handBack = (e: Event) => e.preventDefault()

/**
 * The glass on the window's two ends: the slides' pictures, and a canvas over each end that
 * draws them bent. `draw` is called with where the slides are, in the frame they are written.
 * `again` asks for a draw when nothing has moved: a picture inside a slide has arrived, or the
 * browser has handed back a context it took. In a `vertical` carousel the two ends are the top
 * and the bottom, and what is said of a slide's width below is said of its height.
 */
function createBend(frame: HTMLElement, viewport: HTMLElement, canvases: HTMLCanvasElement[], tuned: () => typeof CAROUSEL.bend, again: () => void, vertical: boolean) {
  const sheet = document.createElement('canvas')
  const pen = sheet.getContext('2d')
  if (!pen) return null
  const sides: { canvas: HTMLCanvasElement; gl: WebGL2RenderingContext; made: ReturnType<typeof buildBend>; version: number }[] = []
  /** Gives back what an end holds. The canvases belong to Vue: one that has left the page gives its context back too, since a page may only hold so many. One that stays (this effect only runs again: a new orientation, a hot update) keeps it, because a canvas whose context was given back never gets another, and the glass would be gone until the page is loaded again. */
  const free = () => {
    for (const { canvas, gl, made } of sides) {
      if (made) {
        gl.deleteProgram(made.program)
        gl.deleteBuffer(made.buffer)
        gl.deleteTexture(made.texture)
      }
      if (!canvas.isConnected) gl.getExtension('WEBGL_lose_context')?.loseContext()
    }
  }
  for (const canvas of canvases) {
    const gl = canvas.getContext('webgl2', { premultipliedAlpha: true, antialias: false, depth: false, stencil: false })
    if (!gl) {
      free()
      return null
    }
    canvas.addEventListener('webglcontextlost', handBack)
    // (A context the browser has taken is waited for; a shader that does not build is no glass.)
    const made = gl.isContextLost() ? null : buildBend(gl)
    sides.push({ canvas, gl, made, version: -1 })
    if (!made && !gl.isContextLost()) {
      free()
      return null
    }
  }

  let ratio = 1
  let cell = { w: 0, h: 0 }
  let cols = 1
  let version = 0
  let stale = true
  let depth = 0
  let room2 = 0
  let ready = false
  let dead = false

  const late = () => {
    if (dead) return
    stale = true
    again()
  }
  /** Every slide's picture, side by side on one sheet, each at the size it has in the middle. */
  const picture = (items: HTMLElement[]) => {
    const first = items[0].getBoundingClientRect()
    ratio = Math.min(2, window.devicePixelRatio || 1)
    cell = { w: Math.ceil(first.width * ratio), h: Math.ceil(first.height * ratio) }
    if (!cell.w || !cell.h) return false
    cols = Math.max(1, Math.min(items.length, Math.floor(4096 / (cell.w + GUTTER * 2))))
    sheet.width = cols * (cell.w + GUTTER * 2)
    sheet.height = Math.ceil(items.length / cols) * (cell.h + GUTTER * 2)
    items.forEach((item, i) => {
      const face = item.firstElementChild as HTMLElement | null
      // (As it is in the middle: whole, at full strength, and where its slide is: a face that is
      // on its way there (the glide) would be pictured beside its place, and cut off by it.
      // Put back before anything is painted.)
      const was = face ? [face.style.scale, face.style.opacity, face.style.translate] : null
      if (face) [face.style.scale, face.style.opacity, face.style.translate] = ['1', '1', 'none']
      const x = (i % cols) * (cell.w + GUTTER * 2) + GUTTER
      const y = Math.floor(i / cols) * (cell.h + GUTTER * 2) + GUTTER
      pen.save()
      pen.setTransform(1, 0, 0, 1, 0, 0)
      pen.beginPath()
      pen.rect(x, y, cell.w, cell.h)
      pen.clip()
      pen.setTransform(ratio, 0, 0, ratio, x, y)
      // (A picture inside a slide that has not arrived yet is left out, and the slides are
      // pictured and drawn again when it has: not only at the row's next move.)
      drawDom(pen, item, { origin: item.getBoundingClientRect(), onStale: late })
      pen.restore()
      if (face && was) [face.style.scale, face.style.opacity, face.style.translate] = was
    })
    version++
    stale = false
    return true
  }

  /** The window is cut for the glass, and the glass shown, only while the glass has drawn what is there now. */
  const show = (on: boolean) => {
    if (on === ready) return
    ready = on
    frame.toggleAttribute('data-glass-carousel-bent', on)
  }
  // A context the browser takes (a page may only hold so many, and a GPU can restart) takes the
  // program and the pictures with it: the ends show the slides themselves until it is handed
  // back, then everything is made and drawn again.
  const gone = () => {
    for (const side of sides) if (side.gl.isContextLost()) side.made = null
    show(false)
  }
  const back = () => {
    for (const side of sides) {
      if (side.made || side.gl.isContextLost()) continue
      side.made = buildBend(side.gl)
      side.version = -1
    }
    // (The sheet of pictures may have gone with it.)
    stale = true
    again()
  }
  for (const { canvas } of sides) {
    canvas.addEventListener('webglcontextlost', gone)
    canvas.addEventListener('webglcontextrestored', back)
  }

  const paint = (items: HTMLElement[], slides: Bent[]) => {
    if (dead || sides.some((side) => !side.made)) return false
    if (!items.length || items.length > BENT) return false
    const box = viewport.getBoundingClientRect()
    const outer = frame.getBoundingClientRect()
    const slide = slides[0]
    // The window along the way the slides go and across it, and a slide's length along that way.
    const [along, across, length] = vertical ? [box.height, box.width, slide?.h] : [box.width, box.height, slide?.w]
    if (!along || !length) return false
    if (stale && !picture(items)) return false
    // How deep the glass is: as deep as the bend asks, but never over the slide in the middle.
    const { push, reach, swell, swellReach, bow, depth: reaches, split } = tuned()
    const full = Math.max(1, reach * reaches * length)
    const room = Math.max(0, Math.floor((along - length) / 2))
    const now = Math.min(Math.round(full), room)
    if (now < 8) return false
    // The bend ends before the glass does: over the rest (MEET) the glass fades into the slides
    // themselves, which are the same picture there, so no line shows where one takes over.
    const bent = Math.round(now * (1 - MEET))
    const by = bent / full
    // A slide is at most `swell` taller at the edge: that much room above and below the window.
    // (And never less than a blur over the glass spreads.)
    const pad = Math.max(16, Math.ceil((across * swell) / 2) + 2)
    if (now !== depth || pad !== room2 || !ready) {
      depth = now
      room2 = pad
      frame.style.setProperty('--glass-carousel-bend', `${bent}px`)
      frame.style.setProperty('--glass-carousel-meet', `${now}px`)
      frame.style.setProperty('--glass-carousel-pad', `${pad}px`)
    }
    sides.forEach((side, n) => {
      const { canvas, gl, made } = side
      if (!made) return
      const { at } = made
      const deep = Math.round(now * ratio)
      const wide = Math.round((across + pad * 2) * ratio)
      const [w, h] = vertical ? [wide, deep] : [deep, wide]
      if (canvas.width !== w || canvas.height !== h) {
        canvas.width = w
        canvas.height = h
        canvas.style.width = `${w / ratio}px`
        canvas.style.height = `${h / ratio}px`
      }
      gl.viewport(0, 0, w, h)
      const x = n === 0 ? 0 : along - now
      const [left, top] = vertical ? [-pad, x] : [x, -pad]
      canvas.style.left = `${box.left - outer.left + left}px`
      canvas.style.top = `${box.top - outer.top + top}px`
      if (side.version !== version) {
        side.version = version
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, sheet)
        gl.generateMipmap(gl.TEXTURE_2D)
      }
      gl.uniform2f(at.uOrigin, left, top)
      gl.uniform2f(at.uWindow, along, across)
      gl.uniform1f(at.uTurn, vertical ? 1 : 0)
      gl.uniform2f(at.uAtlas, sheet.width, sheet.height)
      gl.uniform2f(at.uCell, cell.w, cell.h)
      gl.uniform1f(at.uRatio, ratio)
      gl.uniform1f(at.uCanvas, h)
      gl.uniform1f(at.uDepth, bent)
      gl.uniform1f(at.uMeet, now)
      gl.uniform1f(at.uPush, push * length * by)
      gl.uniform1f(at.uReach, reach * length * by)
      gl.uniform1f(at.uSwell, swell)
      gl.uniform1f(at.uSwellReach, swellReach * length * by)
      gl.uniform1f(at.uBow, bow)
      gl.uniform1f(at.uSplit, split)
      gl.uniform1f(at.uCols, cols)
      gl.uniform1i(at.uCount, slides.length)
      gl.uniform4fv(at.uBox, slides.flatMap((b) => [b.x + b.w / 2 - box.left, b.y + b.h / 2 - box.top, (b.w * b.scale) / 2, (b.h * b.scale) / 2]))
      gl.uniform2fv(at.uLook, slides.flatMap((b, i) => [b.opacity, i]))
      gl.clearColor(0, 0, 0, 0)
      gl.clear(gl.COLOR_BUFFER_BIT)
      gl.drawArrays(gl.TRIANGLES, 0, 3)
    })
    return true
  }

  return {
    /** What the slides show may have changed: picture them again at the next draw. */
    retake: () => (stale = true),
    /** Draws the ends, or shows the slides themselves there when it cannot (no room for the glass, more slides than it draws, a context the browser took). */
    draw(items: HTMLElement[], slides: Bent[]) {
      const drawn = paint(items, slides)
      show(drawn)
      return drawn
    },
    remove() {
      show(false)
      // (What may still call after this, a promise or a frame, finds nothing to draw with.)
      dead = true
      for (const { canvas } of sides) {
        canvas.removeEventListener('webglcontextlost', gone)
        canvas.removeEventListener('webglcontextrestored', back)
      }
      free()
    },
  }
}


export const GlassCarouselSlides = defineComponent({
  name: 'GlassCarouselSlides',
  inheritAttrs: false,
  props: {
    className,
    contentClassName: { type: String, default: '' },
    fade: { type: [Boolean, Object] as PropType<GlassCarouselSlidesProps['fade']>, default: true },
    bend: [Boolean, Object] as PropType<GlassCarouselSlidesProps['bend']>,
  },
  setup(props, { attrs, slots }) {
    const shared = inject(Shared)!
    const viewportRef = shallowRef<ComponentPublicInstance>()
    const contentRef = shallowRef<ComponentPublicInstance>()
    const frameRef = ref<HTMLDivElement>()
    const startRef = ref<HTMLCanvasElement>()
    const endRef = ref<HTMLCanvasElement>()
    const tuned = computed(() => typeof props.bend === 'object' ? { ...CAROUSEL.bend, ...props.bend } : CAROUSEL.bend)
    let redraw: (() => void) | null = null
    watch(tuned, () => redraw?.(), { flush: 'post' })
    watch([
      viewportRef, contentRef, () => shared.value.controller, () => shared.value.vertical, () => !!props.bend,
    ], ([vp, row, controller, vertical, bent], _, cleanup) => {
      const viewport = vp?.$el as HTMLDivElement | undefined
      const content = row?.$el as HTMLDivElement | undefined
      const root = viewport?.closest<HTMLElement>('[data-glass-carousel]')
      if (!viewport || !content || !root) return
      let frame = 0
      let until = 0
      let live = true
      let down: { x: number; y: number } | null = null
      const glass = bent && frameRef.value && startRef.value && endRef.value ? createBend(frameRef.value, viewport, [startRef.value, endRef.value], () => tuned.value, () => touch(), vertical) : null

      const slides = () => Array.from(content.querySelectorAll<HTMLElement>(':scope > [data-glass-carousel-item]'))

      // The glide. UI SDK springs the row to a slide in a third of a second; a slide the row is
      // sent to is shown arriving on a softer spring (CAROUSEL.glide) instead. The row itself is
      // left to UI SDK: every face is shown `shift` px from where its slide is, and that is what
      // the sizes, the dimness and the glass on the ends are read from. While UI SDK's spring to a
      // slide runs (it turns snapping off for it), how far that slide is shown from the middle
      // (`gap`) goes to nothing on our spring and the shift is what is left between that and where
      // the slide really is; at every other time the shift itself goes to nothing on the same
      // spring. A row that is held keeps its shift, so it never jumps under the finger, and a drag
      // let go keeps UI SDK's own spring. With reduced motion UI SDK does not spring, and nothing glides.
      // (All of it along the way the slides go: across the page, or down it in a vertical carousel.)
      let shift = 0
      let shiftSpeed = 0
      let gap = 0
      let gapSpeed = 0
      let gliding = false
      let aim = -1
      let before: number[] = []
      let wasMode: 'rest' | 'held' | 'spring' = 'rest'
      let pressed = false
      let dragged = false
      let last = 0
      // (Snapping that is off while nothing moves is a carousel that never snaps, `dragFree`: nothing is sent to a slide there.)
      const free = viewport.style.scrollSnapType === 'none'
      /** A critically damped spring to nothing, `dt` seconds on. */
      const ease = (x: number, v: number, dt: number): [number, number] => {
        const w = CAROUSEL.glide
        const c = v + w * x
        const fall = Math.exp(-w * dt)
        return [(x + c * dt) * fall, (v - w * c * dt) * fall]
      }
      /** Works out this frame's shift from where the slides are (`boxes`, as the page has them). */
      const glide = (boxes: DOMRect[], middle: number) => {
        const now = performance.now()
        const dt = last ? Math.min(0.1, (now - last) / 1000) : 0
        last = now
        const holding = pressed || viewport.hasAttribute('data-dragging')
        if (viewport.hasAttribute('data-dragging')) dragged = true
        const mode = holding ? 'held' : !free && viewport.style.scrollSnapType === 'none' ? 'spring' : 'rest'
        const offs = boxes.map((r) => (vertical ? r.top + r.height / 2 : r.left + r.width / 2) - middle)
        const page = controller.getPage() - 1
        const off = offs[page] ?? 0
        if (mode === 'spring' && (wasMode !== 'spring' || page !== aim)) {
          // Sent to a slide from rest, or tapped: glide. Let go of after a drag: UI SDK's spring.
          if (wasMode !== 'spring') gliding = wasMode === 'rest' || !dragged
          // The gap to the slide it is sent to, as it was shown in the frame before, at the speed it had.
          // (Another slide chosen on the way: the gap is to that one from here on.)
          gap = (before[page] ?? off) + shift
          gapSpeed = shiftSpeed
          aim = page
        }
        before = offs
        if (mode === 'held' && wasMode !== 'held') dragged = false
        if (mode === 'held') {
          shiftSpeed = 0
        } else if (mode === 'spring' && gliding) {
          ;[gap, gapSpeed] = ease(gap, gapSpeed, dt)
          shift = gap - off
          shiftSpeed = gapSpeed
        } else {
          ;[shift, shiftSpeed] = ease(shift, shiftSpeed, dt)
          if (Math.abs(shift) < 0.05 && Math.abs(shiftSpeed) < 1) shift = shiftSpeed = 0
        }
        // (Nothing to move: the clock stops, so the first frame of the next move is not a long one.)
        if (mode === 'rest' && shift === 0) last = 0
        wasMode = mode
        return shift
      }
      /** Whether the glide still has somewhere to go, so the slides are read on. */
      const glides = () => shift !== 0 || shiftSpeed !== 0

      // Where every slide is, in steps from the middle of the window (0: in the middle, 1: one
      // slide on), read from the screen: a scroll, a spring, a drag past the end and a loop's
      // slides taking turns all show there. Everything is read first, then written.
      const place = () => {
        const items = slides()
        if (!items.length) return
        const box = viewport.getBoundingClientRect()
        if (!(vertical ? box.height : box.width)) return
        const middle = vertical ? box.top + box.height / 2 : box.left + box.width / 2
        const gaps = getComputedStyle(content)
        const between = parseFloat(vertical ? gaps.rowGap : gaps.columnGap) || 0
        const boxes = items.map((item) => item.getBoundingClientRect())
        const by = glide(boxes, middle)
        const bent = boxes.map((r): Bent => {
          const [from, size] = vertical ? [r.top, r.height] : [r.left, r.width]
          const far = Math.min(1, Math.abs((from + by + size / 2 - middle) / (size + between || 1)))
          return { x: vertical ? r.left : r.left + by, y: vertical ? r.top + by : r.top, w: r.width, h: r.height, scale: 1 - (1 - CAROUSEL.scale) * far, opacity: 1 - (1 - CAROUSEL.dim) * far }
        })
        const slid = by ? (vertical ? `0 ${by.toFixed(2)}px` : `${by.toFixed(2)}px 0`) : ''
        items.forEach((item, i) => {
          const face = item.firstElementChild as HTMLElement | null
          if (!face) return
          face.style.scale = bent[i].scale.toFixed(4)
          face.style.opacity = bent[i].opacity.toFixed(4)
          if (face.style.translate !== slid) face.style.translate = slid
        })
        // The glass on the ends draws the same slides, at the same places, in this same frame.
        glass?.draw(items, bent)
      }
      const step = () => {
        place()
        frame = performance.now() < until || glides() ? requestAnimationFrame(step) : 0
      }
      /** The slides moved, or may be about to: read them for a while. */
      const touch = () => {
        if (!live) return
        until = performance.now() + CAROUSEL.watch
        if (!frame) frame = requestAnimationFrame(step)
      }

      // A tap on a neighbour brings it to the middle. (It is inert there, so the tap lands on the row.)
      const onDown = (e: PointerEvent) => {
        down = { x: e.clientX, y: e.clientY }
        pressed = true
        touch()
      }
      const onUp = () => {
        pressed = false
        touch()
      }
      const onMove = (e: PointerEvent) => {
        if (e.buttons) touch()
      }
      const onClick = (e: MouseEvent) => {
        const from = down
        down = null
        if (!from || Math.hypot(e.clientX - from.x, e.clientY - from.y) > CAROUSEL.slop) return
        const hit = slides().findIndex((item) => {
          const r = item.getBoundingClientRect()
          return vertical ? e.clientY >= r.top + shift && e.clientY <= r.bottom + shift : e.clientX >= r.left + shift && e.clientX <= r.right + shift
        })
        if (hit >= 0 && hit + 1 !== controller.getPage()) controller.setPage(hit + 1)
      }
      viewport.addEventListener('scroll', touch, { passive: true })
      viewport.addEventListener('pointerdown', onDown, { passive: true })
      viewport.addEventListener('pointermove', onMove, { passive: true })
      viewport.addEventListener('click', onClick)
      window.addEventListener('pointerup', onUp, { passive: true })
      window.addEventListener('pointercancel', onUp, { passive: true })
      // What UI SDK moves by itself (a spring to a slide, a mouse drag, the row pulled past an end,
      // with no scroll) is read at once, in the frame it is written: a frame of our own may run
      // before its, and the slides would be a frame behind the row. It notes every move on the
      // carousel (--carousel-progress) and a pull on the row (translate).
      const moved = new MutationObserver(() => {
        place()
        touch()
      })
      moved.observe(root, { attributes: true, attributeFilter: ['style'] })
      moved.observe(content, { attributes: true, attributeFilter: ['style'] })
      // Slides that come and go, and what changes inside one. (The row, not the whole carousel:
      // a dot or the play button changing is nothing a slide shows, and picturing the slides again
      // for it is the most a frame here can cost.)
      const grown = new MutationObserver(() => {
        glass?.retake()
        touch()
      })
      grown.observe(content, { childList: true, subtree: true })
      // (An observer is told once as it starts to watch, of the size the slides are first pictured at: that one is nothing new.)
      const sizeOf = () => {
        const r = viewport.getBoundingClientRect()
        return `${r.width} ${r.height}`
      }
      let size = sizeOf()
      const sized = new ResizeObserver(() => {
        const next = sizeOf()
        if (next === size) return
        size = next
        glass?.retake()
        touch()
      })
      sized.observe(viewport)
      // What a slide shows is pictured for the glass: again when its text changes, when the theme
      // does (a class on the page) and once the fonts are in, if they were not when it was first pictured.
      const written = new MutationObserver(() => {
        glass?.retake()
        touch()
      })
      if (glass) {
        written.observe(content, { characterData: true, subtree: true })
        written.observe(document.documentElement, { attributes: true, attributeFilter: ['class', 'style', 'data-theme'] })
        if (document.fonts && document.fonts.status !== 'loaded')
          document.fonts.ready.then(() => {
            glass.retake()
            touch()
          })
      }
      place()
      touch()
      redraw = () => {
        place()
        touch()
      }

      cleanup(() => {
        live = false
        redraw = null
        cancelAnimationFrame(frame)
        viewport.removeEventListener('scroll', touch)
        viewport.removeEventListener('pointerdown', onDown)
        viewport.removeEventListener('pointermove', onMove)
        viewport.removeEventListener('click', onClick)
        window.removeEventListener('pointerup', onUp)
        window.removeEventListener('pointercancel', onUp)
        moved.disconnect()
        grown.disconnect()
        sized.disconnect()
        written.disconnect()
        glass?.remove()
      })
    }, { flush: 'post' })

    return () => {
      const { vertical } = shared.value
      const { fade, className, contentClassName } = props
      const bent = !!props.bend
      const ends = fade && typeof fade === 'object' ? fade : null
      const edge = ends?.edge || (vertical ? CAROUSEL.edge.replace(/cqw/g, 'cqh') : CAROUSEL.edge)
      const blur = typeof ends?.blur === 'number' ? Math.max(0, ends.blur) : CAROUSEL.blur
      const pad = bent ? 'var(--glass-carousel-pad, 1rem)' : '1rem'
      const room = fade && blur > 0 ? `max(${pad}, ${Math.ceil(blur * 2.5)}px)` : pad
      const roomy = !!fade || bent
      const mask = fade ? fadeOf(edge, vertical) : undefined
      const canvas = { 'aria-hidden': true, 'data-glass-carousel-glass': '', class: 'pointer-events-none absolute' }
      return h('div', {
        ref: frameRef, 'data-glass-carousel-frame': '',
        class: `relative min-w-0 ${vertical ? 'h-full flex-1' : ''} ${roomy ? 'pointer-events-none' : ''}`,
        style: roomy ? {
          maskImage: mask, WebkitMaskImage: mask,
          ...(vertical ? { marginInline: `calc(${room} * -1)`, paddingInline: room } : { marginBlock: `calc(${room} * -1)`, paddingBlock: room }),
        } : undefined,
      }, [
        h(CarouselViewport, mergeProps(attrs, {
          ref: viewportRef, 'data-glass-carousel-window': bent ? '' : undefined,
          class: `pointer-events-auto relative min-w-0 cursor-grab rounded-[20px] [scrollbar-width:none] data-dragging:cursor-grabbing [&::-webkit-scrollbar]:hidden ${vertical ? 'h-full' : ''} ${className}`,
        }), {
          default: () => h(CarouselContent, {
            ref: contentRef,
            class: `flex gap-4 select-none ${vertical ? `w-full flex-col ${ROOM_UPRIGHT}` : `w-max ${ROOM}`} ${contentClassName}`,
          }, slots),
        }),
        bent && h('canvas', { ...canvas, ref: startRef }),
        bent && h('canvas', { ...canvas, ref: endRef }),
        fade && blur > 0 && edgeBlur(vertical ? 'top' : 'left', edge, blur),
        fade && blur > 0 && edgeBlur(vertical ? 'bottom' : 'right', edge, blur),
      ])
    }
  },
})

export const GlassCarouselItem = defineComponent({
  name: 'GlassCarouselItem',
  props: { className },
  setup(props, { slots }) {
    const shared = inject(Shared)!
    return () => h(CarouselItem, {
      'data-glass-carousel-item': '',
      class: `${shared.value.vertical ? 'min-h-0' : 'min-w-0'} shrink-0 grow-0 basis-(--glass-carousel-slide) ${props.className}`,
    }, {
      default: ({ state }: { state: CarouselItemState }) => h('div', { 'data-glass-carousel-face': '', class: 'size-full' }, slots.default?.({ state, ...state })),
    })
  },
})

const COLUMN = 'relative z-[1] flex shrink-0 flex-col items-center justify-center gap-2 self-center [@container(max-height:340px)]:gap-1'


export const GlassCarouselControls = defineComponent({
  name: 'GlassCarouselControls',
  inheritAttrs: false,
  props: { className },
  setup(props, { attrs, slots }) {
    const shared = inject(Shared)!
    const playDots = () => [shared.value.rotates && h(GlassCarouselPlay), h(GlassCarouselIndicators)]
    const steps = () => [h(GlassCarouselPrevious), h(GlassCarouselNext)]
    return () => {
      const { vertical } = shared.value
      const row = `relative z-[1] mx-auto flex w-fit max-w-full min-w-[var(--glass-carousel-slide)] items-center gap-2 @max-[340px]:min-w-[min(100cqw,calc(var(--glass-carousel-slide)+16px))] @max-[340px]:gap-1`
      const frame = mergeProps(attrs, { 'data-glass-carousel-controls': '', class: [vertical ? COLUMN : row, props.className] })
      if (slots.default) return h(Arrives, { ...frame, vertical }, slots)
      if (vertical) return [
        h(Arrives, mergeProps(frame, { vertical, class: '-order-1' }), playDots),
        h(Arrives, { ...frame, vertical, steps: true }, steps),
      ]
      return h('div', frame, [
        h(Arrives, { class: 'flex shrink-0 items-center gap-2 @max-[340px]:gap-1' }, playDots),
        h(Arrives, { steps: true, class: 'relative ms-auto flex shrink-0 gap-2 @max-[340px]:gap-1' }, steps),
      ])
    }
  },
})

/** On first intersection play and its pill separate from one shared glass body. */
const Arrives = defineComponent({
  name: 'CarouselArrival',
  props: { vertical: Boolean, steps: Boolean },
  setup(props, { slots }) {
    const columnRef = ref<HTMLDivElement>()
    const stage = ref<'merged' | 'apart' | 'done'>('merged')
    const { steps } = props
    const BODY = steps ? '[data-glass-carousel-twin]' : '[role=tablist][data-glass-host]'
    const buds = ref(true)
    const check = () => {
      const before = columnRef.value?.querySelector('[role=tablist][data-glass-host]')?.previousElementSibling
      buds.value = steps ? columnRef.value?.querySelectorAll('[data-glass-carousel-step]').length === 2 : !!before?.hasAttribute('data-glass-carousel-play')
    }
    onMounted(check)
    onUpdated(check)
    provide(Arrival, computed<GlassDroplet>(() => buds.value && !steps && stage.value !== 'done' ? stage.value : 'none'))
    watch(columnRef, (column, _, cleanup) => {
      if (!column) return
      let stop: (() => void) | undefined
      let timer = 0
      let begun = false
      const clear = () => {
        column.style.translate = column.style.opacity = column.style.transition = ''
      }
      const done = () => {
        clear()
        column.removeAttribute('data-glass-carousel-arriving')
        // The droplet for the button, on this very frame: the stand-in is the glass's droplet no
        // more, the glass is told before it draws, and the button shows. (Left to the commit that
        // follows, the two were drawn over each other for a frame.)
        const pill = column.querySelector<HTMLElement>(BODY)
        const drop = pill?.querySelector<HTMLElement>(':scope > [data-glass-drop]')
        // (The steps' glass goes whole: both buttons show in its place.)
        if (steps && pill) pill.style.visibility = 'hidden'
        // (Its icon goes with it: the commit that takes the stand-in away comes a frame later, and the button's own icon is there now.)
        if (drop) drop.style.visibility = 'hidden'
        drop?.removeAttribute('data-glass-drop')
        column.removeAttribute('data-glass-carousel-buds')
        // (The button's glass too: it last drew as it came up, and shows now.)
        for (const host of column.querySelectorAll('[data-glass-host]')) host.dispatchEvent(new Event('glass-measure'))
        stage.value = 'done'
        // Each glass here pictured the page while the other was unseen or on its way. Once they
        // are both at rest, and those pictures are old enough to be taken again, they are told to:
        // twice, as the second picture is the one that no longer changes.
        window.clearTimeout(timer)
        const tell = (more: number) => {
          for (const host of column.querySelectorAll('[data-glass-host]')) host.dispatchEvent(new Event('glass-measure'))
          if (more > 0) timer = window.setTimeout(tell, 240, more - 1)
        }
        timer = window.setTimeout(tell, 240, 1)
      }
      const begin = () => {
        if (begun) return
        begun = true
        seen.disconnect()
        const engine = getGlassEngine()
        if (!engine || window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
          // (Nothing buds: the button is itself from the start, and the controls fade in.)
          stage.value = 'done'
          column.style.transition = 'opacity 300ms ease'
          column.style.opacity = '1'
          timer = window.setTimeout(done, 320)
          return
        }
        const { rise, spring, part } = CAROUSEL.arrive
        const bud = buds.value
        const up: Spring = { x: 1, v: 0 }
        // The bud is GlassLayer's. These two only follow it, to know when it has come to rest:
        // the body's end going back, and the droplet coming out a moment after (BUD.wait).
        const body: Spring = { x: 0, v: 0 }
        const out: Spring = { x: 0, v: 0 }
        let parted = !bud
        let clock = 0
        let rested = 0
        const write = () => {
          column.style.translate = `0 ${(up.x * rise).toFixed(2)}px`
          column.style.opacity = Math.min(1, Math.max(0, (1 - up.x) / 0.6)).toFixed(3)
        }
        write()
        stop = engine.drive((dt) => {
          stepSpring(up, 0, spring, dt)
          write()
          if (!parted && Math.abs(up.x) < part) {
            parted = true
            stage.value = 'apart'
          }
          if (parted && bud) {
            clock += dt
            stepSpring(body, 1, SPRINGS.budBody, dt)
            if (clock >= BUD.wait) stepSpring(out, 1, SPRINGS.budOut, dt)
          }
          const still = (s: Spring, to: number) => Math.abs(s.x - to) < 0.002 && Math.abs(s.v) < 0.02
          const all = still(up, 0) && parted && (!bud || (still(body, 1) && still(out, 1)))
          // (A moment more: the glass began its own bud a frame or two after it was told to.)
          rested = all ? rested + dt : 0
          if (rested < 0.1) return true
          done()
          return false
        })
        // (After the motion, so the glass is measured where this frame has put it.)
        followGlass(column)
      }
      // (Seen: most of the controls themselves are on the screen. Of a carousel taller than a small screen, a share might never be.)
      const seen = new IntersectionObserver((entries) => entries.some((e) => e.isIntersecting) && begin(), { threshold: 0.6 })
      seen.observe(column)
      cleanup(() => {
        seen.disconnect()
        stop?.()
        window.clearTimeout(timer)
        clear()
      })
    }, { flush: 'post' })
    watch([columnRef, stage, buds], ([column]) => {
      const pill = column?.querySelector<HTMLElement>(BODY)
      const drop = pill?.querySelector<HTMLElement>(':scope > [data-glass-drop]')
      const marked = column?.querySelectorAll<HTMLElement>('[data-glass-carousel-step]')
      // (The steps' glass stands over the second of them, and its droplet is the first.)
      if (steps && column && pill && marked?.length === 2) {
        const [from, at] = [column.getBoundingClientRect(), marked[1].getBoundingClientRect()]
        pill.style.left = `${at.left - from.left - column.clientLeft}px`
        pill.style.top = `${at.top - from.top - column.clientTop}px`
        pill.style.width = `${at.width}px`
        pill.style.height = `${at.height}px`
      }
      const button = steps ? marked?.[0] : pill?.previousElementSibling
      if (pill && drop && button) {
        const [from, at] = [pill.getBoundingClientRect(), button.getBoundingClientRect()]
        drop.style.left = `${at.left - from.left - pill.clientLeft}px`
        drop.style.top = `${at.top - from.top - pill.clientTop}px`
        drop.style.width = `${at.width}px`
        drop.style.height = `${at.height}px`
      }
      pill?.dispatchEvent(new Event('glass-measure'))

    }, { flush: 'post' })
    return () => {
      const showing = buds.value && stage.value !== 'done'
      return h('div', {
        ref: columnRef, 'data-glass-carousel-arriving': stage.value === 'done' ? undefined : '',
        'data-glass-carousel-buds': showing ? (steps ? 'steps' : 'dots') : undefined,
      }, [slots.default?.(), steps && showing && stage.value !== 'done' && twin(props.vertical, stage.value)])
    }
  },
})

function twin(vertical: boolean, droplet: GlassDroplet) {
  return h('span', {
    'aria-hidden': true, 'data-glass-host': '', 'data-glass-skip': '', 'data-glass-carousel-twin': '',
    class: `pointer-events-none absolute grid place-items-center rounded-full text-neutral-900 dark:text-white data-[glass-tone=dark]:text-white data-[glass-tone=light]:text-neutral-900 ${vertical ? '[@container(max-height:420px)]:[&_svg]:size-3.5' : '@max-[420px]:[&_svg]:size-3.5'}`,
  }, [
    h(GlassLayer, { swell: false, droplet }),
    chevron(vertical, true),
    h('span', {
      'data-glass-drop': vertical ? 'above' : 'beside', class: 'absolute grid place-items-center rounded-full',
      style: { scale: 'var(--glass-drop-size, 1)' },
    }, [h('span', { class: 'grid place-items-center', style: rides() }, [chevron(vertical, false)])]),
  ])
}

// The pill's look before its glass draws (the first paint, and for good without WebGL2): GlassButton's own.
const PILL =
  'border border-black/10 bg-white/60 text-neutral-900 shadow-sm backdrop-blur-md dark:border-white/15 dark:bg-white/10 dark:text-white data-[glass-tone=dark]:text-white data-[glass-tone=light]:text-neutral-900'

/**
 * The pill of dots, one for each slide: a tablist with one tab stop, arrows between the dots, Home
 * and End for the ends. The pill is the glass of the buttons beside it, as a surface: it does not
 * swell, and a dot pressed in it lights the glass around it. The dots take the glass's own tone.
 */

const disc = {
  material: { type: String as PropType<GlassMaterial>, default: 'clear' },
  tint: Number,
  className,
}

export const GlassCarouselIndicators = defineComponent({
  name: 'GlassCarouselIndicators',
  props: {
    ...disc,
    count: Number,
    label: { type: Function as PropType<(slide: number) => string>, default: (slide: number) => `Slide ${slide}` },
  },
  setup(props) {
    const shared = inject(Shared, null)
    const arrival = inject(Arrival, null)
    const pillRef = shallowRef<ComponentPublicInstance>()
    const wide = ref(48)
    watch([pillRef, () => shared?.value.vertical], ([instance, vertical], _, cleanup) => {
      const el = instance?.$el as HTMLElement | undefined
      if (!vertical || !el) return
      const read = () => { wide.value = el.offsetWidth || 48 }
      read()
      const sized = new ResizeObserver(read)
      sized.observe(el)
      cleanup(() => sized.disconnect())
    }, { flush: 'post' })
    return () => {
      const vertical = !!shared?.value.vertical
      const { material, tint, count, label, className } = props
      const pill = vertical ? 'w-12 flex-col py-3 [@container(max-height:420px)]:w-8 [@container(max-height:420px)]:py-2 [@container(max-height:340px)]:py-1.5' : 'h-12 px-3 @max-[420px]:h-8 @max-[420px]:px-2 @max-[340px]:px-1.5'
      const dot = vertical ? 'w-12 py-2 [@container(max-height:420px)]:w-8 [@container(max-height:420px)]:py-1.5 [@container(max-height:340px)]:py-1' : 'h-12 px-2 @max-[420px]:h-8 @max-[420px]:px-1.5 @max-[340px]:px-1'

      return h(CarouselIndicatorGroup, {
        ref: pillRef, 'data-glass-host': '', 'aria-orientation': vertical ? 'vertical' : undefined,
        class: `flex shrink-0 items-center rounded-full ${pill} ${material === 'clear' ? PILL : ''} ${className}`,
      }, {
        default: ({ state }: { state: { pageCount: number | null } }) => [
          h(GlassLayer, { material, tint, swell: false, droplet: arrival?.value ?? 'none', restHeight: vertical ? wide.value : undefined }),
          ...Array.from({ length: state.pageCount ?? count ?? 0 }, (_, i) => h(CarouselIndicator, {
            key: i, page: i + 1, 'aria-label': label(i + 1),
            'data-glass-carousel-dot': '', 'data-glass-item': '',
            class: `group/glass-carousel-dot grid shrink-0 cursor-pointer place-items-center rounded-full outline-none [-webkit-tap-highlight-color:transparent] focus-visible:ring-2 focus-visible:ring-[#3291FF] focus-visible:ring-inset ${dot}`,
          }, {
            default: () => h('span', {
              'aria-hidden': true,
              class: `relative block overflow-hidden rounded-full bg-current/35 group-hover/glass-carousel-dot:bg-current/60 ${vertical ? '' : 'h-2 @max-[420px]:h-1.5'}`,
            }, [h('span', { 'data-glass-carousel-fill': '', class: 'absolute inset-0 rounded-[inherit] bg-current' })]),
          })),
          arrival && arrival.value !== 'none' && h('span', {
            'aria-hidden': true, 'data-glass-skip': '', 'data-glass-drop': vertical ? 'above' : 'beside',
            class: `pointer-events-none absolute grid place-items-center rounded-full ${vertical ? '[@container(max-height:420px)]:[&_svg]:size-3.5' : '@max-[420px]:[&_svg]:size-3.5'}`,
            style: { scale: 'var(--glass-drop-size, 1)' },
          }, [h('span', { class: 'grid place-items-center', style: rides() }, [
            h('span', { 'data-glass-carousel-bud-play': '' }, [glyph(PLAY)]),
            h('span', { 'data-glass-carousel-bud-pause': '' }, [glyph(PAUSE)]),
          ])]),
        ],
      })
    }
  },
})

/** A control: the kit's GlassButton, `lg`, as a 48 px disc (32 px in a carousel under 420 px wide, where the row would not fit). */
const DISC = 'size-12! px-0! @max-[420px]:size-8! @max-[420px]:[&_svg]:size-3.5 [-webkit-tap-highlight-color:transparent]'
/** The same beside a vertical carousel, where it is height the column may be short of: 32 px in a carousel under 420 px tall. */
const DISC_UPRIGHT = 'size-12! px-0! [@container(max-height:420px)]:size-8! [@container(max-height:420px)]:[&_svg]:size-3.5 [-webkit-tap-highlight-color:transparent]'

// In a column, glass casts its shadow on the glass under it: the one above is drawn over the one
// below (left as written, the lower button's glass lay over the upper one's shadow and cut it off).
const OVER = 'z-[1]'

/**
 * How an icon comes with its droplet, as GlassSearch's do: `--glass-drop-out` is how far out the
 * droplet is, written by the glass on the droplet's element (CAROUSEL.arrive.icon).
 */
const rides = (): CSSProperties => {
  const { from, to, scale, blur } = CAROUSEL.arrive.icon
  const focus = `clamp(0, (var(--glass-drop-out, 1) - ${from}) / ${to - from}, 1)`
  return { opacity: focus, scale: `calc(${scale} + ${1 - scale} * ${focus})`, filter: `blur(calc((1 - ${focus}) * ${blur}px))` }
}

// Play and pause are Hugeicons' PlayIcon and PauseIcon (the free set, MIT), drawn here as that set
// draws them, an outline 1.5 wide on a 24 box, so that the kit needs no icon package.
const PLAY = ['M18.8906 12.846C18.5371 14.189 16.8667 15.138 13.5257 17.0361C10.296 18.8709 8.6812 19.7884 7.37983 19.4196C6.8418 19.2671 6.35159 18.9776 5.95624 18.5787C5 17.6139 5 15.7426 5 12C5 8.2574 5 6.3861 5.95624 5.42132C6.35159 5.02245 6.8418 4.73288 7.37983 4.58042C8.6812 4.21165 10.296 5.12907 13.5257 6.96393C16.8667 8.86197 18.5371 9.811 18.8906 11.154C19.0365 11.7084 19.0365 12.2916 18.8906 12.846Z']
const PAUSE = [
  'M4 7C4 5.58579 4 4.87868 4.43934 4.43934C4.87868 4 5.58579 4 7 4C8.41421 4 9.12132 4 9.56066 4.43934C10 4.87868 10 5.58579 10 7V17C10 18.4142 10 19.1213 9.56066 19.5607C9.12132 20 8.41421 20 7 20C5.58579 20 4.87868 20 4.43934 19.5607C4 19.1213 4 18.4142 4 17V7Z',
  'M14 7C14 5.58579 14 4.87868 14.4393 4.43934C14.8787 4 15.5858 4 17 4C18.4142 4 19.1213 4 19.5607 4.43934C20 4.87868 20 5.58579 20 7V17C20 18.4142 20 19.1213 19.5607 19.5607C19.1213 20 18.4142 20 17 20C15.5858 20 14.8787 20 14.4393 19.5607C14 19.1213 14 18.4142 14 17V7Z',
]

function glyph(paths: string[], weight = 1.5) {
  return h('svg', {
    'aria-hidden': true, viewBox: '0 0 24 24', width: 18, height: 18, fill: 'none', stroke: 'currentColor',
    'stroke-width': weight, 'stroke-linejoin': 'round', 'stroke-linecap': weight === 1.75 ? 'round' : undefined,
    style: { width: '18px', height: '18px' }, class: 'pointer-events-none',
  }, paths.map(d => h('path', { key: d, d })))
}

function chevron(vertical: boolean, after: boolean) {
  return vertical
    ? glyph([after ? 'm6 9 6 6 6-6' : 'm18 15-6-6-6 6'], 1.75)
    : h('span', { class: 'inline-flex rtl:-scale-x-100' }, [glyph([after ? 'm9 18 6-6-6-6' : 'm15 18-6-6 6-6'], 1.75)])
}

function carouselControl(name: 'Previous' | 'Next' | 'Play', part: Component) {
  const play = name === 'Play'
  const next = name === 'Next'
  return defineComponent({
    name: `GlassCarousel${name}`,
    inheritAttrs: false,
    props: {
      ...disc,
      labels: {
        type: Object as PropType<{ play: string; pause: string }>,
        default: () => ({ play: 'Start slide rotation', pause: 'Pause slide rotation' }),
      },
    },
    setup(props, { attrs, slots }) {
      const shared = inject(Shared, null)
      return () => h(part, {
        'aria-label': play ? undefined : `${name} slide`,
        ...attrs,
      }, {
        render: ({ props: events, state }: { props: Record<string, unknown>; state: { playing?: boolean } }) => {
          const vertical = !!shared?.value.vertical
          const { material, tint, labels, className } = props
          const control = play
            ? { 'data-glass-carousel-play': '', 'aria-label': state.playing ? labels.pause : labels.play }
            : { 'data-glass-carousel-step': '' }
          return h(GlassButton, {
            ...events, ...control, size: 'lg', material, tint,
            className: `${vertical ? DISC_UPRIGHT : DISC} ${vertical && !next ? OVER : ''} ${className}`,
          }, {
            default: () => slots.default?.({ state }) ?? (play ? glyph(state.playing ? PAUSE : PLAY) : chevron(vertical, next)),
          })
        },
      })
    },
  })
}

export const GlassCarouselPlay = carouselControl('Play', CarouselPlayToggle)
export const GlassCarouselPrevious = carouselControl('Previous', CarouselPrevious)
export const GlassCarouselNext = carouselControl('Next', CarouselNext)

export default GlassCarousel
