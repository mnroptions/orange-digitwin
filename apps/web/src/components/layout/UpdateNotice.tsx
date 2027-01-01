import { useEffect, useState } from 'react'
import { Button } from '../ui/Button'
import { UPDATE_EVENT, applyUpdate } from '../../pwa'

/** Small card that appears when a new version of the app is ready to activate. */
export function UpdateNotice() {
  const [visible, setVisible] = useState(false)
  useEffect(() => {
    const onUpdate = () => setVisible(true)
    window.addEventListener(UPDATE_EVENT, onUpdate)
    return () => window.removeEventListener(UPDATE_EVENT, onUpdate)
  }, [])
  if (!visible) return null
  return (
    <div
      role="status"
      className="fixed inset-x-4 bottom-24 z-50 mx-auto max-w-sm rounded-xl border border-border bg-surface p-4 shadow-lg md:bottom-6 md:left-auto md:right-6 md:w-80"
    >
      <p className="text-sm text-ink">A new version of Orange DigiTwin is ready.</p>
      <div className="mt-3 flex gap-2">
        <Button
          size="sm"
          onClick={() => {
            setVisible(false)
            applyUpdate()
          }}
        >
          Reload
        </Button>
        <Button size="sm" variant="ghost" onClick={() => setVisible(false)}>
          Later
        </Button>
      </div>
    </div>
  )
}