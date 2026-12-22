import { processarMensagem, provedorConfigurado } from "@/lib/llm";
import { dentroDoLimite, dono, limiteAtingido, negado } from "@/lib/sessao";
import { salvar, visaoPedido } from "@/lib/store";

// Ponto de entrada de pedidos por texto: usado pela tela e, com WEBHOOK_TOKEN, por n8n ou webhook de WhatsApp.
// Corpo: { "texto": "...", "remetente": "+55 11 9...." (opcional) }
export async function POST(req: Request) {
  const d = await dono(req);
  if (!d) return negado();
  const corpo = await req.json().catch(() => ({}));
  const texto = typeof corpo.texto === "string" ? corpo.texto.trim() : "";
  const remetente = typeof corpo.remetente === "string" ? corpo.remetente.slice(0, 30) : undefined;
  if (!texto || texto.length > 1000) return Response.json({ erro: "Mensagem vazia ou longa demais (máximo de 1000 caracteres)." }, { status: 400 });
  if (!(await dentroDoLimite(d))) return limiteAtingido();

  const r = await processarMensagem(d, texto, { origem: "mensagem", remetente, provedor: provedorConfigurado() });
  salvar();
  return Response.json({ resposta: r.resposta, modo: r.modo, pedido: r.pedido && visaoPedido(r.pedido) });
}
