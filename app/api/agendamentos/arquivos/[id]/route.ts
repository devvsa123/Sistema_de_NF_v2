import { usuarioAtual } from "@/lib/auth";
import { arquivoDoAgendamento } from "@/lib/agendamento";

/** PDF enviado no agendamento (NF, laudo ou etiquetas): o fornecedor vê só os seus. */
export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const u = await usuarioAtual();
  if (!u) return new Response("Faça login.", { status: 401 });
  const a = await arquivoDoAgendamento(u, Number((await params).id));
  if (!a) return new Response("Arquivo não encontrado.", { status: 404 });
  const baixar = new URL(req.url).searchParams.has("baixar");
  return new Response(Buffer.from(a.bytes), {
    headers: {
      "Content-Type": a.mime,
      "Content-Disposition": `${baixar ? "attachment" : "inline"}; filename*=UTF-8''${encodeURIComponent(a.nome)}`,
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
