import { useSearchParams } from 'react-router'
import { City3D } from '../components/city/City3D'

export function CityPage() {
  const [params] = useSearchParams()
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <h1 className="sr-only">3D city</h1>
      <p className="sr-only">The metro network in three dimensions. Turn, zoom and follow the trains through the day.</p>
      <City3D atParam={params.get('at')} />
    </div>
  )
}