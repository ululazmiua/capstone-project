import axios from 'axios';

const SYSTEM_API_URL = (import.meta.env.VITE_API_URL || 'http://127.0.0.1:5000').replace(/\/$/, '');
const API_URL = `${SYSTEM_API_URL}/api/chat`;

const pesanError = {
  TIDAK_LOGIN: 'Sesi kamu sudah berakhir, silakan login ulang.',
  KUOTA_HABIS: 'Asisten sedang sibuk. Coba lagi beberapa saat lagi.',
  TIMEOUT: 'Asisten terlalu lama menjawab. Coba lagi.',
  TIDAK_TERHUBUNG: 'Asisten sedang tidak bisa dihubungi. Coba lagi.',
  UMUM: 'Asisten sedang tidak bisa menjawab. Coba lagi.',
};

export class ChatError extends Error {
  constructor(code) {
    super(pesanError[code] || pesanError.UMUM);
    this.code = code;
  }
}

function kodeDariStatus(status, code) {
  if (status === 401 || code === 'TIDAK_LOGIN') return 'TIDAK_LOGIN';
  if (status === 429 || code === 'KUOTA_HABIS') return 'KUOTA_HABIS';
  if (status === 504 || code === 'TIMEOUT') return 'TIMEOUT';
  return 'UMUM';
}

function rapikanPesan(item) {
  return {
    id: item.id,
    role: item.role === 'user' ? 'user' : 'bot',
    text: String(item.text || ''),
    created_at: item.created_at,
  };
}

async function chatRequest(token, { path = '', method = 'GET', data } = {}) {
  if (!token) throw new ChatError('TIDAK_LOGIN');

  let response;

  try {
    response = await axios({
      url: `${API_URL}${path}`,
      method,
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      data,
      timeout: 35000,
      validateStatus: () => true,
    });
  } catch (err) {
    console.error('Gagal menghubungi layanan chat:', err);
    throw new ChatError(err.code === 'ECONNABORTED' ? 'TIMEOUT' : 'TIDAK_TERHUBUNG');
  }

  const result = response.data;

  if (
    response.status < 200 ||
    response.status >= 300 ||
    !result ||
    typeof result !== 'object' ||
    result.success === false
  ) {
    console.error('Layanan chat gagal:', response.status, result);
    throw new ChatError(kodeDariStatus(response.status, result?.code));
  }

  return result;
}

// Mengambil riwayat chat milik akun yang sedang login
export async function getChatHistory(token) {
  const result = await chatRequest(token, { path: '/riwayat' });
  return Array.isArray(result.data) ? result.data.map(rapikanPesan) : [];
}

// Mengirim pertanyaan dan menerima jawaban asisten
export async function sendChatMessage(token, message) {
  const result = await chatRequest(token, {
    method: 'POST',
    data: { message },
  });

  if (!result.data || typeof result.data.text !== 'string') {
    throw new ChatError('UMUM');
  }

  return rapikanPesan({ ...result.data, role: 'bot' });
}

// Menghapus riwayat chat dari tampilan akun yang sedang login
export async function clearChatHistory(token) {
  await chatRequest(token, { path: '/riwayat', method: 'DELETE' });
}
