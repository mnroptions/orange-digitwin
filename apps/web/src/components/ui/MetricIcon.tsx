import { Bell, Car, Users, Wind, Zap } from 'lucide-react'

/** The small icon that names an alert's metric at a glance. */
export function MetricIcon({ metric, className }: { metric: string; className?: string }) {
  switch (metric) {
    case 'passengers':
      return <Users className={className} />
    case 'power_kw':
      return <Zap className={className} />
    case 'pm25':
      return <Wind className={className} />
    case 'traffic':
      return <Car className={className} />
    default:
      return <Bell className={className} />
  }
}