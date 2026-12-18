import "server-only";
import { sql } from "./db";
import { caixasDasNotas } from "./caixas";

/**
 * Volumes (caixas) das entregas agendadas, para o Depósito ver a carga de cada dia antes de confirmar mais NF.
 * Volumes de cada NF, na ordem (a mesma da aba Agendadas da Minha fila):
 * 1º caixas pelo padrão do estoque ou volumes da NF-e; 2º etiquetas de caixa (GS1) enviadas; 3º volumes informados pelo fornecedor.
 */

export type VolumesNF = { n: number; parcial: boolean; fonte: string };
export type TotalVolumes = { nfs: number; volumes: number; semInfo: number };
export type VolumesDia = TotalVolumes & { porJanela: Record<number, TotalVolumes> };

type Linha = { id: number; nota_id: number | null; data: string; janela_id: number | null; volumes: number | null; caixas_etiqueta: number | null };

const COLS = sql`a.id, a.nota_id, to_char(a.data, 'YYYY-MM-DD') as data, a.janela_id, a.volumes,
  (select (select count(*) from jsonb_array_elements(x.verificacao->'etiquetas') e where e->>'tipo' = 'logistica')::int
     from agendamento_arquivos x where x.agendamento_id = a.id and x.tipo = 'etiquetas' and x.substituido_em is null and x.verificacao is not null limit 1) as caixas_etiqueta`;

async function calcular(linhas: Linha[]) {
  const cx = await caixasDasNotas(linhas.map((l) => l.nota_id).filter((x): x is number => !!x), { guardado: true });
  const mapa = new Map<number, VolumesNF | null>();
  for (const l of linhas) {
    const c = l.nota_id ? cx.get(l.nota_id) : undefined;
    mapa.set(l.id, c ? { n: c.n, parcial: c.parcial, fonte: c.detalhe }
      : l.caixas_etiqueta ? { n: l.caixas_etiqueta, parcial: false, fonte: "pelas etiquetas de caixa (GS1) enviadas" }
      : l.volumes ? { n: l.volumes, parcial: false, fonte: "informado pelo fornecedor" } : null);
  }
  return mapa;
}

/** Volumes de um agendamento (a NF que está sendo conferida). */
export async function volumesDoAgendamento(id: number) {
  const linhas = await sql<Linha[]>`select ${COLS} from agendamentos a where a.id = ${id}`;
  return linhas.length ? ((await calcular(linhas)).get(id) ?? null) : null;
}

const somar = (t: TotalVolumes, v: VolumesNF | null) => {
  t.nfs++;
  if (v) t.volumes += v.n;
  if (!v || v.parcial) t.semInfo++;
};

/** Por dia (e por horário): NF confirmadas e a soma dos volumes delas. Sem o agendamento `ignorar` (o que está sendo conferido). */
export async function volumesConfirmadosPorDia(de: string, ate: string, ignorar?: number) {
  const linhas = await sql<Linha[]>`
    select ${COLS} from agendamentos a
    where a.status = 'confirmado' and a.data between ${de}::date and ${ate}::date ${ignorar ? sql`and a.id <> ${ignorar}` : sql``}`;
  const vols = await calcular(linhas);
  const dias = new Map<string, VolumesDia>();
  for (const l of linhas) {
    let d = dias.get(l.data);
    if (!d) dias.set(l.data, (d = { nfs: 0, volumes: 0, semInfo: 0, porJanela: {} }));
    const v = vols.get(l.id) ?? null;
    somar(d, v);
    if (l.janela_id) somar((d.porJanela[l.janela_id] ??= { nfs: 0, volumes: 0, semInfo: 0 }), v);
  }
  return dias;
}

/** "340 vol. em 6 NF" (com "+" quando alguma NF não tem os volumes conhecidos). */
export function textoVolumes(t: TotalVolumes | undefined, curto = false) {
  if (!t || !t.nfs) return curto ? "" : "nenhuma NF confirmada";
  if (t.semInfo === t.nfs && !t.volumes) return curto ? "? vol." : `${t.nfs} NF sem volumes informados`;
  const v = `${t.volumes.toLocaleString("pt-BR")}${t.semInfo ? "+" : ""} vol.`;
  return curto ? v : `${v} em ${t.nfs} NF${t.semInfo ? ` (${t.semInfo} sem volumes informados)` : ""}`;
}
