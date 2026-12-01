// Komentorivikysely demoa varten ilman HTTP-palvelinta.
// Ajo app-backend/-kansiossa: npm run ask "Kysymys" (RAG) tai npm run ask:l1 "Kysymys" (ilman RAGia)
import { answerQuestion } from "./answer.js";
import { closePool } from "./db.js";

const args = process.argv.slice(2);
const mode = args.includes("--l1") ? "L1" : "L2";
const question = args.filter((a) => a !== "--l1").join(" ").trim();

if (!question) {
  console.error('Anna kysymys: npm run ask "Kysymys tähän"');
  process.exitCode = 1;
} else {
  try {
    const { answer, chunks } = await answerQuestion(question, mode);

    console.log(`\nKysymys: ${question}  [${mode}]\n\n${answer}`);
    if (chunks.length > 0) {
      console.log("\nHaetut katkelmat (pienempi etäisyys = lähempänä):");
      for (const c of chunks) {
        console.log(`  ${c.distance.toFixed(3)} | ${c.docTitle} > ${c.section}`);
      }
    }
  } finally {
    await closePool();
  }
}
