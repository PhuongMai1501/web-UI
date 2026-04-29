import { useState } from 'react'
import s from './AskForm.module.css'

export default function AskForm({ message, onSubmit }) {
  const [answer, setAnswer] = useState('')

  const handleSubmit = (e) => {
    e.preventDefault()
    if (!answer.trim()) return
    onSubmit(answer.trim())
    setAnswer('')
  }

  return (
    <div className={s.container}>
      <div className={s.icon}>🙋</div>
      <div className={s.content}>
        <p className={s.title}>Agent cần thêm thông tin</p>
        <p className={s.message}>{message}</p>
        <form className={s.form} onSubmit={handleSubmit}>
          <input
            className={s.input}
            value={answer}
            onChange={e => setAnswer(e.target.value)}
            placeholder="Nhập câu trả lời..."
            autoFocus
          />
          <button className={s.btn} type="submit" disabled={!answer.trim()}>
            Gửi
          </button>
        </form>
      </div>
    </div>
  )
}
