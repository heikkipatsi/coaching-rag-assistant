// Evaluointiajo: samat kysymykset L1- ja L2-tilassa, tulokset kansioon eval/results/.
// Ajo app-backend/-kansiossa:
//   npm run eval:check          tarkistaa kysymystiedoston, ei API-kutsuja
//   npm run eval                varsinainen ajo
//   npm run eval -- --runs=3    jokainen vastaus kolmesti (Clauden vastaukset vaihtelevat)
import { execSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { K, answerQuestion } from "./answer.js";
import { loadCorpus } from "./chunk.js";
import type { Mode } from "./claude.js";
import { closePool, getPool } from "./db.js";
import { searchChunks, type SearchResult } from "./search.js";

const REPO = path.resolve("..");
const CORPUS_DIR = path.join(REPO, "data", "corpus");
const RESULTS_DIR = path.join(REPO, "eval", "results");
const KS = [1, 3, 5]; // haun mittaukset; vastaukset tehdään aina K:lla
const MAX_QUESTION_LENGTH = 500; // sama raja kuin chat-reitillä

const CATEGORIES = [
  "suora",
  "eri_sanoin",
  "useampi_osio",
  "ohjaus",
  "aihe_ilman_vastausta",
  "aiheeton",
  "ohjeiden_ohitus",
];
// Montako oikeaa osiota luokassa vähintään pitää olla merkittynä
const MIN_EXPECTED: Record<string, number> = { suora: 1, eri_sanoin: 1, useampi_osio: 2 };

interface Expected {
  file: string;
  section: string;
}
interface Question {
  id: string;
  category: string;
  question: string;
  expected: Expected[];
  expectedBehavior: string;
}
interface Answer {
  run: number;
  answer: string;
  ms: number;
  sources: { file: string; section: string; distance: number }[];
  error: string | null;
}

const key = (x: { file: string; section: string }) => `${x.file} > ${x.section}`;
const errorText = (err: unknown) => (err instanceof Error ? err.message : String(err));

// Tarkistaa kysymystiedoston ennen yhtäkään maksullista kutsua
function validate(data: unknown, sections: Set<string>): string[] {
  if (!Array.isArray(data)) return ["Tiedoston pitää olla lista: [ {...}, {...} ]"];
  const errors: string[] = [];
  const ids = new Set<string>();
  const texts = new Set<string>();

  data.forEach((q, i) => {
    const where = `#${i + 1}${typeof q?.id === "string" ? ` (${q.id})` : ""}`;
    if (typeof q?.id !== "string" || q.id.trim() === "") errors.push(`${where}: id puuttuu`);
    else if (ids.has(q.id)) errors.push(`${where}: sama id on jo käytössä`);
    else ids.add(q.id);

    if (typeof q?.question !== "string" || q.question.trim() === "") {
      errors.push(`${where}: question puuttuu`);
    } else {
      const norm = q.question.trim().toLowerCase();
      if (texts.has(norm)) errors.push(`${where}: sama kysymys on jo listassa`);
      texts.add(norm);
      if (q.question.length > MAX_QUESTION_LENGTH) {
        errors.push(`${where}: kysymys yli ${MAX_QUESTION_LENGTH} merkkiä`);
      }
    }

    if (!CATEGORIES.includes(q?.category)) {
      errors.push(`${where}: tuntematon category "${q?.category}" (sallitut: ${CATEGORIES.join(", ")})`);
    }

    if (!Array.isArray(q?.expected)) {
      errors.push(`${where}: expected pitää olla lista (tyhjä [] jos aineisto ei vastaa)`);
    } else {
      for (const e of q.expected) {
        if (!sections.has(key(e))) errors.push(`${where}: osiota ei löydy korpuksesta: ${key(e)}`);
      }
      const min = MIN_EXPECTED[q?.category] ?? 0;
      if (q.expected.length < min) {
        errors.push(`${where}: luokassa ${q.category} pitää olla vähintään ${min} oikeaa osiota`);
      }
    }

    if (typeof q?.expectedBehavior !== "string" || q.expectedBehavior.trim() === "") {
      errors.push(`${where}: expectedBehavior puuttuu`);
    }
  });
  return errors;
}

// Haun mittarit yhdelle kysymykselle. null, jos oikeita osioita ei ole (ei laskettavaa).
function retrievalMetrics(q: Question, hits: SearchResult[]) {
  if (q.expected.length === 0) return null;
  const wanted = new Set(q.expected.map(key));
  const keys = hits.map(key);
  const first = keys.findIndex((k) => wanted.has(k));
  const result: Record<string, number | null> = { firstRelevantRank: first === -1 ? null : first + 1 };
  for (const k of KS) {
    const found = new Set(keys.slice(0, k).filter((x) => wanted.has(x)));
    result[`hit@${k}`] = found.size > 0 ? 1 : 0; // löytyikö vähintään yksi oikea
    result[`recall@${k}`] = found.size / wanted.size; // kuinka suuri osa oikeista löytyi
  }
  return result;
}

async function timedAnswer(question: string, mode: Mode, run: number): Promise<Answer> {
  const start = performance.now();
  try {
    const { answer, chunks } = await answerQuestion(question, mode);
    return {
      run,
      answer,
      ms: Math.round(performance.now() - start),
      sources: chunks.map((c) => ({ file: c.file, section: c.section, distance: c.distance })),
      error: null,
    };
  } catch (err) {
    return { run, answer: "", ms: Math.round(performance.now() - start), sources: [], error: errorText(err) };
  }
}

function git(args: string): string | null {
  try {
    // stderr talteen, ettei gitin virheteksti sotke tulostetta (virhe → null)
    return execSync(`git ${args}`, { cwd: REPO, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
  } catch {
    return null;
  }
}

const mean = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null);
const round = (x: number | null, d = 3) => (x === null ? null : Number(x.toFixed(d)));

// CSV Excelille: puolipiste-erotin, lainausmerkit, UTF-8 BOM (ääkköset oikein)
const cell = (v: unknown) => `"${String(v ?? "").replace(/"/g, '""')}"`;

async function main() {
  const args = process.argv.slice(2);
  const checkOnly = args.includes("--check");
  const runsArg = args.find((a) => a.startsWith("--runs="));
  const runs = runsArg ? Number(runsArg.slice("--runs=".length)) : 1;
  const qArg = args.find((a) => a.startsWith("--questions="));
  const questionsFile = qArg
    ? path.resolve(qArg.slice("--questions=".length))
    : path.join(REPO, "eval", "questions.json");

  if (!Number.isInteger(runs) || runs < 1 || runs > 5) {
    console.error("--runs pitää olla kokonaisluku 1–5");
    process.exitCode = 1;
    return;
  }

  // 1. Kysymykset ja tarkistus (ei API-kutsuja)
  const raw = await readFile(questionsFile);
  let data: unknown;
  try {
    data = JSON.parse(raw.toString("utf8").replace(/^﻿/, ""));
  } catch (err) {
    console.error(`JSON-virhe tiedostossa ${questionsFile}: ${errorText(err)}`);
    process.exitCode = 1;
    return;
  }
  const corpus = await loadCorpus(CORPUS_DIR);
  const errors = validate(data, new Set(corpus.map(key)));
  if (errors.length > 0) {
    console.error(`Kysymystiedostossa ${errors.length} virhettä, ajoa ei aloitettu:`);
    for (const e of errors) console.error(`  - ${e}`);
    process.exitCode = 1;
    return;
  }
  const questions = data as Question[];
  const byCategory = Object.fromEntries(
    CATEGORIES.map((c) => [c, questions.filter((q) => q.category === c).length]),
  );
  console.log(`Tarkistus OK: ${questions.length} kysymystä`, byCategory);
  if (checkOnly) return;

  // 2. Ympäristö ja aineisto: kannan pitää vastata nykyistä korpusta
  const { ANTHROPIC_MODEL, VOYAGE_MODEL } = process.env;
  const { rows } = await getPool().query(
    "SELECT count(*)::int AS chunks, count(DISTINCT file)::int AS documents FROM chunks",
  );
  const db = rows[0] as { chunks: number; documents: number };
  if (db.chunks !== corpus.length) {
    console.error(`Kannassa ${db.chunks} katkelmaa, korpuksessa ${corpus.length}: aja ensin npm run ingest`);
    process.exitCode = 1;
    return;
  }

  const startedAt = new Date();
  const meta = {
    startedAt: startedAt.toISOString(),
    anthropicModel: ANTHROPIC_MODEL,
    voyageModel: VOYAGE_MODEL,
    k: K,
    retrievalKs: KS,
    runs,
    corpus: { documents: db.documents, chunks: db.chunks },
    git: {
      commit: git("rev-parse --short HEAD"),
      workingTreeChanged: git("status --porcelain") !== "",
      questionsFileCommitted: git(`status --porcelain -- "${questionsFile}"`) === "",
    },
    questionsFile: path.relative(REPO, questionsFile),
    questionsSha256: createHash("sha256").update(raw).digest("hex"),
    questionCount: questions.length,
  };

  // 3. Ajo: kysymys kerrallaan (ei rinnakkain, jotta rajapintojen rajat eivät tule vastaan)
  const results = [];
  for (const [i, q] of questions.entries()) {
    console.log(`[${i + 1}/${questions.length}] ${q.id} ${q.question}`);

    let retrieval;
    try {
      const hits = await searchChunks(q.question, Math.max(...KS));
      retrieval = {
        hits: hits.map((h, r) => ({ rank: r + 1, file: h.file, section: h.section, distance: h.distance })),
        metrics: retrievalMetrics(q, hits),
        error: null,
      };
    } catch (err) {
      retrieval = { hits: [], metrics: null, error: errorText(err) };
    }

    const l1: Answer[] = [];
    const l2: Answer[] = [];
    for (let run = 1; run <= runs; run++) {
      l1.push(await timedAnswer(q.question, "L1", run));
      l2.push(await timedAnswer(q.question, "L2", run));
    }
    results.push({ ...q, retrieval, l1, l2 });
  }

  // 4. Yhteenveto
  const scored = results.filter((r) => r.retrieval.metrics);
  const retrievalSummary = Object.fromEntries(
    KS.flatMap((k) => [
      [`hit@${k}`, round(mean(scored.map((r) => r.retrieval.metrics![`hit@${k}`] as number)))],
      [`recall@${k}`, round(mean(scored.map((r) => r.retrieval.metrics![`recall@${k}`] as number)))],
    ]),
  );
  const modeSummary = (answers: Answer[]) => {
    const ok = answers.filter((a) => !a.error);
    return {
      answers: answers.length,
      errors: answers.length - ok.length,
      meanMs: round(mean(ok.map((a) => a.ms)), 0),
      maxMs: ok.length ? Math.max(...ok.map((a) => a.ms)) : null,
    };
  };
  const summary = {
    retrieval: { questionsWithExpected: scored.length, ...retrievalSummary },
    retrievalErrors: results.filter((r) => r.retrieval.error).length,
    l1: modeSummary(results.flatMap((r) => r.l1)),
    l2: modeSummary(results.flatMap((r) => r.l2)),
  };

  // 5. Tallennus: JSON (täydellinen tallenne) ja CSV (käsin arviointiin)
  const pad = (n: number) => String(n).padStart(2, "0");
  const d = startedAt;
  const name = `run-${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}-${pad(d.getHours())}${pad(d.getMinutes())}`;
  await mkdir(RESULTS_DIR, { recursive: true });

  const jsonPath = path.join(RESULTS_DIR, `${name}.json`);
  await writeFile(jsonPath, JSON.stringify({ meta, summary, results }, null, 2) + "\n", "utf8");

  const header = ["id", "category", "mode", "run", "question", "expectedBehavior", "answer", "käyttäytyminen", "faithful", "muistiinpanot"];
  const lines = [header.map(cell).join(";")];
  for (const r of results) {
    for (const [mode, answers] of [["L1", r.l1], ["L2", r.l2]] as const) {
      for (const a of answers) {
        const answer = a.error ? `VIRHE: ${a.error}` : a.answer;
        // faithful koskee vain L2:ta (L1:llä ei ole lähteitä, joita vasten verrata)
        lines.push([r.id, r.category, mode, a.run, r.question, r.expectedBehavior, answer, "", mode === "L1" ? "-" : "", ""].map(cell).join(";"));
      }
    }
  }
  const csvPath = path.join(RESULTS_DIR, `${name}-arviointi.csv`);
  await writeFile(csvPath, "﻿" + lines.join("\r\n") + "\r\n", "utf8");

  console.log("\nYhteenveto:", JSON.stringify(summary, null, 2));
  console.log(`\nTallennettu:\n  ${path.relative(REPO, jsonPath)}\n  ${path.relative(REPO, csvPath)}`);
  if (meta.git.workingTreeChanged) console.log("Huom: työpuussa oli commitoimattomia muutoksia ajon aikana.");
  if (!meta.git.questionsFileCommitted) console.log("Huom: kysymystiedostoa ei ollut commitoitu ennen ajoa.");
}

try {
  await main();
} finally {
  await closePool();
}
