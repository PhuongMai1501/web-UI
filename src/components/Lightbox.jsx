import { useEffect } from 'react'
import s from './Lightbox.module.css'

export default function Lightbox({ src, alt, onClose }) {
  useEffect(() => {
    const onKey = (e) => { if (e.key === 'Escape') onClose() }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])

  return (
    <div className={s.overlay} onClick={onClose}>
      <div className={s.container} onClick={e => e.stopPropagation()}>
        <button className={s.close} onClick={onClose}>✕</button>
        <img src={src} alt={alt || 'screenshot'} className={s.img} />
        {alt && <p className={s.caption}>{alt}</p>}
      </div>
    </div>
  )
}
