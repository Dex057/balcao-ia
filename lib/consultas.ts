import { PRODUTOS, cliente, dataValida, diaDaSemana, normalizar, produto, reais, somarDias, type Venda } from "./dados";
import type { Pedido } from "./store";

export type Contexto = { hoje: string; vendas: Venda[]; pendentes: Pedido[] };

const periodoSchema = {
  de: { type: "string", format: "date", description: "Data inicial, AAAA-MM-DD (inclusive)" },
  ate: { type: "string", format: "date", description: "Data final, AAAA-MM-DD (inclusive)" },
};
const limiteSchema = { type: "integer", description: "Quantos itens no ranking (1 a 20)" };
const objeto = (properties: Record<string, object>) => ({ type: "object" as const, properties, required: Object.keys(properties), additionalProperties: false });

// Mesmas ferramentas para o modelo (Claude/DeepSeek) e para o servidor MCP.
export const FERRAMENTAS_CONSULTA = [
  { name: "resumo_vendas", description: "Faturamento, número de pedidos e ticket médio das vendas aprovadas num período.", schema: objeto(periodoSchema) },
  { name: "ranking_produtos", description: "Produtos mais vendidos num período, por quantidade, com faturamento de cada um.", schema: objeto({ ...periodoSchema, limite: limiteSchema }) },
  { name: "ranking_clientes", description: "Clientes que mais compraram num período, por valor.", schema: objeto({ ...periodoSchema, limite: limiteSchema }) },
  { name: "pedidos_pendentes", description: "Pedidos registrados que ainda aguardam aprovação (não contam como venda).", schema: objeto({}) },
  { name: "catalogo", description: "Produtos do catálogo com código e preço.", schema: objeto({}) },
];

type Resultado = Record<string, unknown>;

function intervalo(e: Record<string, unknown>, hoje: string): { de: string; ate: string } | { erro: string } {
  const { de, ate } = e;
  if (!dataValida(de) || !dataValida(ate)) return { erro: "Datas inválidas: use AAAA-MM-DD em 'de' e 'ate'." };
  if (de > ate) return { erro: "'de' precisa ser anterior ou igual a 'ate'." };
  if (somarDias(de, 366) < ate) return { erro: "Período máximo de 366 dias." };
  if (de > hoje) return { erro: `Período no futuro. Hoje é ${hoje}.` };
  return { de, ate };
}

function somarPorProduto(vendas: Venda[]) {
  const m = new Map<string, { quantidade: number; centavos: number }>();
  for (const v of vendas)
    for (const i of v.itens) {
      const s = m.get(i.produtoId) ?? { quantidade: 0, centavos: 0 };
      s.quantidade += i.quantidade;
      s.centavos += i.quantidade * i.precoCentavos;
      m.set(i.produtoId, s);
    }
  return [...m.entries()].sort((a, b) => b[1].quantidade - a[1].quantidade || b[1].centavos - a[1].centavos);
}

export function consultar(nome: string, entrada: unknown, ctx: Contexto): Resultado {
  const e = (entrada && typeof entrada === "object" ? entrada : {}) as Record<string, unknown>;
  if (nome === "catalogo") return { produtos: PRODUTOS.map((p) => ({ codigo: p.id, produto: p.nome, preco: reais(p.precoCentavos) })) };
  if (nome === "pedidos_pendentes")
    return {
      quantidade: ctx.pendentes.length,
      pedidos: ctx.pendentes.slice(0, 20).map((p) => ({ cliente: cliente(p.clienteId)?.nome, total: reais(p.totalCentavos), itens: p.itens.length, criadoEm: p.criadoEm })),
    };
  if (!["resumo_vendas", "ranking_produtos", "ranking_clientes"].includes(nome)) return { erro: "Ferramenta desconhecida." };

  const iv = intervalo(e, ctx.hoje);
  if ("erro" in iv) return iv;
  if (e.limite !== undefined && !Number.isInteger(e.limite)) return { erro: "'limite' precisa ser um número inteiro." };
  const limite = Math.min(20, Math.max(1, (e.limite as number | undefined) ?? 5));
  const vendas = ctx.vendas.filter((v) => v.data >= iv.de && v.data <= iv.ate);

  if (nome === "resumo_vendas") {
    const centavos = vendas.reduce((s, v) => s + v.totalCentavos, 0);
    return { ...iv, pedidos: vendas.length, faturamento: reais(centavos), ticketMedio: reais(vendas.length ? Math.round(centavos / vendas.length) : 0) };
  }
  if (nome === "ranking_produtos")
    return { ...iv, produtos: somarPorProduto(vendas).slice(0, limite).map(([id, s]) => ({ produto: produto(id)!.nome, quantidade: s.quantidade, faturamento: reais(s.centavos) })) };

  const porCliente = new Map<string, { pedidos: number; centavos: number }>();
  for (const v of vendas) {
    const s = porCliente.get(v.clienteId) ?? { pedidos: 0, centavos: 0 };
    s.pedidos++;
    s.centavos += v.totalCentavos;
    porCliente.set(v.clienteId, s);
  }
  return {
    ...iv,
    clientes: [...porCliente.entries()].sort((a, b) => b[1].centavos - a[1].centavos).slice(0, limite)
      .map(([id, s]) => ({ cliente: cliente(id)!.nome, pedidos: s.pedidos, total: reais(s.centavos) })),
  };
}

// ---------- Modo demonstração: perguntas comuns por regras ----------

const MESES = ["janeiro", "fevereiro", "março", "abril", "maio", "junho", "julho", "agosto", "setembro", "outubro", "novembro", "dezembro"];
const br = (d: string) => d.split("-").reverse().join("/");

export function periodo(pergunta: string, hoje: string): { de: string; ate: string; rotulo: string } {
  const t = normalizar(pergunta);
  const segunda = somarDias(hoje, -((diaDaSemana(hoje) + 6) % 7));
  const inicioMes = hoje.slice(0, 8) + "01";
  const ultimos = t.match(/ultimos (\d{1,3}) dias/);
  if (/\bontem\b/.test(t)) return { de: somarDias(hoje, -1), ate: somarDias(hoje, -1), rotulo: "ontem" };
  if (/\bhoje\b/.test(t)) return { de: hoje, ate: hoje, rotulo: "hoje" };
  if (/semana passada/.test(t)) return { de: somarDias(segunda, -7), ate: somarDias(segunda, -1), rotulo: "na semana passada" };
  if (/(essa|esta|nesta|nessa) semana|\bna semana\b/.test(t)) return { de: segunda, ate: hoje, rotulo: "nesta semana" };
  if (/mes passado/.test(t)) {
    const fim = somarDias(inicioMes, -1);
    return { de: fim.slice(0, 8) + "01", ate: fim, rotulo: `em ${MESES[Number(fim.slice(5, 7)) - 1]}` };
  }
  if (/(esse|este|neste|nesse) mes|\bno mes\b/.test(t)) return { de: inicioMes, ate: hoje, rotulo: "neste mês" };
  if (ultimos) {
    const n = Math.min(366, Math.max(1, Number(ultimos[1])));
    return { de: somarDias(hoje, -(n - 1)), ate: hoje, rotulo: `nos últimos ${n} dias` };
  }
  return { de: somarDias(hoje, -29), ate: hoje, rotulo: "nos últimos 30 dias" };
}

export const AJUDA =
  "Experimente perguntar: \"quanto vendi essa semana?\", \"qual produto mais saiu no mês passado?\", \"qual cliente mais comprou?\", \"quanto vendi de café hoje?\" ou \"tem pedido pendente?\".";

export function responderPorRegras(pergunta: string, ctx: Contexto): string {
  const t = normalizar(pergunta);
  const p = periodo(pergunta, ctx.hoje);
  const quando = p.de === p.ate ? `${p.rotulo} (${br(p.de)})` : `${p.rotulo} (${br(p.de)} a ${br(p.ate)})`;
  const prod = PRODUTOS.find((x) => x.apelidos.some((a) => new RegExp(`\\b${a}`).test(t)));

  if (/pendente|aguardando|aprova/.test(t)) {
    const r = consultar("pedidos_pendentes", {}, ctx) as { quantidade: number; pedidos: { cliente: string; total: string }[] };
    if (!r.quantidade) return "Nenhum pedido pendente. Os pedidos que chegam por mensagem ou áudio aparecem no painel para aprovação.";
    return `${r.quantidade} pedido(s) aguardando aprovação: ${r.pedidos.map((x) => `${x.cliente} (${x.total})`).join("; ")}.`;
  }
  if (/preco|custa|valor d/.test(t) && !/vend/.test(t)) {
    if (prod) return `${prod.nome} sai por ${reais(prod.precoCentavos)}.`;
    return "Preços do catálogo: " + PRODUTOS.map((x) => `${x.nome}: ${reais(x.precoCentavos)}`).join("; ") + ".";
  }
  if (/cliente|quem (mais )?compr/.test(t)) {
    const r = consultar("ranking_clientes", { de: p.de, ate: p.ate, limite: 3 }, ctx) as { clientes: { cliente: string; pedidos: number; total: string }[] };
    if (!r.clientes.length) return `Nenhuma venda ${quando}.`;
    return `Quem mais comprou ${quando}: ` + r.clientes.map((c, i) => `${i + 1}º ${c.cliente}, ${c.total} em ${c.pedidos} pedido(s)`).join("; ") + ".";
  }
  if (prod && /vend|saiu|sairam|sai/.test(t)) {
    const r = consultar("ranking_produtos", { de: p.de, ate: p.ate, limite: 20 }, ctx) as { produtos: { produto: string; quantidade: number; faturamento: string }[] };
    const x = r.produtos.find((y) => y.produto === prod.nome);
    return x ? `${prod.nome}: ${x.quantidade} unidade(s) vendida(s) ${quando}, total de ${x.faturamento}.` : `Nenhuma venda de ${prod.nome} ${quando}.`;
  }
  if (/mais (saiu|vend|sai)|campea|top/.test(t)) {
    const r = consultar("ranking_produtos", { de: p.de, ate: p.ate, limite: 3 }, ctx) as { produtos: { produto: string; quantidade: number; faturamento: string }[] };
    if (!r.produtos.length) return `Nenhuma venda ${quando}.`;
    return `Mais vendidos ${quando}: ` + r.produtos.map((x, i) => `${i + 1}º ${x.produto}, ${x.quantidade} un. (${x.faturamento})`).join("; ") + ".";
  }
  if (/vend|fatur|ticket|quanto/.test(t)) {
    const r = consultar("resumo_vendas", { de: p.de, ate: p.ate }, ctx) as { pedidos: number; faturamento: string; ticketMedio: string };
    if (!r.pedidos) return `Nenhuma venda ${quando}.`;
    return `Você vendeu ${r.faturamento} ${quando}, em ${r.pedidos} pedido(s). Ticket médio: ${r.ticketMedio}.`;
  }
  return AJUDA;
}
