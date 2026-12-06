import { useState } from 'react'
import { askChat, type ChatResponse } from './api'
import './App.css'

const MAX_QUESTION_LENGTH = 500 // sama raja kuin backendissä

function App() {
  const [question, setQuestion] = useState('')
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [result, setResult] = useState<ChatResponse | null>(null)

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault() // estää selaimen oman lomakkeenlähetyksen (sivun uudelleenlataus)
    setError(null)
    setLoading(true)
    try {
      setResult(await askChat(question.trim()))
    } catch (err) {
      setResult(null)
      setError(err instanceof Error ? err.message : 'Tuntematon virhe.')
    } finally {
      setLoading(false) // sammuu sekä onnistuessa että epäonnistuessa
    }
  }

  const canSubmit = question.trim() !== '' && question.length <= MAX_QUESTION_LENGTH && !loading

  return (
    <main>
      <h1>HPcoaching-valmennusavustaja</h1>

      <form onSubmit={handleSubmit}>
        <label htmlFor="question">Kysy valmennuksesta</label>
        <textarea
          id="question"
          value={question}
          onChange={(e) => setQuestion(e.target.value)}
          rows={3}
          disabled={loading}
        />
        <button type="submit" disabled={!canSubmit}>
          Kysy
        </button>
      </form>

      {loading && <p>Haetaan vastausta…</p>}
      {error && <p role="alert">{error}</p>}

      {result && (
        <section>
          <h2>Vastaus</h2>
          {/* Tekstinä: React escapaa sisällön, joten mallin tuottama HTML ei tulkitu koodiksi */}
          <p className="answer">{result.answer}</p>

          <h2>Lähteet</h2>
          <ul>
            {result.sources.map((s, i) => (
              <li key={i}>
                {s.sourceUrl ? <a href={s.sourceUrl}>{s.docTitle}</a> : s.docTitle} › {s.section}
              </li>
            ))}
          </ul>
        </section>
      )}
    </main>
  )
}

export default App
