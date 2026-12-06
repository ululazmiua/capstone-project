import { useEffect, useMemo, useState } from 'react'
export const USING_SAMPLE_DATA = true

function sampleResult(batch) {
  const days = Number(batch.days_until_expiry)
  const priority = days <= 30
  const closeness = priority
    ? 0.72 + ((30 - Math.max(days, 0)) / 30) * 0.25
    : 0.7 + (Math.min(days, 180) / 180) * 0.25

  return {
    product_id: batch.product_id,
    batch_id: batch.batch_id,
    priority_sale_flag: priority,
    priority_label: priority ? 'prioritas' : 'bukan prioritas',
    probability: Math.round(closeness * 100) / 100,
  }
}

export async function getPrediksiPrioritas(batches) {
  const candidates = batches.filter(
    (batch) =>
      Number(batch.current_stock) > 0 &&
      Number(batch.days_until_expiry) >= 0
  )

  return candidates.map(sampleResult)
}

// Mengembalikan hasil prediksi per batch_id.
// state: 'loading' | 'ok' | 'error'
export function usePrediksiPrioritas(data) {
  const [results, setResults] = useState([])
  const [state, setState] = useState('loading')
  const [reloadKey, setReloadKey] = useState(0)

  useEffect(() => {
    let active = true
    setState('loading')

    getPrediksiPrioritas(data)
      .then((rows) => {
        if (!active) return
        setResults(Array.isArray(rows) ? rows : [])
        setState('ok')
      })
      .catch(() => {
        if (active) setState('error')
      })

    return () => {
      active = false
    }
  }, [data, reloadKey])

  const byBatch = useMemo(() => {
    const map = new Map()
    results.forEach((item) => map.set(String(item.batch_id), item))
    return map
  }, [results])

  return {
    state,
    byBatch,
    reload: () => setReloadKey((key) => key + 1),
  }
}
