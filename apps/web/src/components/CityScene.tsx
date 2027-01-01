import { useId } from 'react'

/**
 * The living hero scene: Nagpur as a hand-drawn SVG city.
 * Morning, day, evening and night follow the India clock (pass or replay
 * time), a metro train runs along the viaduct, and the city's landmarks are
 * drawn: the orange trees that give the city its name, the Zero Mile Stone,
 * the Deekshabhoomi dome and the ghats of Futala Lake.
 *
 * Raster note: repeated shapes (stars, windows, tree fruit, building rows) are
 * merged into a few <path> elements — identical pixels, far fewer draw calls,
 * which keeps first paint cheap on low-CPU machines.
 */

export type ScenePhase = 'morning' | 'day' | 'evening' | 'night'

/** India hour (0..24, fractional) to the phase of the scene. */
export function phaseForHour(hour: number): ScenePhase {
  if (hour >= 5 && hour < 9) return 'morning'
  if (hour >= 9 && hour < 17) return 'day'
  if (hour >= 17 && hour < 19.5) return 'evening'
  return 'night'
}

interface Palette {
  skyTop: string
  skyBottom: string
  far: string
  near: string
  nearAlt: string
  ground: string
  groundDark: string
  windowLit: string
  windowDim: string
  tree: string
  treeFruit: string
  water: string
  stone: string
  dome: string
  domeBand: string
  orb: string | null
  cloud: string | null
  stars: boolean
  windowOpacity: number
  label: string
}

const PALETTES: Record<ScenePhase, Palette> = {
  morning: {
    skyTop: '#f2a95c',
    skyBottom: '#fbd9b4',
    far: '#c49d8a',
    near: '#a4836d',
    nearAlt: '#b39179',
    ground: '#c7a97f',
    groundDark: '#a5856a',
    windowLit: '#fde68a',
    windowDim: '#8a6f4d',
    tree: '#3f7d4e',
    treeFruit: '#f97316',
    water: '#8ec3de',
    stone: '#8a7a63',
    dome: '#efe3cd',
    domeBand: '#b45309',
    orb: '#fcd34d',
    cloud: '#fff3e0',
    stars: false,
    windowOpacity: 0.35,
    label: 'morning light over Nagpur',
  },
  day: {
    skyTop: '#5aa7e0',
    skyBottom: '#d7eaf8',
    far: '#b9a68c',
    near: '#9c8a70',
    nearAlt: '#ab9a80',
    ground: '#c7a97f',
    groundDark: '#a98a63',
    windowLit: '#fef3c7',
    windowDim: '#8a6f4d',
    tree: '#3f7d4e',
    treeFruit: '#f97316',
    water: '#7fb8d9',
    stone: '#8a7a63',
    dome: '#efe3cd',
    domeBand: '#b45309',
    orb: '#fde047',
    cloud: '#ffffff',
    stars: false,
    windowOpacity: 0.3,
    label: 'a clear day over Nagpur',
  },
  evening: {
    skyTop: '#e8683a',
    skyBottom: '#f9c9a0',
    far: '#7d5a6e',
    near: '#5f4156',
    nearAlt: '#6d4a61',
    ground: '#8a5f49',
    groundDark: '#5d4238',
    windowLit: '#fbbf24',
    windowDim: '#3d2a3f',
    tree: '#2c5240',
    treeFruit: '#f97316',
    water: '#5a7f9e',
    stone: '#5e4a52',
    dome: '#d8b9a5',
    domeBand: '#b45309',
    orb: '#fb923c',
    cloud: '#f6c9ae',
    stars: false,
    windowOpacity: 0.75,
    label: 'evening over Nagpur',
  },
  night: {
    skyTop: '#171227',
    skyBottom: '#3a2a45',
    far: '#2b2140',
    near: '#3a2d4f',
    nearAlt: '#43345a',
    ground: '#2a2136',
    groundDark: '#1d1628',
    windowLit: '#fbbf24',
    windowDim: '#241c33',
    tree: '#1e3a2c',
    treeFruit: '#ea580c',
    water: '#1f3a5c',
    stone: '#3a2f47',
    dome: '#4a3d5c',
    domeBand: '#92400e',
    orb: '#f5f0dc',
    cloud: null,
    stars: true,
    windowOpacity: 0.95,
    label: 'the night city of Nagpur',
  },
}

/** Sun and moon placement per phase: low and warm in the east at dawn, high at noon, low in the west at dusk. */
const ORB_POS: Record<ScenePhase, { x: number; y: number }> = {
  morning: { x: 180, y: 140 },
  day: { x: 1080, y: 70 },
  evening: { x: 170, y: 140 },
  night: { x: 1090, y: 70 },
}

interface Building {
  x: number
  w: number
  h: number
  windows: number
}

const BASELINE = 340
const VIADUCT_Y = 300

const buildings: Building[] = [
  { x: 250, w: 46, h: 72, windows: 3 },
  { x: 306, w: 34, h: 104, windows: 2 },
  { x: 350, w: 52, h: 58, windows: 3 },
  { x: 640, w: 36, h: 88, windows: 2 },
  { x: 686, w: 54, h: 64, windows: 3 },
  { x: 750, w: 32, h: 96, windows: 2 },
  { x: 792, w: 50, h: 70, windows: 3 },
  { x: 852, w: 40, h: 110, windows: 2 },
  { x: 1010, w: 38, h: 82, windows: 3 },
  { x: 1058, w: 52, h: 60, windows: 2 },
  { x: 1120, w: 44, h: 98, windows: 3 },
]

const stars: [number, number][] = [
  [70, 36], [160, 22], [240, 52], [330, 30], [430, 18], [520, 44], [610, 26],
  [700, 56], [820, 20], [920, 40], [1010, 24], [1130, 46], [390, 70], [560, 76], [950, 80],
]

function rectPath(x: number, y: number, w: number, h: number): string {
  return `M${x} ${y}h${w}v${h}h${-w}z`
}

function roundRectPath(x: number, y: number, w: number, h: number, r: number): string {
  return `M${x + r} ${y}h${w - 2 * r}a${r} ${r} 0 0 1 ${r} ${r}v${h - 2 * r}a${r} ${r} 0 0 1 ${-r} ${r}h${-(w - 2 * r)}a${r} ${r} 0 0 1 ${-r} ${-r}v${-(h - 2 * r)}a${r} ${r} 0 0 1 ${r} ${-r}z`
}

function circlePath(cx: number, cy: number, r: number): string {
  return `M${cx - r} ${cy}a${r} ${r} 0 1 0 ${2 * r} 0a${r} ${r} 0 1 0 ${-2 * r} 0`
}

/** Window panes of the buildings, split into the two opacity groups. */
function windowPaths(): [string, string] {
  let bright = ''
  let dim = ''
  buildings.forEach((b, i) => {
    for (let row = 0; row < b.windows; row++) {
      const cols = Math.max(1, Math.floor(b.w / 14))
      for (let col = 0; col < cols; col++) {
        const pane = rectPath(b.x + 6 + col * 14, BASELINE - b.h + 10 + row * 18, 7, 9)
        if ((row + col + i) % 3 === 0) bright += pane
        else dim += pane
      }
    }
  })
  return [bright, dim]
}

/** An orange tree: trunk, canopy of three circles and a few fruits. */
function OrangeTree({ x, y, s = 1, canopy, fruit }: { x: number; y: number; s?: number; canopy: string; fruit: string }) {
  const r = 14 * s
  return (
    <g>
      <rect x={x - 2 * s} y={y - 26 * s} width={4 * s} height={26 * s} rx={1} fill="#7c5a3a" />
      <circle cx={x - 10 * s} cy={y - 30 * s} r={r} fill={canopy} />
      <circle cx={x + 10 * s} cy={y - 30 * s} r={r} fill={canopy} />
      <circle cx={x} cy={y - 42 * s} r={r * 1.15} fill={canopy} />
      <circle cx={x - 7 * s} cy={y - 34 * s} r={2.4 * s} fill={fruit} />
      <circle cx={x + 8 * s} cy={y - 40 * s} r={2.4 * s} fill={fruit} />
      <circle cx={x + 2 * s} cy={y - 28 * s} r={2.4 * s} fill={fruit} />
    </g>
  )
}

/** One train car: body, orange stripe, windows and a headlight. */
function Car({ x, nose = false }: { x: number; nose?: boolean }) {
  return (
    <g>
      <rect x={x} y={VIADUCT_Y - 24} width={62} height={24} rx={nose ? 10 : 4} fill="#e9e2d8" />
      <rect x={x + 2} y={VIADUCT_Y - 11} width={58} height={5} fill="#f97316" />
      <path
        d={[0, 1, 2].map((i) => roundRectPath(x + 8 + i * 18, VIADUCT_Y - 20, 13, 8, 2)).join('')}
        fill="#1c1424"
        fillOpacity={0.85}
      />
      {nose && <circle cx={x + 56} cy={VIADUCT_Y - 3} r={2.4} fill="#fde68a" />}
    </g>
  )
}

export function CityScene({ phase }: { phase: ScenePhase }) {
  const uid = useId().replace(/[^a-zA-Z0-9]/g, '')
  const p = PALETTES[phase]
  const [brightWindows, dimWindows] = windowPaths()
  const skyId = `sky-${uid}`
  const waterId = `water-${uid}`
  const orbId = `orb-${uid}`
  const hazeId = `haze-${uid}`
  return (
    <svg
      viewBox="0 0 1200 420"
      className="absolute inset-0 h-full w-full"
      preserveAspectRatio="xMidYMax slice"
      role="img"
      aria-label={`Illustration of ${p.label} with a metro train running along the viaduct`}
    >
      <defs>
        <linearGradient id={skyId} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor={p.skyTop} />
          <stop offset="100%" stopColor={p.skyBottom} />
        </linearGradient>
        <linearGradient id={waterId} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor={p.water} />
          <stop offset="100%" stopColor={p.skyBottom} />
        </linearGradient>
        <radialGradient id={orbId}>
          <stop offset="0%" stopColor={p.orb ?? '#fde047'} stopOpacity={0.55} />
          <stop offset="100%" stopColor={p.orb ?? '#fde047'} stopOpacity={0} />
        </radialGradient>
        <linearGradient id={hazeId} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor={p.skyBottom} stopOpacity={0} />
          <stop offset="100%" stopColor={p.skyBottom} stopOpacity={0.3} />
        </linearGradient>
      </defs>

      {/* Sky */}
      <rect x="0" y="0" width="1200" height="420" fill={`url(#${skyId})`} />
      {p.stars && <path d={stars.map(([x, y]) => circlePath(x, y, 1.7)).join('')} fill="#f5f0dc" fillOpacity={0.75} />}
      {p.orb && (
        <>
          <circle cx={ORB_POS[phase].x} cy={ORB_POS[phase].y} r={70} fill={`url(#${orbId})`} />
          <circle cx={ORB_POS[phase].x} cy={ORB_POS[phase].y} r={22} fill={p.orb} />
        </>
      )}
      {p.cloud && (
        <g fill={p.cloud} fillOpacity={0.55}>
          <path d={circlePath(240, 62, 14) + circlePath(262, 54, 18) + circlePath(286, 64, 12) + circlePath(263, 68, 13)} />
          <path d={circlePath(878, 96, 11) + circlePath(898, 88, 15) + circlePath(918, 98, 9) + circlePath(898, 102, 10)} />
        </g>
      )}
      {/* Crescent moon at night: a light circle with an offset circle of the
          sky colour punched over it */}
      {phase === 'night' && (
        <>
          <circle cx={1090} cy={70} r={14} fill="#f5f0dc" />
          <circle cx={1096} cy={64} r={12} fill={p.skyTop} />
        </>
      )}

      {/* Horizon haze pushes the far skyline back and softens the join to the sky */}
      <rect x="0" y={BASELINE - 190} width="1200" height="190" fill={`url(#${hazeId})`} />

      {/* Far silhouette row for depth */}
      <path
        d={[
          rectPath(0, BASELINE - 54, 70, 54),
          rectPath(100, BASELINE - 70, 46, 70),
          rectPath(180, BASELINE - 44, 56, 44),
          rectPath(480, BASELINE - 60, 60, 60),
          rectPath(540, BASELINE - 84, 44, 84),
          rectPath(940, BASELINE - 50, 50, 50),
          rectPath(1150, BASELINE - 66, 50, 66),
        ].join('')}
        fill={p.far}
      />

      {/* City buildings in two tones, each with a parapet, so the skyline reads as depth */}
      <path
        d={buildings.filter((_, i) => i % 2 === 0).map((b) => roundRectPath(b.x, BASELINE - b.h, b.w, b.h, 2)).join('')}
        fill={p.near}
      />
      <path
        d={buildings.filter((_, i) => i % 2 === 1).map((b) => roundRectPath(b.x, BASELINE - b.h, b.w, b.h, 2)).join('')}
        fill={p.nearAlt}
      />
      <path
        d={buildings.filter((_, i) => i % 2 === 0).map((b) => rectPath(b.x - 2, BASELINE - b.h, b.w + 4, 4)).join('')}
        fill={p.nearAlt}
      />
      <path
        d={buildings.filter((_, i) => i % 2 === 1).map((b) => rectPath(b.x - 2, BASELINE - b.h, b.w + 4, 4)).join('')}
        fill={p.near}
      />
      <path d={dimWindows} fill={p.windowDim} fillOpacity={p.windowOpacity} />
      <path d={brightWindows} fill={p.windowLit} fillOpacity={p.windowOpacity} />

      {/* Deekshabhoomi dome — the great Buddhist stupa */}
      <g>
        <rect x={382} y={BASELINE - 18} width={120} height={18} rx={3} fill={p.stone} />
        <rect x={396} y={BASELINE - 30} width={92} height={14} rx={3} fill={p.dome} />
        <path d={`M${404} ${BASELINE - 30}a38 34 0 0 1 76 0z`} fill={p.dome} />
        <path d={`M${404} ${BASELINE - 34}a38 34 0 0 1 76 0z`} fill={p.domeBand} opacity={0.5} />
        <rect x={437} y={BASELINE - 84} width={10} height={22} rx={2} fill={p.domeBand} />
        <path d={`M447 ${BASELINE - 88}h16l-4 5l4 5h-16z`} fill={p.domeBand} />
      </g>

      {/* Zero Mile Stone */}
      <g>
        <rect x={120} y={BASELINE - 10} width={54} height={10} rx={2} fill={p.stone} />
        <path d={`M132 ${BASELINE - 10}v-34a6 6 0 0 1 6-6h8a6 6 0 0 1 6 6v34z`} fill={p.stone} />
        <rect x={134} y={BASELINE - 40} width={26} height={3} rx={1} fill={p.domeBand} opacity={0.6} />
      </g>

      {/* Futala Lake with its ghats */}
      <g>
        <path d={`M540 ${BASELINE + 6}q40 -16 90 -8t90 10q-40 14 -90 10t-90 -12z`} fill={`url(#${waterId})`} opacity={0.9} />
        <path d={`M560 ${BASELINE + 4}h70`} stroke={p.skyBottom} strokeWidth={2} opacity={0.5} />
        <path d={`M590 ${BASELINE + 9}h50`} stroke={p.skyBottom} strokeWidth={2} opacity={0.35} />
        <path d={`M640 ${BASELINE + 6}l34 -10v22h-34z`} fill={p.stone} />
        <path d={`M648 ${BASELINE + 2}h20v14h-20z`} fill={p.groundDark} opacity={0.6} />
      </g>

      {/* Ground */}
      <rect x="0" y={BASELINE} width="1200" height={420 - BASELINE} fill={p.ground} />
      <rect x="0" y={BASELINE + 56} width="1200" height={420 - BASELINE - 56} fill={p.groundDark} />

      {/* Orange trees — the city's namesake */}
      <OrangeTree x={44} y={BASELINE + 46} s={1.25} canopy={p.tree} fruit={p.treeFruit} />
      <OrangeTree x={108} y={BASELINE + 52} s={1} canopy={p.tree} fruit={p.treeFruit} />
      <OrangeTree x={950} y={BASELINE + 48} s={1.15} canopy={p.tree} fruit={p.treeFruit} />
      <OrangeTree x={1160} y={BASELINE + 54} s={1} canopy={p.tree} fruit={p.treeFruit} />

      {/* Viaduct: deck and pillars */}
      <rect x="0" y={VIADUCT_Y} width="1200" height="12" rx="4" fill={p.stone} />
      <path
        d={Array.from({ length: 10 }, (_, i) => roundRectPath(30 + i * 126, VIADUCT_Y + 12, 14, 56, 2)).join('')}
        fill={p.stone}
      />

      {/* The train runs across the viaduct */}
      <g className="train-run">
        <Car x={0} nose />
        <Car x={70} />
        <Car x={140} />
      </g>
    </svg>
  )
}