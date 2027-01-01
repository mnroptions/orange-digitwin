/** The fixed seams between the three parts of the app. Extend it, do not change what is here. */
import type { Object3D, PerspectiveCamera, Scene, WebGLRenderer } from 'three'

/** Local metres: x east, z south, y up; origin is Sitabuldi station. */
export interface Spot { x: number; z: number }
export type Layer = 'buildings' | 'roads' | 'metro' | 'water' | 'parks' | 'trees' | 'traffic' | 'people' | 'labels'
export type Weather = 'clear' | 'haze' | 'rain'
export type Quality = 'low' | 'medium' | 'high'
export type ViewMode = 'orbit' | 'fly' | 'walk' | 'ride' | 'tour'
export interface Picked { kind: 'building' | 'station' | 'train' | 'landmark' | 'road'; id: string; title: string; lines: string[]; at: Spot }

/** world/: made by createWorld(canvas). */
export interface World {
  scene: Scene; camera: PerspectiveCamera; renderer: WebGLRenderer
  /** Called every frame with real seconds since the last frame and the simulated time (ms since 1970). */
  onFrame(fn: (dt: number, simNow: number) => void): () => void
  flyTo(to: Spot, opts?: { distance?: number; pitch?: number; heading?: number; seconds?: number }): Promise<void>
  /** Keeps an object in view until undefined is passed. */
  follow(target: Object3D | undefined, opts?: { distance?: number; cab?: boolean }): void
  setMode(m: ViewMode): void
  /** Simulated clock: now (ms) and speed (1, 10, 60); speed 0 stands still. */
  clock: { now(): number; set(ms: number): void; speed: number; live(): void }
  setWeather(w: Weather): void; setLayer(l: Layer, on: boolean): void; setQuality(q: Quality | 'auto'): void
  /** Ground units that can be picked. Return undefined when the object is not yours. */
  addPicker(fn: (hit: Object3D, instance: number | undefined, at: Spot) => Picked | undefined): void
  onPick(fn: (p: Picked | undefined) => void): () => void
  heightAt(s: Spot): number
  stats(): { fps: number; triangles: number; calls: number; buildings: number; tiles: number }
  ready: Promise<void>; dispose(): void
}
export interface TrainInfo { id: string; line: string; from: string; to: string; next: string; nextAt: number; load: number; object: Object3D }
export interface StationInfo { id: string; line: string; name: string; nameMr: string; km: number; at: Spot }
export interface Trip { legs: { line: string; from: StationInfo; to: StationInfo; toward: string; departs: number; arrives: number; stops: number }[]; walkMetres: number; departs: number; arrives: number; fare: number }
/** transit/: made by createTransit(world). */
export interface Transit {
  stations: StationInfo[]; trains(): TrainInfo[]
  departures(stationId: string, count?: number): { line: string; to: string; at: number; load: number }[]
  plan(from: Spot | string, to: Spot | string, at: number): Trip[]
  ready: Promise<void>
}
