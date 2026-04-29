import { useState, useEffect, useRef } from 'react'
import s from './ChatPanel.module.css'

export default function ChatPanel({ messages, status, onSend }) {
  const [input, setInput] = useState('')
  const bottomRef = useRef(null)
  const inputRef = useRef(null)

  const isBlocked = status === 'blocked'
  const canSend = isBlocked && input.trim()

  // Auto scroll xuống khi có message mới
  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' })
  }, [messages])

  // Focus input khi agent hỏi
  useEffect(() => {
    if (isBlocked) inputRef.current?.focus()
  }, [isBlocked])

  const handleSend = () => {
    if (!canSend) return
    onSend(input.trim())
    setInput('')
  }

  const handleKey = (e) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault()
      handleSend()
    }
  }

  return (
    <aside className={s.panel}>
      <div className={s.header}>
        <span className={s.title}>💬 Chat với Agent</span>
        <span className={`${s.dot} ${s[status]}`} />
      </div>

      <div className={s.messages}>
        {messages.length === 0 && (
          <div className={s.empty}>Bắt đầu chạy agent để xem conversation</div>
        )}
        {messages.map((msg, i) => (
          <div key={i} className={`${s.msg} ${s[msg.role]}`}>
            <div className={s.bubble}>
              {msg.role === 'agent' && (
                <span className={`${s.tag} ${s['tag_' + (msg.type || 'info')]}`}>
                  {msg.type === 'ask' ? '🙋 Hỏi' :
                   msg.type === 'step' ? `⚙ Step ${msg.step}` :
                   msg.type === 'done' ? '✅ Done' :
                   msg.type === 'error' ? '⚠ Lỗi' : '🤖'}
                </span>
              )}
              <p className={s.text}>{msg.text}</p>
              {msg.timestamp && <span className={s.time}>{msg.timestamp}</span>}
            </div>
          </div>
        ))}
        <div ref={bottomRef} />
      </div>

      <div className={`${s.inputArea} ${isBlocked ? s.active : ''}`}>
        {isBlocked && (
          <p className={s.hint}>⬆ Agent đang chờ câu trả lời của bạn</p>
        )}
        <div className={s.inputRow}>
          <textarea
            ref={inputRef}
            className={s.input}
            value={input}
            onChange={e => setInput(e.target.value)}
            onKeyDown={handleKey}
            placeholder={isBlocked ? 'Nhập câu trả lời… (Enter để gửi)' : 'Chờ agent hỏi…'}
            disabled={!isBlocked}
            rows={2}
          />
          <button
            className={s.sendBtn}
            onClick={handleSend}
            disabled={!canSend}
          >
            ➤
          </button>
        </div>
      </div>
    </aside>
  )
}
