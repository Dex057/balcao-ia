import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { cliente, historico, hoje, produto, reais, type Item, type Venda } from "./dados";

export type Status = "pendente" | "aprovado" | "recusado";
export type Pedido = {
  id: string;
  dono: string; // id do visitante (cookie) ou "externo" (chamadas com WEBHOOK_TOKEN)
  clienteId: string;
  itens: Item[];
  totalCentavos: number;
  status: Status;
  origem: "mensagem" | "audio";
  texto: string; // mensagem ou transcrição que originou o pedido
  criadoEm: string;
  decididoEm?: string;
};

type Banco = { pedidos: Pedido[] };

// ponytail: poda simples por idade; trocar por SQLite/Postgres se o volume crescer.
const MAX_PEDIDOS = 5000, MAX_POR_DONO = 100;
// Na Vercel a pasta do projeto é somente leitura: sobra o temporário, que some quando a instância reinicia.
const arquivo = () => process.env.DATA_FILE || path.join(process.env.VERCEL ? os.tmpdir() : process.cwd(), "data", "banco.json");

const g = globalThis as unknown as { __banco?: Banco; __bancoArquivo?: string };

function banco(): Banco {
  if (!g.__banco || g.__bancoArquivo !== arquivo()) {
    g.__bancoArquivo = arquivo();
    g.__banco = fs.existsSync(g.__bancoArquivo) ? JSON.parse(fs.readFileSync(g.__bancoArquivo, "utf8")) : { pedidos: [] };
  }
  return g.__banco!;
}

export function salvar() {
  const b = banco();
  if (b.pedidos.length > MAX_PEDIDOS) b.pedidos.splice(0, b.pedidos.length - MAX_PEDIDOS);
  const f = arquivo();
  fs.mkdirSync(path.dirname(f), { recursive: true });
  fs.writeFileSync(f + ".tmp", JSON.stringify(b));
  fs.renameSync(f + ".tmp", f);
}

export function criarPedido(dados: Omit<Pedido, "id" | "status" | "criadoEm">): Pedido {
  const b = banco();
  const meus = b.pedidos.filter((p) => p.dono === dados.dono);
  if (meus.length >= MAX_POR_DONO) b.pedidos.splice(b.pedidos.indexOf(meus[0]), 1);
  const p: Pedido = { id: randomUUID(), ...dados, status: "pendente", criadoEm: new Date().toISOString() };
  b.pedidos.push(p);
  return p;
}

// Cada visitante só enxerga e decide os próprios pedidos.
export const pedidosDe = (dono: string) => banco().pedidos.filter((p) => p.dono === dono).sort((x, y) => y.criadoEm.localeCompare(x.criadoEm));

export function decidir(dono: string, id: string, aprovar: boolean): Pedido | "nao-encontrado" | "ja-decidido" {
  const p = banco().pedidos.find((x) => x.id === id && x.dono === dono);
  if (!p) return "nao-encontrado";
  if (p.status !== "pendente") return "ja-decidido";
  p.status = aprovar ? "aprovado" : "recusado";
  p.decididoEm = new Date().toISOString();
  return p;
}

// O que sai para a interface e para integrações (sem o id do dono).
export const visaoPedido = (p: Pedido) => ({
  id: p.id,
  cliente: cliente(p.clienteId)?.nome ?? p.clienteId,
  itens: p.itens.map((i) => ({ produto: produto(i.produtoId)?.nome ?? i.produtoId, quantidade: i.quantidade, subtotal: reais(i.quantidade * i.precoCentavos) })),
  total: reais(p.totalCentavos),
  status: p.status,
  origem: p.origem,
  texto: p.texto,
  criadoEm: p.criadoEm,
  decididoEm: p.decididoEm,
});
export type VisaoPedido = ReturnType<typeof visaoPedido>;

// Vendas = histórico fictício + pedidos aprovados deste dono. Pendentes e recusados não contam.
export function vendasDe(dono: string, agora = new Date()): Venda[] {
  const aprovados = pedidosDe(dono)
    .filter((p) => p.status === "aprovado")
    .map((p) => ({ id: p.id, data: hoje(new Date(p.decididoEm!)), clienteId: p.clienteId, itens: p.itens, totalCentavos: p.totalCentavos }));
  return [...historico(agora), ...aprovados];
}
