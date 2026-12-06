
import { useCallback, useEffect, useMemo, useState } from 'react';

const API_URL = 'http://127.0.0.1:5000/api/prediksi/prioritas';

// Prediksi menggunakan API AI, bukan data simulasi.
export const USING_SAMPLE_DATA = false;

// Mengambil hasil prediksi dari backend
export async function getPrediksiPrioritas() {
  const response = await fetch(API_URL, {
    method: 'GET',
    headers: {
      Accept: 'application/json'
    }
  });

  let result;

  try {
    result = await response.json();
  } catch {
    throw new Error('Respons backend bukan format JSON yang valid.');
  }

  if (!response.ok || !result.success) {
    throw new Error(
      result.message || 'Gagal mengambil hasil prediksi AI.'
    );
  }

  return Array.isArray(result.data) ? result.data : [];
}

export function usePrediksiPrioritas(data) {
  const [results, setResults] = useState([]);
  const [state, setState] = useState('loading');
  const [error, setError] = useState('');
  const [reloadKey, setReloadKey] = useState(0);

  // Mengambil prediksi dari backend
  const loadPrediksi = useCallback(async () => {
    try {
      setState('loading');
      setError('');

      const rows = await getPrediksiPrioritas();

      setResults(rows);
      setState('ok');
    } catch (err) {
      console.error('Gagal mengambil prediksi AI:', err);

      setResults([]);
      setError(err.message || 'Terjadi kesalahan saat mengambil prediksi.');
      setState('error');
    }
  }, []);

  useEffect(() => {
    let active = true;

    async function load() {
      try {
        setState('loading');
        setError('');

        const rows = await getPrediksiPrioritas();

        if (!active) return;

        setResults(rows);
        setState('ok');
      } catch (err) {
        console.error('Gagal mengambil prediksi AI:', err);

        if (!active) return;

        setResults([]);
        setError(err.message || 'Terjadi kesalahan saat mengambil prediksi.');
        setState('error');
      }
    }

    load();

    return () => {
      active = false;
    };
  }, [reloadKey]);

  // Menghubungkan hasil prediksi dengan batch_id
  const byBatch = useMemo(() => {
    const map = new Map();

    results.forEach((item) => {
      map.set(String(item.batch_id), item);
    });

    return map;
  }, [results]);

  const reload = useCallback(() => {
    setReloadKey((key) => key + 1);
  }, []);

  return {
    state,
    error,
    byBatch,
    reload
  };
}
