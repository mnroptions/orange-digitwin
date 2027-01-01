import { useSearchParams } from 'react-router'
import { TwinMap } from '../components/map/TwinMap'

export function MapPage() {
  const [params] = useSearchParams()
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <h1 className="sr-only">Map</h1>
      <p className="sr-only">Live positions of trains on both lines. Pan, zoom and travel through the day.</p>
      <TwinMap atParam={params.get('at')} />
    </div>
  )
}