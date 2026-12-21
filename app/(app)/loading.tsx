// Espera da navegação: enquanto a página busca os dados, mostra um esqueleto
// discreto no lugar dela (o menu lateral continua visível). Vale para esta
// rota e todas as de dentro (notas, gerencial, admin...), sem mudar o visual
// das páginas quando elas carregam. O esqueleto só aparece se a espera passar
// de ~250ms (classe esqueleto-atrasado), para não piscar em navegação rápida.
export default function Carregando() {
  return (
    <div className="esqueleto-atrasado" aria-busy="true">
      <span className="sr-only">Carregando…</span>
      <div className="animate-pulse space-y-4">
      <div>
        <div className="h-8 w-56 max-w-full rounded-lg bg-slate-200" />
        <div className="mt-2 h-4 w-96 max-w-full rounded bg-slate-200/70" />
      </div>
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {[0, 1, 2, 3].map((i) => (
          <div key={i} className="cartao h-24 p-4">
            <div className="h-3 w-20 rounded bg-slate-200/80" />
            <div className="mt-3 h-7 w-16 rounded bg-slate-200" />
          </div>
        ))}
      </div>
      <div className="cartao space-y-3 p-4">
        {[0, 1, 2, 3, 4].map((i) => (
          <div key={i} className="h-4 rounded bg-slate-200/70" style={{ width: `${92 - i * 9}%` }} />
        ))}
        </div>
      </div>
    </div>
  );
}
