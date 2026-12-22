import { expect, it } from "vitest";
import { consultar, periodo, responderPorRegras, type Contexto } from "@/lib/consultas";
import type { Venda } from "@/lib/dados";

// Quinta-feira, 17/12/2026
const HOJE = "2026-12-17";
const v = (id: string, data: string, clienteId: string, itens: [string, number, number][]): Venda => {
  const its = itens.map(([produtoId, quantidade, precoCentavos]) => ({ produtoId, quantidade, precoCentavos }));
  return { id, data, clienteId, itens: its, totalCentavos: its.reduce((s, i) => s + i.quantidade * i.precoCentavos, 0) };
};
const ctx: Contexto = {
  hoje: HOJE,
  vendas: [
    v("a", "2026-12-14", "C01", [["P01", 10, 2890], ["P02", 5, 849]]),
    v("b", "2026-12-17", "C02", [["P09", 3, 4590]]),
    v("c", "2026-12-10", "C02", [["P01", 1, 2890]]),
    v("d", "2026-11-20", "C03", [["P04", 50, 1890]]),
  ],
  pendentes: [],
};

it("traduz expressões de período", () => {
  expect(periodo("quanto vendi hoje?", HOJE)).toMatchObject({ de: HOJE, ate: HOJE });
  expect(periodo("e ontem?", HOJE)).toMatchObject({ de: "2026-12-16", ate: "2026-12-16" });
  expect(periodo("quanto vendi essa semana", HOJE)).toMatchObject({ de: "2026-12-14", ate: HOJE });
  expect(periodo("semana passada", HOJE)).toMatchObject({ de: "2026-12-07", ate: "2026-12-13" });
  expect(periodo("este mês", HOJE)).toMatchObject({ de: "2026-12-01", ate: HOJE });
  expect(periodo("mês passado", HOJE)).toMatchObject({ de: "2026-11-01", ate: "2026-11-30" });
  expect(periodo("últimos 7 dias", HOJE)).toMatchObject({ de: "2026-12-11", ate: HOJE });
  expect(periodo("qual produto mais saiu?", HOJE)).toMatchObject({ de: "2026-11-18", ate: HOJE }); // padrão: 30 dias
});

it("ferramentas de consulta somam só o período pedido", () => {
  expect(consultar("resumo_vendas", { de: "2026-12-14", ate: HOJE }, ctx)).toMatchObject({ pedidos: 2, faturamento: "R$ 469,15" });
  const r = consultar("ranking_produtos", { de: "2026-12-01", ate: HOJE, limite: 2 }, ctx) as { produtos: { produto: string; quantidade: number }[] };
  expect(r.produtos.map((p) => [p.produto, p.quantidade])).toEqual([["Arroz tipo 1 · pacote 5 kg", 11], ["Feijão carioca · pacote 1 kg", 5]]);
  const c = consultar("ranking_clientes", { de: "2026-12-01", ate: HOJE, limite: 5 }, ctx) as { clientes: { cliente: string }[] };
  expect(c.clientes[0].cliente).toBe("Mercadinho São Jorge");
});

it("recusa entradas inválidas vindas do modelo", () => {
  expect(consultar("resumo_vendas", { de: "ontem", ate: HOJE }, ctx)).toHaveProperty("erro");
  expect(consultar("resumo_vendas", { de: HOJE, ate: "2026-12-01" }, ctx)).toHaveProperty("erro");
  expect(consultar("resumo_vendas", { de: "2020-01-01", ate: HOJE }, ctx)).toHaveProperty("erro");
  expect(consultar("ranking_produtos", { de: HOJE, ate: HOJE, limite: "x" }, ctx)).toHaveProperty("erro");
  expect(consultar("apagar_tudo", {}, ctx)).toHaveProperty("erro");
});

it("responde perguntas comuns por regras no modo demonstração", () => {
  expect(responderPorRegras("quanto vendi essa semana?", ctx)).toContain("R$ 469,15");
  expect(responderPorRegras("Qual produto mais saiu este mês?", ctx)).toContain("Arroz tipo 1");
  expect(responderPorRegras("qual cliente mais comprou no mês passado?", ctx)).toContain("Padaria Pão Quente");
  expect(responderPorRegras("quanto vendi de feijão essa semana?", ctx)).toMatch(/5 .*R\$ 42,45/);
  expect(responderPorRegras("tem pedido pendente?", ctx)).toContain("Nenhum pedido pendente");
  expect(responderPorRegras("quanto custa o café?", ctx)).toContain("R$ 18,90");
  expect(responderPorRegras("conte uma piada", ctx)).toContain("Experimente");
  const ontem = responderPorRegras("quanto vendi ontem?", ctx);
  expect(ontem).toContain("ontem (16/12/2026)");
  expect(ontem).not.toContain(" a 16/12/2026");
  expect(responderPorRegras("quanto vendi essa semana?", ctx)).toContain("(14/12/2026 a 17/12/2026)");
});
