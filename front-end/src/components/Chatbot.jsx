import { useEffect, useRef, useState } from 'react'
import logo from '../../Logo.jpg'
import { clearChatHistory, getChatHistory, sendChatMessage } from '../chatApi.js'

const quickQuestions = [
  'Produk apa yang hampir kedaluwarsa?',
  'Stok mana yang perlu dijual dulu?',
  'Produk apa yang paling laris?',
  'Rekomendasi untuk minggu ini',
]

function inline(text) {
  return text.split(/(\*\*[^*]+\*\*)/g).map((part, i) =>
    part.startsWith('**') && part.endsWith('**') ? (
      <strong key={i} className="font-semibold">
        {part.slice(2, -2)}
      </strong>
    ) : (
      part
    )
  )
}

function MessageText({ text }) {
  const blocks = []
  text.split('\n').forEach((line) => {
    const item = line.match(/^\s*[-•]\s+(.*)$/)
    const last = blocks[blocks.length - 1]
    if (item) {
      if (last?.type === 'list') last.items.push(item[1])
      else blocks.push({ type: 'list', items: [item[1]] })
    } else if (line.trim()) {
      blocks.push({ type: 'p', text: line })
    }
  })

  return (
    <div className="space-y-1.5">
      {blocks.map((block, i) =>
        block.type === 'list' ? (
          <ul key={i} className="list-disc space-y-1 pl-4">
            {block.items.map((item, j) => (
              <li key={j}>{inline(item)}</li>
            ))}
          </ul>
        ) : (
          <p key={i}>{inline(block.text)}</p>
        )
      )}
    </div>
  )
}

function Icon({ d, size = 18, stroke = 2 }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={stroke}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d={d} />
    </svg>
  )
}

const icons = {
  chat: 'M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z',
  close: 'M6 6l12 12M18 6 6 18',
  send: 'M22 2 11 13M22 2l-7 20-4-9-9-4 20-7z',
  trash: 'M3 6h18M8 6V4h8v2M19 6l-1 14H6L5 6',
}

function BotAvatar() {
  return (
    <span className="relative h-7 w-7 flex-none overflow-hidden rounded-full border border-[#e4eae5] bg-white">
      <img src={logo} alt="" className="absolute left-[-11px] top-[-7px] w-[48px] max-w-none" />
    </span>
  )
}

export default function Chatbot({ user, onLogout }) {
  const [open, setOpen] = useState(false)
  const [messages, setMessages] = useState([])
  const [history, setHistory] = useState('idle')
  const [historyRequest, setHistoryRequest] = useState(0)
  const loadedRequest = useRef(-1)
  const [input, setInput] = useState('')
  const [sending, setSending] = useState(false)
  const [failed, setFailed] = useState(null)
  const listRef = useRef(null)
  const inputRef = useRef(null)

  const token = user?.token
  const firstName = (user?.full_name || user?.name || user?.username || '').trim().split(' ')[0]

  useEffect(() => {
    if (listRef.current) listRef.current.scrollTop = listRef.current.scrollHeight
  }, [messages, sending, failed, open, history])

  useEffect(() => {
    if (open) inputRef.current?.focus()
  }, [open])

  useEffect(() => {
    if (!open) return undefined
    function handleKey(event) {
      if (event.key === 'Escape') setOpen(false)
    }
    document.addEventListener('keydown', handleKey)
    return () => document.removeEventListener('keydown', handleKey)
  }, [open])

  useEffect(() => {
    if (!open || loadedRequest.current === historyRequest) return undefined
    loadedRequest.current = historyRequest
    let active = true
    let pending = true

    setHistory('loading')
    getChatHistory(token)
      .then((list) => {
        if (!active) return
        setMessages(list)
      })
      .catch((err) => {
        if (!active) return
        setFailed({ code: err.code, message: err.message })
      })
      .finally(() => {
        pending = false
        if (active) setHistory('ready')
      })

    return () => {
      active = false
      if (pending) loadedRequest.current = -1
    }
  }, [open, historyRequest, token])

  async function send(text) {
    const question = text.trim()
    if (!question || sending) return

    setMessages((list) => [...list, { id: `user-${Date.now()}`, role: 'user', text: question }])
    setInput('')
    setFailed(null)
    setSending(true)

    try {
      const reply = await sendChatMessage(token, question)
      setMessages((list) => [...list, reply])
    } catch (err) {
      setFailed({ code: err.code, message: err.message, question })
    } finally {
      setSending(false)
    }
  }

  async function retry() {
    if (!failed) return
    if (failed.question) {
      setMessages((list) => {
        const last = list[list.length - 1]
        return last?.role === 'user' && last.text === failed.question ? list.slice(0, -1) : list
      })
      send(failed.question)
    } else {
      setFailed(null)
      setHistoryRequest((n) => n + 1)
    }
  }

  function handleKeyDown(event) {
    if (event.key === 'Enter' && !event.shiftKey) {
      event.preventDefault()
      send(input)
    }
  }

  async function clearChat() {
    try {
      await clearChatHistory(token)
      setMessages([])
      setFailed(null)
    } catch (err) {
      setFailed({ code: err.code, message: err.message })
    }
  }

  return (
    <>
      {!open && (
        <div className="fixed bottom-4 right-4 z-40 flex flex-col items-end gap-2 sm:bottom-6 sm:right-6">
          <div
            className="chat-hint pointer-events-none hidden rounded-xl rounded-br-sm border border-[#e2e8e4] bg-white px-3 py-2 text-xs font-semibold text-[#19352e] shadow-[0_8px_22px_rgba(25,53,46,0.12)] sm:block"
            aria-hidden="true"
          >
            Ada yang bisa dibantu? 👋
          </div>
          <button
            type="button"
            onClick={() => setOpen(true)}
            aria-label="Buka asisten AI"
            className="chat-fab group relative flex items-center gap-2 rounded-full bg-[#104b6b] py-3 pl-3.5 pr-4 text-sm font-semibold text-white shadow-[0_10px_28px_rgba(16,75,107,0.35)] transition duration-200 hover:-translate-y-0.5 hover:bg-[#0c3d58] hover:shadow-[0_14px_32px_rgba(16,75,107,0.45)] active:translate-y-0"
          >
            <span className="chat-fab-ring pointer-events-none absolute inset-0 rounded-full" aria-hidden="true" />
            <span className="chat-fab-icon relative">
              <Icon d={icons.chat} size={20} />
            </span>
            <span className="relative hidden sm:inline">Tanya Asisten</span>
          </button>
        </div>
      )}

      {open && (
        <section
          role="dialog"
          aria-label="Asisten Royal PetCare"
          className="chat-panel fixed inset-0 z-50 flex flex-col overflow-hidden bg-white sm:inset-auto sm:bottom-6 sm:right-6 sm:h-[min(600px,calc(100vh-48px))] sm:w-[390px] sm:rounded-2xl sm:border sm:border-[#e2e8e4] sm:shadow-[0_18px_48px_rgba(25,53,46,0.18)]"
        >
          <header className="flex items-center gap-3 bg-[#104b6b] px-4 py-3.5 text-white">
            <span className="relative h-9 w-9 flex-none overflow-hidden rounded-xl bg-white">
              <img src={logo} alt="" className="absolute left-[-16px] top-[-10px] w-[68px] max-w-none" />
            </span>
            <span className="min-w-0 flex-1">
              <span className="block text-sm font-bold leading-tight">Asisten Royal PetCare</span>
              <span className="block text-[11px] leading-tight text-[#b5d3df]">
                Seputar stok, kedaluwarsa &amp; penjualan
              </span>
            </span>
            {messages.length > 0 && (
              <button
                type="button"
                onClick={clearChat}
                aria-label="Hapus percakapan"
                title="Hapus percakapan"
                className="rounded-lg p-2 text-[#d4e7ef] transition hover:bg-white/10 hover:text-white"
              >
                <Icon d={icons.trash} size={17} />
              </button>
            )}
            <button
              type="button"
              onClick={() => setOpen(false)}
              aria-label="Tutup asisten"
              className="rounded-lg p-2 text-[#d4e7ef] transition hover:bg-white/10 hover:text-white"
            >
              <Icon d={icons.close} size={18} />
            </button>
          </header>

          <div ref={listRef} className="flex-1 space-y-3 overflow-y-auto bg-[#f5f7f4] px-4 py-4 text-[13px] leading-relaxed">
            <div className="flex items-end gap-2">
              <BotAvatar />
              <div className="max-w-[85%] rounded-2xl rounded-bl-md border border-[#e4eae5] bg-white px-3.5 py-2.5 text-[#19352e]">
                Halo{firstName ? `, ${firstName}` : ''}! Saya asisten Royal PetCare. Tanyakan apa saja soal stok,
                tanggal kedaluwarsa, atau penjualan toko.
              </div>
            </div>

            {history === 'loading' && (
              <p className="text-center text-[11px] text-[#9aa7a2]">Memuat riwayat percakapan...</p>
            )}

            {history === 'ready' && messages.length === 0 && (
              <div className="pl-9">
                <p className="mb-2 text-[11px] font-semibold text-[#788984]">Coba tanyakan:</p>
                <div className="flex flex-col items-start gap-2">
                  {quickQuestions.map((q) => (
                    <button
                      key={q}
                      type="button"
                      onClick={() => send(q)}
                      disabled={sending}
                      className="rounded-full border border-[#cfe0d6] bg-white px-3 py-1.5 text-left text-xs font-semibold text-[#17735b] transition hover:border-[#17735b] hover:bg-[#f0f7f2]"
                    >
                      {q}
                    </button>
                  ))}
                </div>
              </div>
            )}

            {messages.map((m) =>
              m.role === 'user' ? (
                <div key={m.id} className="chat-message flex justify-end">
                  <div className="max-w-[85%] whitespace-pre-wrap rounded-2xl rounded-br-md bg-[#104b6b] px-3.5 py-2.5 text-white">
                    {m.text}
                  </div>
                </div>
              ) : (
                <div key={m.id} className="chat-message flex items-end gap-2">
                  <BotAvatar />
                  <div className="max-w-[85%] rounded-2xl rounded-bl-md border border-[#e4eae5] bg-white px-3.5 py-2.5 text-[#19352e]">
                    <MessageText text={m.text} />
                  </div>
                </div>
              )
            )}

            {sending && (
              <div className="flex items-end gap-2" aria-live="polite">
                <BotAvatar />
                <div className="rounded-2xl rounded-bl-md border border-[#e4eae5] bg-white px-3.5 py-3">
                  <span className="sr-only">Asisten sedang mengetik</span>
                  <span className="flex gap-1" aria-hidden="true">
                    {[0, 150, 300].map((delay) => (
                      <span
                        key={delay}
                        className="h-1.5 w-1.5 animate-bounce rounded-full bg-[#8aa39a]"
                        style={{ animationDelay: `${delay}ms` }}
                      />
                    ))}
                  </span>
                </div>
              </div>
            )}

            {failed && (
              <div className="pl-9" role="alert">
                <div className="rounded-xl bg-[#fbeae7] px-3.5 py-2.5 text-xs text-[#a43e32]">
                  {failed.message}{' '}
                  {failed.code === 'TIDAK_LOGIN' ? (
                    onLogout && (
                      <button type="button" className="font-bold underline" onClick={onLogout}>
                        Login ulang
                      </button>
                    )
                  ) : (
                    <button type="button" className="font-bold underline" onClick={retry}>
                      Coba lagi
                    </button>
                  )}
                </div>
              </div>
            )}
          </div>

          <form
            className="border-t border-[#e4eae5] bg-white px-3 pb-3 pt-2.5"
            onSubmit={(event) => {
              event.preventDefault()
              send(input)
            }}
          >
            <div className="flex items-end gap-2 rounded-xl border border-[#dfe7e1] bg-white px-3 py-2 focus-within:border-[#7eae96]">
              <textarea
                ref={inputRef}
                rows={1}
                value={input}
                maxLength={500}
                onChange={(event) => setInput(event.target.value)}
                onKeyDown={handleKeyDown}
                placeholder="Tulis pertanyaan..."
                className="max-h-28 min-h-[22px] flex-1 resize-none bg-transparent text-[13px] leading-snug text-[#19352e] outline-none placeholder:text-[#9aa7a2]"
              />
              <button
                type="submit"
                disabled={!input.trim() || sending || history === 'loading'}
                aria-label="Kirim pertanyaan"
                className="flex h-8 w-8 flex-none items-center justify-center rounded-lg bg-[#104b6b] text-white transition hover:bg-[#0c3d58] disabled:bg-[#c9d6dd]"
              >
                <Icon d={icons.send} size={15} />
              </button>
            </div>
            <p className="mt-1.5 text-center text-[10px] text-[#9aa7a2]">
              Enter untuk kirim · Shift + Enter untuk baris baru
            </p>
          </form>
        </section>
      )}
    </>
  )
}
