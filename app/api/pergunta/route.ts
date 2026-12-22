import { provedorConfigurado, responderPergunta } from "@/lib/llm";
import { dentroDoLimite, dono, limiteAtingido, negado } from "@/lib/sessao";

// Corpo: { "pergunta": "quanto vendi essa semana?" }
export async function POST(req: Request) {
  const d = await dono(req);
  if (!d) return negado();
  const corpo = await req.json().catch(() => ({}));
  const pergunta = typeof corpo.pergunta === "string" ? corpo.pergunta.trim() : "";
  if (!pergunta || pergunta.length > 500) return Response.json({ erro: "Pergunta vazia ou longa demais (máximo de 500 caracteres)." }, { status: 400 });
  if (!(await dentroDoLimite(d))) return limiteAtingido();
  return Response.json(await responderPergunta(d, pergunta, provedorConfigurado()));
}
