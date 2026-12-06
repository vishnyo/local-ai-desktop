import { useEffect, useState } from 'react'
import type { ModelStatus } from '../../shared/protocol'

export function useModelStatus(): ModelStatus {
  const [status, setStatus] = useState<ModelStatus>({ state: 'none' })
  useEffect(() => window.api.model.onStatus(setStatus), [])
  return status
}
