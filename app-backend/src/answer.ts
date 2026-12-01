// Yhteinen vastausputki chat-reitille, ask-komennolle ja evaluoinnille
import { askClaude, type Mode } from "./claude.js";
import { searchChunks, type SearchResult } from "./search.js";

export const K = 3; // montako katkelmaa vastaukseen haetaan

export async function answerQuestion(
  question: string,
  mode: Mode = "L2",
): Promise<{ answer: string; chunks: SearchResult[] }> {
  // L1: ei hakua eikä katkelmia
  const chunks = mode === "L2" ? await searchChunks(question, K) : [];
  const answer = await askClaude(question, chunks, mode);
  return { answer, chunks };
}
