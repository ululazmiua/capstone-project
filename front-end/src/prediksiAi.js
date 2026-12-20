
import { useCallback, useEffect, useMemo, useState } from 'react';
import axios from 'axios';

const SYSTEM_API_URL = (import.meta.env.VITE_API_URL || 'http://127.0.0.1:5000').replace(/\/$/, '');
const API_URL = `${SYSTEM_API_URL}/api/prediksi/prioritas`;

// Mengambil hasil prediksi dari backend
export async function getPrediksiPrioritas() {
  let response;

  try {
    response = await axios({
      url: API_URL,
      method: 'GET',
      headers: {
        Accept: 'application/json'
      },
      validateStatus: () => true
    });
  } catch {
    throw new Error('Backend tidak dapat dihubungi. Pastikan server berjalan.');
  }

  const result = response.data;

  if (!result || typeof result !== 'object') {
    throw new Error('Respons backend bukan format JSON yang valid.');
  }

  if (response.status < 200 || response.status >= 300 || !result.success) {
    throw new Error(
      result.message || 'Gagal mengambil hasil prediksi AI.'
    );
  }

  return Array.isArray(result.data) ? result.data : [];
}

export function usePrediksiPrioritas() {
  const [results, setResults] = useState([]);
  const [state, setState] = useState('loading');
  const [error, setError] = useState('');
  const [reloadKey, setReloadKey] = useState(0);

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
