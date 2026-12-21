// Aplica as migrações pendentes de db/migrations no banco apontado por DATABASE_URL.
// Roda automaticamente antes do build (veja "build" no package.json).
//
// Trava de ambiente (S14): na Vercel, só migra em produção. As variáveis de
// banco valem para dev+preview+production, então sem esta trava um build de
// preview de branch ainda não mesclada migraria o banco de produção.
// Override consciente para preview com banco próprio: MIGRATE_FORCE=1.
import { readdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import postgres from "postgres";

const ambiente = process.env.VERCEL_ENV; // production | preview | development | undefined (local)
if (ambiente && ambiente !== "production" && process.env.MIGRATE_FORCE !== "1") {
  console.log(`[migrate] VERCEL_ENV=${ambiente} — migrações puladas (só produção migra; MIGRATE_FORCE=1 força).`);
  process.exit(0);
}
if (ambiente && ambiente !== "production") {
  console.warn(`[migrate] MIGRATE_FORCE=1 em VERCEL_ENV=${ambiente} — migrando por override explícito.`);
}

const url = process.env.DATABASE_URL || process.env.POSTGRES_URL;
if (!url) {
  if (ambiente === "production") {
    console.error("[migrate] DATABASE_URL não definida em produção — abortando o build.");
    process.exit(1);
  }
  console.warn("[migrate] DATABASE_URL não definida — migrações ignoradas.");
  process.exit(0);
}

const dir = join(dirname(fileURLToPath(import.meta.url)), "..", "db", "migrations");
const sql = postgres(url, { max: 1, onnotice: () => {} });

try {
  // Trava contra duas execuções simultâneas (builds concorrentes): lock de
  // sessão, liberado no finally. max:1 garante a mesma conexão o tempo todo.
  await sql`select pg_advisory_lock(hashtext('sistema_de_nf_migrate'))`;
  try {
    await sql`create table if not exists _migracoes (nome text primary key, aplicada_em timestamptz not null default now())`;
    const feitas = new Set((await sql`select nome from _migracoes`).map((r) => r.nome));
    for (const arquivo of readdirSync(dir).filter((f) => f.endsWith(".sql")).sort()) {
      if (feitas.has(arquivo)) continue;
      console.log(`[migrate] aplicando ${arquivo}`);
      await sql.begin(async (tx) => {
        await tx.unsafe(readFileSync(join(dir, arquivo), "utf8"));
        await tx`insert into _migracoes (nome) values (${arquivo})`;
      });
    }
    console.log("[migrate] banco atualizado.");
  } finally {
    await sql`select pg_advisory_unlock(hashtext('sistema_de_nf_migrate'))`;
  }
} finally {
  await sql.end();
}
