import { useEffect, useId, useRef, useState } from 'react'

/**
 * The illustrated city of Nagpur, drawn in layers like a stage set: hazy hills,
 * a dense skyline of varied houses, the Zero Mile pillar with its four horses,
 * the Deekshabhoomi dome, Futala lake with its reflections and ghats, orange
 * trees in front and a metro train crossing the viaduct. The sky follows the
 * India clock — pink-gold morning, clear blue day, orange evening, deep blue
 * night with stars — and the layers drift at different speeds while the page
 * scrolls. No brown anywhere: every phase reads through its sky colour.
 *
 * Raster note: repeated shapes (stars, windows, orchard, pillars) are merged
 * into a few <path> elements — identical pixels, far fewer draw calls, which
 * keeps first paint cheap on low-CPU machines.
 */

export type ScenePhase = 'morning' | 'day' | 'evening' | 'night'

/** India hour (0..24, fractional) to the phase of the scene. */
export function phaseForHour(hour: number): ScenePhase {
  if (hour >= 5 && hour < 9) return 'morning'
  if (hour >= 9 && hour < 17) return 'day'
  if (hour >= 17 && hour < 19.5) return 'evening'
  return 'night'
}

interface ScenePalette {
  skyTop: string
  skyMid: string
  skyBottom: string
  label: string
  hillFar: string
  hillNear: string
  haze: string
  silhouette: string
  wallA: string
  wallB: string
  wallShade: string
  windowDim: string
  windowLit: string | null
  windowOpacity: number
  water: string
  waterLight: string
  ground: string
  groundShade: string
  viaduct: string
  viaductShade: string
  trainBody: string
  trainShade: string
  trainWindow: string
  headlight: boolean
  canopy: string
  canopyShade: string
  trunk: string
  fruit: string
  stars: boolean
  orb: { x: number; y: number; r: number; color: string; glow: number } | null
  cloud: string | null
  cloudOpacity: number
}

/* Each phase gets its own sky; the city carries a contrasting tone so the
 * skyline always reads against it. The orb sits over the open sky to the
 * right of the hero copy, never behind the headline or the buttons; on the
 * phone crop the scene shows its landmarks and the orb may leave the view,
 * which reads fine because the copy carries the hero on small screens. */
const PALETTES: Record<ScenePhase, ScenePalette> = {
  morning: {
    skyTop: '#d989ad', skyMid: '#f2a08c', skyBottom: '#f8cf96',
    label: 'morning light over Nagpur',
    hillFar: '#c795ae', hillNear: '#ab7f97', haze: '#e8b49a', silhouette: '#8a6a80',
    wallA: '#f6e3d7', wallB: '#e9cfc4', wallShade: '#e0c3b8',
    windowDim: '#8a6a72', windowLit: '#ffd9a0', windowOpacity: 0.5,
    water: '#dfa287', waterLight: '#f8cf96',
    ground: '#8fae6a', groundShade: '#7a9a58',
    viaduct: '#d9cfc7', viaductShade: '#bfb4ab',
    trainBody: '#f7f3ec', trainShade: '#d8d0c4', trainWindow: '#3a2f3e', headlight: false,
    canopy: '#5d8f56', canopyShade: '#4a7a45', trunk: '#5d4436', fruit: '#f97316',
    stars: false,
    orb: { x: 760, y: 110, r: 26, color: '#ffd9a3', glow: 0.7 },
    cloud: '#ffe4cf', cloudOpacity: 0.5,
  },
  day: {
    skyTop: '#3d87c8', skyMid: '#7fb3de', skyBottom: '#cfe4f2',
    label: 'a clear day over Nagpur',
    hillFar: '#9dc0d8', hillNear: '#7fa8c4', haze: '#c3d8e6', silhouette: '#5a7a94',
    wallA: '#efe9dd', wallB: '#e2dbcf', wallShade: '#d5cdc0',
    windowDim: '#5a6a7a', windowLit: null, windowOpacity: 0.45,
    water: '#8fc0dc', waterLight: '#cfe4f2',
    ground: '#7fa65c', groundShade: '#6b944c',
    viaduct: '#cfc9bf', viaductShade: '#b0aaa1',
    trainBody: '#f4f1ea', trainShade: '#d4cec4', trainWindow: '#232c3d', headlight: false,
    canopy: '#4e8a44', canopyShade: '#3f7438', trunk: '#5d4436', fruit: '#f97316',
    stars: false,
    orb: { x: 820, y: 70, r: 22, color: '#fff3c4', glow: 0.5 },
    cloud: '#ffffff', cloudOpacity: 0.6,
  },
  evening: {
    skyTop: '#c05a38', skyMid: '#e78544', skyBottom: '#f6b070',
    label: 'evening over Nagpur',
    hillFar: '#8a5a64', hillNear: '#6e4852', haze: '#9a6a58', silhouette: '#4a3040',
    wallA: '#5f4358', wallB: '#543c50', wallShade: '#4a3547',
    windowDim: '#3a2c40', windowLit: '#ffca7a', windowOpacity: 0.85,
    water: '#d98a5e', waterLight: '#f6b070',
    ground: '#5d7a4a', groundShade: '#4d6a3e',
    viaduct: '#8d7f86', viaductShade: '#726469',
    trainBody: '#e8ddd2', trainShade: '#c4b8ac', trainWindow: '#2a2130', headlight: true,
    canopy: '#3f6b45', canopyShade: '#325638', trunk: '#4a3a2e', fruit: '#f97316',
    stars: false,
    orb: { x: 780, y: 100, r: 30, color: '#ff9a5e', glow: 0.75 },
    cloud: '#f6c9ae', cloudOpacity: 0.4,
  },
  night: {
    skyTop: '#0a1128', skyMid: '#16204a', skyBottom: '#2b3a66',
    label: 'the night city of Nagpur',
    hillFar: '#243352', hillNear: '#1b2740', haze: '#1e2a4a', silhouette: '#141c30',
    wallA: '#1e2740', wallB: '#232c47', wallShade: '#171e33',
    windowDim: '#2a3352', windowLit: '#ffca7a', windowOpacity: 0.95,
    water: '#27406b', waterLight: '#3d5a8a',
    ground: '#1f3329', groundShade: '#182822',
    viaduct: '#494f66', viaductShade: '#3a4054',
    trainBody: '#cfd4de', trainShade: '#a8aebe', trainWindow: '#1a2130', headlight: true,
    canopy: '#24402f', canopyShade: '#1c3325', trunk: '#33291f', fruit: '#f97316',
    stars: true,
    orb: { x: 760, y: 70, r: 20, color: '#e8ecf4', glow: 0.5 },
    cloud: null, cloudOpacity: 0,
  },
}

/** The main skyline: varied houses and blocks, base at y=344. */
interface BuildingSpec {
  x: number
  w: number
  h: number
  roof: 'flat' | 'pitch'
  cols: number
  seed: number
}

const BUILDINGS: BuildingSpec[] = [
  { x: 0, w: 72, h: 92, roof: 'flat', cols: 3, seed: 2 },
  { x: 80, w: 54, h: 124, roof: 'flat', cols: 2, seed: 5 },
  { x: 142, w: 64, h: 74, roof: 'pitch', cols: 3, seed: 1 },
  { x: 214, w: 80, h: 138, roof: 'flat', cols: 4, seed: 4 },
  { x: 302, w: 48, h: 96, roof: 'pitch', cols: 2, seed: 3 },
  { x: 358, w: 66, h: 112, roof: 'flat', cols: 3, seed: 6 },
  { x: 432, w: 40, h: 70, roof: 'pitch', cols: 2, seed: 1 },
  { x: 800, w: 62, h: 128, roof: 'flat', cols: 3, seed: 5 },
  { x: 870, w: 48, h: 84, roof: 'pitch', cols: 2, seed: 2 },
  { x: 926, w: 70, h: 142, roof: 'flat', cols: 4, seed: 7 },
  { x: 1004, w: 54, h: 98, roof: 'pitch', cols: 3, seed: 3 },
  { x: 1066, w: 64, h: 118, roof: 'flat', cols: 3, seed: 6 },
  { x: 1138, w: 62, h: 88, roof: 'pitch', cols: 2, seed: 1 },
]

/** A hazy far skyline band behind the main one, base at y=330: [x, width, height]. */
const FAR_BUILDINGS: Array<[number, number, number]> = [
  [4, 46, 44], [58, 32, 64], [96, 52, 40], [156, 36, 58], [198, 46, 50], [252, 30, 68],
  [288, 54, 42], [348, 36, 60], [392, 46, 54], [446, 30, 46], [640, 36, 58], [780, 42, 48],
  [830, 30, 62], [1080, 36, 50], [1150, 44, 56],
]

const STARS: Array<[number, number, number, number]> = [
  [60, 40, 1.2, 0], [140, 90, 0.9, 1.1], [220, 30, 1.4, 0.5], [300, 120, 1, 1.7],
  [380, 60, 1.2, 0.8], [460, 26, 0.9, 2.2], [540, 100, 1.3, 1.4], [620, 44, 1, 0.3],
  [700, 130, 1.1, 2.6], [780, 34, 1.4, 1.9], [860, 96, 0.9, 0.6], [940, 50, 1.2, 2.4],
  [1020, 120, 1, 1.2], [1100, 36, 1.3, 0.9], [1160, 88, 1, 2.0], [180, 150, 0.9, 1.5],
  [520, 160, 1, 2.8], [880, 150, 1.1, 0.4], [340, 170, 0.9, 1.8], [1060, 150, 1, 2.5],
]

const CLOUDS = [
  { x: 150, y: 86, s: 1, d: 44 },
  { x: 620, y: 56, s: 0.8, d: 58 },
  { x: 980, y: 104, s: 1.15, d: 50 },
]

const VIADUCT_PILLARS = [60, 200, 340, 480, 620, 760, 900, 1040, 1160]

const ORCHARD: Array<[number, number]> = Array.from({ length: 20 }, (_, i) => [30 + i * 60, 392 + (i % 2) * 12])

function rectPath(x: number, y: number, w: number, h: number): string {
  return `M${x} ${y}h${w}v${h}h${-w}z`
}

function circlePath(cx: number, cy: number, r: number): string {
  return `M${cx - r} ${cy}a${r} ${r} 0 1 0 ${2 * r} 0a${r} ${r} 0 1 0 ${-2 * r} 0`
}

/** The skyline bodies in two alternating tones, plus their roofs, as two paths. */
function buildingPaths(): { toneA: string; toneB: string; roofs: string } {
  let toneA = ''
  let toneB = ''
  let roofs = ''
  for (const [i, b] of BUILDINGS.entries()) {
    const top = 344 - b.h
    const body = rectPath(b.x, top, b.w, b.h)
    if (i % 2 === 0) toneA += body
    else toneB += body
    roofs += b.roof === 'flat'
      ? rectPath(b.x - 2, top - 4, b.w + 4, 6)
      : `M${b.x - 2} ${top} L${b.x + b.w / 2} ${top - 15} L${b.x + b.w + 2} ${top} Z`
  }
  return { toneA, toneB, roofs }
}

/** Window panes of the skyline, split into the lit and the dim group. */
function windowPaths(windowLit: string | null): [string, string] {
  let lit = ''
  let dim = ''
  for (const b of BUILDINGS) {
    const top = 344 - b.h
    const rows = Math.max(2, Math.floor((b.h - 16) / 26))
    const step = (b.w - 23) / Math.max(1, b.cols - 1)
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < b.cols; c++) {
        const pane = rectPath(b.x + 8 + c * step, top + 10 + r * 24, 7, 9)
        if (windowLit !== null && (r * b.cols + c + b.seed) % 4 === 0) lit += pane
        else dim += pane
      }
    }
  }
  return [lit, dim]
}

/** A horse silhouette for the Zero Mile pillar, facing right by default. */
const HORSE_PATH =
  'M3 8a9 4.5 0 1 0 18 0a9 4.5 0 1 0 -18 0z' +
  'M16 6L20 -1L23 0L19 7Z' +
  'M20 -2L26 -1L25 2L21 1Z' +
  'M2 10h2v8h-2z M7 10h2v8h-2z M14 10h2v8h-2z M18 10h2v8h-2z' +
  'M2 4L-2 2L0 6Z'

/** One metro car: white body, orange stripe, dark windows and doors. */
function TrainCar({ x, front, palette }: { x: number; front: boolean; palette: ScenePalette }) {
  return (
    <g transform={`translate(${x} 0)`}>
      {/* Contact shadow on the deck, then a thin dark outline: at dawn and dusk the
          cream body sits on a peach sky, and these make the train read at any phase. */}
      <rect x={2} y={356} width={64} height={3} rx={1.5} fill="#000000" opacity={0.16} />
      <rect x={0} y={328} width={66} height={28} rx={5} fill={palette.trainBody} stroke="#1a1410" strokeOpacity={0.3} strokeWidth={1} />
      <rect x={2} y={328} width={62} height={4} rx={2} fill={palette.trainShade} opacity={0.7} />
      <rect x={0} y={344} width={66} height={6} fill="var(--c-line-orange)" />
      {[8, 26, 44].map((wx) => (
        <rect key={wx} x={wx} y={332} width={14} height={9} rx={2} fill={palette.trainWindow} />
      ))}
      <rect x={22} y={330} width={4} height={14} rx={1} fill={palette.trainShade} />
      <rect x={40} y={330} width={4} height={14} rx={1} fill={palette.trainShade} />
      {front && (
        <g>
          <path d="M66 330q8 6 8 14v12h-8z" fill={palette.trainBody} />
          {palette.headlight && <circle cx={70} cy={348} r={6} fill="#fff6d8" opacity={0.35} />}
          <circle cx={70} cy={348} r={2.5} fill="#fff6d8" />
        </g>
      )}
    </g>
  )
}

/** True on phone-width screens, where the scene shows a closer crop on the landmarks. */
function useNarrow(): boolean {
  const [narrow, setNarrow] = useState(() => typeof window !== 'undefined' && window.matchMedia('(max-width: 640px)').matches)
  useEffect(() => {
    const mq = window.matchMedia('(max-width: 640px)')
    const onChange = () => setNarrow(mq.matches)
    mq.addEventListener('change', onChange)
    return () => mq.removeEventListener('change', onChange)
  }, [])
  return narrow
}

export function CityScene({ phase }: { phase: ScenePhase }) {
  const uid = useId().replace(/[^a-zA-Z0-9]/g, '')
  const palette = PALETTES[phase]
  const narrow = useNarrow()
  const hillsRef = useRef<SVGGElement>(null)
  const cityRef = useRef<SVGGElement>(null)
  const treesRef = useRef<SVGGElement>(null)
  const { toneA, toneB, roofs } = buildingPaths()
  const [litWindows, dimWindows] = windowPaths(palette.windowLit)

  // Slight parallax: the far layers lag behind the scroll, the foreground
  // trees lead it. Skipped entirely under reduced motion.
  useEffect(() => {
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return
    let raf = 0
    const update = (): void => {
      raf = 0
      const y = Math.min(window.scrollY, 900)
      if (hillsRef.current) hillsRef.current.style.transform = `translateY(${(y * 0.08).toFixed(1)}px)`
      if (cityRef.current) cityRef.current.style.transform = `translateY(${(y * 0.04).toFixed(1)}px)`
      if (treesRef.current) treesRef.current.style.transform = `translateY(${(-y * 0.025).toFixed(1)}px)`
    }
    const onScroll = (): void => {
      if (raf === 0) raf = requestAnimationFrame(update)
    }
    window.addEventListener('scroll', onScroll, { passive: true })
    update()
    return () => {
      window.removeEventListener('scroll', onScroll)
      if (raf !== 0) cancelAnimationFrame(raf)
    }
  }, [])

  return (
    <svg
      viewBox={narrow ? '330 0 540 420' : '0 0 1200 420'}
      className="absolute inset-0 h-full w-full"
      preserveAspectRatio="xMidYMax slice"
      role="img"
      aria-label={`Illustration of ${palette.label}: the skyline, Futala lake and a metro train crossing the viaduct`}
    >
      <defs>
        <linearGradient id={`sky-${uid}`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor={palette.skyTop} />
          <stop offset="55%" stopColor={palette.skyMid} />
          <stop offset="100%" stopColor={palette.skyBottom} />
        </linearGradient>
        {/* Soft multi-stop glow so the sun or moon reads as a light source, not a flat disc. */}
        <radialGradient id={`orb-${uid}`}>
          <stop offset="0%" stopColor={palette.orb?.color ?? '#fde047'} stopOpacity={palette.orb?.glow ?? 0.4} />
          <stop offset="40%" stopColor={palette.orb?.color ?? '#fde047'} stopOpacity={(palette.orb?.glow ?? 0.4) * 0.45} />
          <stop offset="75%" stopColor={palette.orb?.color ?? '#fde047'} stopOpacity={(palette.orb?.glow ?? 0.4) * 0.12} />
          <stop offset="100%" stopColor={palette.orb?.color ?? '#fde047'} stopOpacity={0} />
        </radialGradient>
      </defs>

      {/* Sky */}
      <rect x={0} y={0} width={1200} height={420} fill={`url(#sky-${uid})`} />
      {palette.stars && (
        <path className="star-twinkle" d={STARS.map(([x, y, r]) => circlePath(x, y, r)).join('')} fill="#e8ecf4" />
      )}
      {palette.orb !== null && (
        <g>
          <circle cx={palette.orb.x} cy={palette.orb.y} r={palette.orb.r * 3.2} fill={`url(#orb-${uid})`} />
          <circle cx={palette.orb.x} cy={palette.orb.y} r={palette.orb.r} fill={palette.orb.color} />
          {/* Bright core highlight so the disc has depth. */}
          <circle cx={palette.orb.x} cy={palette.orb.y} r={palette.orb.r * 0.45} fill="#fffbe9" opacity={0.6} />
        </g>
      )}
      {palette.cloud !== null && palette.cloudOpacity > 0 &&
        CLOUDS.map((cloud) => (
          <g
            key={cloud.x}
            className="cloud-drift"
            style={{ animationDuration: `${cloud.d}s` }}
            transform={`translate(${cloud.x} ${cloud.y}) scale(${cloud.s})`}
            opacity={palette.cloudOpacity}
            fill={palette.cloud ?? undefined}
          >
            <ellipse cx={0} cy={0} rx={34} ry={10} />
            <ellipse cx={22} cy={-6} rx={24} ry={9} />
            <ellipse cx={-24} cy={-4} rx={20} ry={8} />
          </g>
        ))}
      {/* Birds used to fly through this sky, right across the hero heading. They now
          live in the Landing hero, away from the text. */}

      {/* Hills and the hazy far skyline */}
      <g ref={hillsRef}>
        <path d="M0 312Q120 246 260 284T520 260T780 292T1040 264T1200 286V344H0Z" fill={palette.hillFar} opacity={0.55} />
        <path d="M0 330Q160 282 340 308T680 294T1000 316T1200 298V344H0Z" fill={palette.hillNear} opacity={0.7} />
        <path
          d={FAR_BUILDINGS.flatMap(([x, w, h]) => [rectPath(x, 330 - h, w, h), rectPath(x - 2, 326 - h, w + 4, 4)]).join('')}
          fill={palette.haze}
          opacity={0.6}
        />
      </g>

      {/* The city and the ground are lifted 30 units so the skyline, the train
          and the viaduct all sit inside the first 720px of the viewport. The
          shift lives on this wrapper, not on the parallax-ref'd group, whose
          inline style.transform would override an SVG transform attribute. */}
      <g transform="translate(0 -30)">
      {/* The city: skyline, landmarks and Futala lake */}
      <g ref={cityRef}>
        <path d={toneA} fill={palette.wallA} />
        <path d={toneB} fill={palette.wallB} />
        <path d={roofs} fill={palette.wallShade} />
        <path d={dimWindows} fill={palette.windowDim} fillOpacity={palette.windowOpacity} />
        {palette.windowLit !== null && <path d={litWindows} fill={palette.windowLit} fillOpacity={palette.windowOpacity} />}

        {/* Zero Mile pillar with its four horses */}
        <g fill={palette.silhouette}>
          <path d={HORSE_PATH} transform="translate(498 326) scale(-1 1)" />
          <path d={HORSE_PATH} transform="translate(522 326) scale(-1 1)" />
          <path d={HORSE_PATH} transform="translate(574 326)" />
          <path d={HORSE_PATH} transform="translate(598 326)" />
        </g>
        <rect x={540} y={322} width={40} height={22} fill={palette.viaductShade} />
        <rect x={554} y={258} width={12} height={66} fill={palette.viaductShade} />
        <rect x={549} y={250} width={22} height={8} rx={2} fill={palette.viaductShade} />
        <circle cx={560} cy={246} r={4} fill={palette.viaductShade} />

        {/* Deekshabhoomi: stepped base, ribbed drum, dome and spire */}
        <g>
          <rect x={672} y={332} width={106} height={12} fill={palette.wallShade} />
          <rect x={682} y={322} width={86} height={10} fill={palette.wallA} />
          <rect x={692} y={312} width={66} height={10} fill={palette.wallShade} />
          <rect x={700} y={282} width={50} height={30} fill={palette.wallA} />
          <path d={[708, 716, 724, 732, 740].map((x) => rectPath(x, 284, 2, 26)).join('')} fill={palette.wallShade} />
          <path d="M700 282a25 24 0 0 1 50 0z" fill={palette.wallA} />
          <rect x={718} y={256} width={14} height={4} fill={palette.wallShade} />
          <rect x={722} y={238} width={6} height={20} fill={palette.wallA} />
          <circle cx={725} cy={234} r={5} fill={palette.wallShade} />
        </g>

        {/* Futala lake with ghats and reflections */}
        <g>
          <rect x={0} y={344} width={1200} height={32} fill={palette.water} />
          <path d="M700 350a25 12 0 0 0 50 0z" fill={palette.waterLight} opacity={0.35} />
          <path d="M120 346q80 14 160 0v18h-160z" fill={palette.waterLight} opacity={0.18} />
          <path d="M420 348q70 12 140 0v16h-140z" fill={palette.waterLight} opacity={0.15} />
          <path
            d={[rectPath(92, 352, 64, 7), rectPath(100, 359, 56, 7), rectPath(108, 366, 48, 7), rectPath(1044, 356, 52, 7), rectPath(1052, 363, 44, 7)].join('')}
            fill={palette.viaductShade}
            opacity={0.9}
          />
          <path
            d={[[160, 352, 90], [420, 360, 120], [760, 354, 100], [900, 366, 80], [300, 370, 60]].map(([x, y, w]) => rectPath(x, y, w, 2)).join('')}
            fill={palette.waterLight}
            opacity={0.45}
          />
        </g>
      </g>

      {/* Ground, orchard, viaduct and the train */}
      <g>
        {/* Ground and pillars reach past the viewBox bottom (420) so the -30 lift leaves no gap. */}
        <rect x={0} y={376} width={1200} height={74} fill={palette.ground} />
        <rect x={0} y={376} width={1200} height={6} fill={palette.groundShade} opacity={0.6} />
        {/* Trunks first, then canopies of three sizes, so the orchard reads as trees. */}
        <path
          d={ORCHARD.map(([x, y], i) => rectPath(x - 1.5, y + 3, 3, 9 + (i % 3))).join('')}
          fill={palette.trunk}
        />
        <path
          d={ORCHARD.map(([x, y], i) => circlePath(x, y, 7 + (i % 3))).join('')}
          fill={palette.canopyShade}
        />
        <path
          d={ORCHARD.filter((_, i) => i % 3 === 0).map(([x, y]) => circlePath(x + 3, y - 2, 1.6)).join('')}
          fill={palette.fruit}
        />
        <rect x={0} y={356} width={1200} height={10} fill={palette.viaduct} />
        <rect x={0} y={356} width={1200} height={2.5} fill="#ffffff" opacity={0.22} />
        <rect x={0} y={366} width={1200} height={3} fill="#000000" opacity={0.12} />
        <path
          d={VIADUCT_PILLARS.flatMap((x) => [rectPath(x - 3, 366, 18, 5), rectPath(x, 371, 12, 79)]).join('')}
          fill={palette.viaduct}
        />
        <g className="train-run">
          <TrainCar x={0} front={false} palette={palette} />
          <TrainCar x={70} front={false} palette={palette} />
          <TrainCar x={140} front palette={palette} />
        </g>
      </g>
      </g>

      {/* Orange trees in front of everything — the city's namesake */}
      <g ref={treesRef}>
        <g>
          <rect x={64} y={330} width={9} height={90} fill={palette.trunk} />
          <path d={circlePath(46, 318, 30) + circlePath(86, 304, 26) + circlePath(68, 344, 24)} fill={palette.canopy} />
          <circle cx={40} cy={326} r={16} fill={palette.canopyShade} opacity={0.7} />
          <path
            d={[[36, 306], [58, 296], [74, 318], [90, 310], [50, 332], [80, 336], [64, 306], [44, 340]].map(([x, y]) => circlePath(x, y, 3.2)).join('')}
            fill={palette.fruit}
          />
        </g>
        <g>
          <rect x={1132} y={330} width={9} height={90} fill={palette.trunk} />
          <path d={circlePath(1150, 318, 30) + circlePath(1110, 304, 26) + circlePath(1130, 344, 24)} fill={palette.canopy} />
          <circle cx={1156} cy={326} r={16} fill={palette.canopyShade} opacity={0.7} />
          <path
            d={[[1160, 306], [1140, 296], [1124, 318], [1108, 310], [1148, 332], [1118, 336], [1134, 306], [1154, 340]].map(([x, y]) => circlePath(x, y, 3.2)).join('')}
            fill={palette.fruit}
          />
        </g>
      </g>
    </svg>
  )
}