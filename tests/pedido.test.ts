import os from "node:os";
import path from "node:path";
import { beforeEach, expect, it } from "vitest";
import { interpretar, validarPedido } from "@/lib/pedido";
import { criarPedido, decidir, pedidosDe, vendasDe } from "@/lib/store";
import { historico } from "@/lib/dados";

beforeEach(() => {
  process.env.DATA_FILE = path.join(os.tmpdir(), `balcao-pedido-${Math.random()}.json`);
});

it("entende cliente, produtos e quantidades em texto livre", () => {
  expect(interpretar("Oi, aqui é do Bar do Tião. Manda 3 fardos de refrigerante e duas caixas de leite, por favor")).toEqual({
    clienteId: "C02",
    itens: [{ produtoId: "P09", quantidade: 3 }, { produtoId: "P08", quantidade: 2 }],
    semQuantidade: [],
  });
  expect(interpretar("Mercadinho São Jorge: 10 arroz, 12 feijões, meia dúzia de óleo").itens).toEqual([
    { produtoId: "P01", quantidade: 10 },
    { produtoId: "P02", quantidade: 12 },
    { produtoId: "P05", quantidade: 6 },
  ]);
});

it("não confunde tamanho da embalagem com quantidade e aponta o que ficou sem quantidade", () => {
  const r = interpretar("Padaria Pão Quente quer 4 pacotes de farinha de 1 kg e café");
  expect(r.itens).toEqual([{ produtoId: "P06", quantidade: 4 }]);
  expect(r.semQuantidade).toEqual(["P04"]);
});

it("identifica o cliente pelo telefone do remetente", () => {
  expect(interpretar("manda 2 detergentes", "+55 (11) 95555-0104").clienteId).toBe("C04");
  expect(interpretar("manda 2 detergentes").clienteId).toBeUndefined();
});

it("valida o pedido antes de gravar (vale para regras e para o modelo)", () => {
  const ok = validarPedido({ cliente_id: "C01", itens: [{ produto_id: "P01", quantidade: 2 }, { produto_id: "P01", quantidade: 3 }] });
  expect(ok).toMatchObject({ clienteId: "C01", itens: [{ produtoId: "P01", quantidade: 5, precoCentavos: 2890 }], totalCentavos: 14450 });
  for (const ruim of [
    null,
    { cliente_id: "C99", itens: [{ produto_id: "P01", quantidade: 1 }] },
    { cliente_id: "C01", itens: [] },
    { cliente_id: "C01", itens: [{ produto_id: "X", quantidade: 1 }] },
    { cliente_id: "C01", itens: [{ produto_id: "P01", quantidade: 0 }] },
    { cliente_id: "C01", itens: [{ produto_id: "P01", quantidade: 2.5 }] },
    { cliente_id: "C01", itens: [{ produto_id: "P01", quantidade: 5000 }] },
    { cliente_id: "C01", itens: Array.from({ length: 30 }, () => ({ produto_id: "P01", quantidade: 1 })) },
  ])
    expect(validarPedido(ruim)).toHaveProperty("erro");
});

it("só conta como venda depois de aprovado, e cada visitante vê só o seu", () => {
  const base = historico().length;
  const dados = { clienteId: "C01", itens: [{ produtoId: "P01", quantidade: 1, precoCentavos: 2890 }], totalCentavos: 2890, origem: "mensagem" as const, texto: "x" };
  const a = criarPedido({ ...dados, dono: "v1" });
  criarPedido({ ...dados, dono: "v2" });
  expect(vendasDe("v1")).toHaveLength(base);
  expect(decidir("v2", a.id, true)).toBe("nao-encontrado");
  expect(decidir("v1", a.id, true)).toMatchObject({ status: "aprovado" });
  expect(decidir("v1", a.id, false)).toBe("ja-decidido");
  expect(vendasDe("v1")).toHaveLength(base + 1);
  expect(vendasDe("v2")).toHaveLength(base);
  expect(pedidosDe("v2")).toHaveLength(1);
});
