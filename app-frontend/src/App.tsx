import { useEffect, useRef, useState } from 'react'
import { askChat, type Source } from './api'
import './App.css'

const MAX_QUESTION_LENGTH = 500 // sama raja kuin backendissä

// Yksi viesti keskustelussa. Lähteet kuuluvat vain avustajan viesteihin.
interface Message {
  role: 'user' | 'assistant'
  text: string
  sources?: Source[]
}

function App() {
  const [question, setQuestion] = useState('')
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [messages, setMessages] = useState<Message[]>([])
  const bottomRef = useRef<HTMLDivElement>(null) // viite viestialueen lopussa olevaan tyhjään elementtiin

  // Vierittää viestialueen loppuun, kun viestit, lataustila tai virhe muuttuvat (ei ensimmäisellä kerralla)
  useEffect(() => {
    if (messages.length === 0) return
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' })
  }, [messages, loading, error])

  // Kutsutaan sekä painikkeesta (lomake) että Enter-näppäimestä (näppäintapahtuma)
  async function handleSubmit(e: React.SyntheticEvent) {
    e.preventDefault() // estää lomakkeen sivunlatauksen ja Enterin rivinvaihdon
    const asked = question.trim()
    setQuestion('') // tyhjentää kentän; teksti on jo talteen muuttujassa asked
    setError(null)
    setLoading(true)
    // Funktiomuoto (prev => ...) lisää viestin sen hetkisen listan perään
    setMessages((prev) => [...prev, { role: 'user', text: asked }])
    try {
      const res = await askChat(asked)
      setMessages((prev) => [...prev, { role: 'assistant', text: res.answer, sources: res.sources }])
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Tuntematon virhe.')
    } finally {
      setLoading(false) // sammuu sekä onnistuessa että epäonnistuessa
    }
  }

  const canSubmit = question.trim() !== '' && question.length <= MAX_QUESTION_LENGTH && !loading

  return (
    <main>
      <h1>HPcoaching valmennusavustaja 🏋️</h1>

      <div className="messages">
        {messages.map((m, i) => (
          // Lista vain kasvaa lopusta, joten indeksi kelpaa avaimeksi
          <div key={i} className={`bubble ${m.role}`}>
            {/* Tekstinä: React escapaa sisällön, joten mallin tuottama HTML ei tulkitu koodiksi */}
            <p className="text">{m.text}</p>
            {m.sources && m.sources.length > 0 && (
              <div className="sources">
                <p className="sources-title">Haetut lähteet:</p>
                <ul>
                  {m.sources.map((s, j) => (
                    <li key={j}>
                      {s.sourceUrl ? <a href={s.sourceUrl}>{s.docTitle}</a> : s.docTitle} › {s.section}
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </div>
        ))}

        {/* Viestialueen sisällä, jotta ne vierittyvät mukana eivätkä siirrä kirjoituskenttää */}
        {loading && <p>Haetaan vastausta…</p>}
        {error && <p role="alert">{error}</p>}
        <div ref={bottomRef} />
      </div>

      <form onSubmit={handleSubmit}>
        <label htmlFor="question">Kysy valmennuksesta</label>
        {/* Laatikko, jonka sisällä ovat sekä tekstikenttä että lähetyspainike */}
        <div className="input-box">
          <textarea
            id="question"
            value={question}
            onChange={(e) => setQuestion(e.target.value)}
            onKeyDown={(e) => {
              // Enter lähettää, Shift+Enter tekee rivinvaihdon
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault()
                if (canSubmit) handleSubmit(e)
              }
            }}
            rows={1}
          />
          <button type="submit" className="send" disabled={!canSubmit} aria-label="Lähetä kysymys">
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="white"
              strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M12 19V5M5 12l7-7 7 7" />
            </svg>
          </button>
        </div>
      </form>
    </main>
  )
}

export default App
