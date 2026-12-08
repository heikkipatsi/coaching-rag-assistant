// Backendin /api/chat-rajapinnan vastaus (distance jätetään pois, asiakas ei sitä tarvitse)
export interface Source {
  docTitle: string
  section: string
  sourceUrl: string // tyhjä merkkijono, jos lähteellä ei ole osoitetta (oma aineisto)
}

export interface ChatResponse {
  answer: string
  sources: Source[]
}

// Lähettää kysymyksen backendille. Frontend käyttää aina L2:ta,
// joten mode-kenttää ei lähetetä (backendin oletus on L2).
export async function askChat(question: string): Promise<ChatResponse> {
  let res: Response
  try {
    res = await fetch('/api/chat', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ question }),
    })
  } catch {
    // fetch heittää vain, jos yhteys ei muodostu lainkaan (esim. Vite tai verkko alhaalla).
    // Jos vain backend on alhaalla, proxy vastaa itse virhekoodilla (käsitellään alla).
    throw new Error('Palvelimeen ei saatu yhteyttä. Yritä myöhemmin uudelleen.')
  }

  if (!res.ok) {
    // Backend palauttaa virheessä { error: "..." }. Jos sitä ei ole, vastaus ei tullut backendiltä.
    const body: unknown = await res.json().catch(() => null)
    const message =
      body && typeof body === 'object' && 'error' in body && typeof body.error === 'string'
        ? body.error
        : 'Palvelu ei juuri nyt vastaa. Yritä hetken kuluttua uudelleen.'
    throw new Error(message)
  }

  return (await res.json()) as ChatResponse
}
