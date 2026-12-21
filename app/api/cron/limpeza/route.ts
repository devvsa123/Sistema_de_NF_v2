import { limparArmazenamento } from "@/lib/limpeza";

/** Limpeza diária do armazenamento (agendada em vercel.json). Protegida por CRON_SECRET. */
export async function GET(req: Request) {
  const segredo = process.env.CRON_SECRET;
  if (!segredo || req.headers.get("authorization") !== `Bearer ${segredo}`) return new Response("Não autorizado", { status: 401 });
  try {
    return Response.json(await limparArmazenamento());
  } catch (e) {
    console.error(e);
    return Response.json({ erro: "Falha na execução agendada. Detalhe registrado no log do servidor." }, { status: 500 });
  }
}
