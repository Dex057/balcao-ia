import { CLIENTES, PRODUTOS, cliente, normalizar, produto, total, type Item } from "./dados";

const NUMEROS: Record<string, number> = {
  um: 1, uma: 1, dois: 2, duas: 2, tres: 3, quatro: 4, cinco: 5, seis: 6, sete: 7, oito: 8, nove: 9, dez: 10,
  onze: 11, doze: 12, treze: 13, quatorze: 14, catorze: 14, quinze: 15, dezesseis: 16, dezessete: 17, dezoito: 18,
  dezenove: 19, vinte: 20, trinta: 30, quarenta: 40, cinquenta: 50, cem: 100,
};
const UNIDADES = new Set(["kg", "g", "ml", "l", "litro", "litros", "gramas", "quilo", "quilos"]);

const ehProduto = (token: string) =>
  PRODUTOS.find((p) => p.apelidos.some((a) => token === a || token === a + "s" || (a.endsWith("ao") && token === a.slice(0, -2) + "oes")));

export type Interpretacao = { clienteId?: string; itens: { produtoId: string; quantidade: number }[]; semQuantidade: string[] };

// Modo demonstração: extrai cliente, produtos e quantidades por regras.
export function interpretar(texto: string, remetente?: string): Interpretacao {
  const t = " " + normalizar(texto).replace(/[^a-z0-9]+/g, " ") + " ";
  const digitos = remetente?.replace(/\D/g, "") ?? "";
  const c =
    CLIENTES.find((x) => x.apelidos.some((a) => t.includes(` ${a} `))) ??
    (digitos.length >= 10 ? CLIENTES.find((x) => digitos.endsWith(x.telefone)) : undefined);

  // "duas" → "2", "meia dúzia" → "6", "2 dúzias" → "24"
  const tokens: string[] = [];
  for (const tk of t.trim().split(" ").map((w) => (NUMEROS[w] ? String(NUMEROS[w]) : w))) {
    const anterior = tokens.at(-1) ?? "";
    if (/^duzias?$/.test(tk) && (anterior === "meia" || /^\d+$/.test(anterior))) tokens[tokens.length - 1] = String(anterior === "meia" ? 6 : Number(anterior) * 12);
    else tokens.push(tk);
  }

  const itens: Interpretacao["itens"] = [];
  const semQuantidade: string[] = [];
  tokens.forEach((tk, i) => {
    const p = ehProduto(tk);
    if (!p) return;
    let qtd: number | undefined;
    for (let j = i - 1; j >= Math.max(0, i - 5); j--) {
      if (ehProduto(tokens[j])) break;
      if (/^\d+$/.test(tokens[j]) && !UNIDADES.has(tokens[j + 1])) {
        qtd = Number(tokens[j]);
        break;
      }
    }
    if (itens.some((x) => x.produtoId === p.id)) return;
    if (qtd === undefined) {
      if (!semQuantidade.includes(p.id)) semQuantidade.push(p.id);
      return;
    }
    const k = semQuantidade.indexOf(p.id);
    if (k >= 0) semQuantidade.splice(k, 1);
    itens.push({ produtoId: p.id, quantidade: qtd });
  });
  return { clienteId: c?.id, itens, semQuantidade };
}

// Cancelamento ou negação ("cancela", "não quero", "não manda", "desisti") nunca vira pedido, nem misturado com itens.
export const ehCancelamento = (texto: string) =>
  /\bcancel|\bdesist|\bnao (quero|queremos|vou querer|vamos querer|manda|mande|mandar|envia|envie|enviar|precis)/.test(normalizar(texto));

// "quanto custa o feijão?" é consulta, não pedido. "pode mandar 3 fardos?" continua sendo pedido.
export const ehPerguntaDePreco = (texto: string) => /quanto (custa|sai|ta|esta|fica)|\bprecos?\b|\bvalor d|\btabela\b/.test(normalizar(texto));

export type PedidoValido = { clienteId: string; itens: Item[]; totalCentavos: number };

// Tudo que chega para virar pedido (das regras ou do modelo) passa por aqui antes de gravar.
export function validarPedido(entrada: unknown): PedidoValido | { erro: string } {
  const e = (entrada && typeof entrada === "object" ? entrada : {}) as Record<string, unknown>;
  const c = typeof e.cliente_id === "string" ? cliente(e.cliente_id) : undefined;
  if (!c) return { erro: "Cliente não identificado. Use um cliente_id da lista de clientes." };
  if (!Array.isArray(e.itens) || e.itens.length === 0 || e.itens.length > 20) return { erro: "O pedido precisa ter de 1 a 20 itens." };
  const itens: Item[] = [];
  for (const bruto of e.itens) {
    const it = (bruto && typeof bruto === "object" ? bruto : {}) as Record<string, unknown>;
    const p = typeof it.produto_id === "string" ? produto(it.produto_id) : undefined;
    if (!p) return { erro: `Produto inválido: ${String(it.produto_id).slice(0, 20)}. Use um produto_id do catálogo.` };
    const q = it.quantidade;
    if (typeof q !== "number" || !Number.isInteger(q) || q < 1 || q > 999) return { erro: `Quantidade inválida para ${p.nome}: use um número inteiro de 1 a 999.` };
    const ja = itens.find((x) => x.produtoId === p.id);
    if (ja) ja.quantidade = Math.min(999, ja.quantidade + q);
    else itens.push({ produtoId: p.id, quantidade: q, precoCentavos: p.precoCentavos });
  }
  return { clienteId: c.id, itens, totalCentavos: total(itens) };
}
