import { permitir } from "@/lib/limite";
import { NOME_PROVEDOR, provedorConfigurado } from "@/lib/llm";
import { dono, limiteAtingido, negado } from "@/lib/sessao";
import { decidir, pedidosDe, salvar, visaoPedido } from "@/lib/store";
import { transcricaoConfigurada } from "@/lib/transcricao";

export async function GET(req: Request) {
  const d = await dono(req);
  if (!d) return negado();
  const p = provedorConfigurado();
  return Response.json({
    pedidos: pedidosDe(d).map(visaoPedido),
    provedor: p ? NOME_PROVEDOR[p.nome] : null,
    transcricaoReal: transcricaoConfigurada(),
  });
}

// Corpo: { "id": "...", "acao": "aprovar" | "recusar" }. Só depois de aprovado o pedido conta como venda.
export async function POST(req: Request) {
  const d = await dono(req);
  if (!d) return negado();
  const { id, acao } = await req.json().catch(() => ({}));
  if (typeof id !== "string" || id.length > 64 || (acao !== "aprovar" && acao !== "recusar")) return Response.json({ erro: "Informe id e acao (aprovar ou recusar)." }, { status: 400 });
  if (d !== "externo" && !permitir("decisao:" + d, 200)) return limiteAtingido();
  const r = decidir(d, id, acao === "aprovar");
  if (r === "nao-encontrado") return Response.json({ erro: "Pedido não encontrado." }, { status: 404 });
  if (r === "ja-decidido") return Response.json({ erro: "Este pedido já foi decidido." }, { status: 409 });
  salvar();
  return Response.json({ pedido: visaoPedido(r) });
}
