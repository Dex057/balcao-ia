import { processarMensagem, provedorConfigurado } from "@/lib/llm";
import { LIMITE_AUDIO, dentroDoLimite, dono, limiteAtingido, negado } from "@/lib/sessao";
import { salvar, visaoPedido } from "@/lib/store";
import { MAX_AUDIO, transcrever, transcricaoConfigurada, transcricaoDeExemplo, validarAudio } from "@/lib/transcricao";

const erro = (msg: string, status = 400) => Response.json({ erro: msg }, { status });

// multipart/form-data com o campo "audio" (e "remetente" opcional). Transcreve e segue o fluxo da mensagem.
export async function POST(req: Request) {
  const d = await dono(req);
  if (!d) return negado();
  if (Number(req.headers.get("content-length") ?? 0) > MAX_AUDIO + 64 * 1024) return erro("Áudio grande demais (máximo de 4 MB).", 413);
  const form = await req.formData().catch(() => null);
  const arquivo = form?.get("audio");
  if (!(arquivo instanceof Blob)) return erro("Envie o áudio no campo \"audio\" (multipart/form-data).");
  if (arquivo.size > MAX_AUDIO) return erro("Áudio grande demais (máximo de 4 MB).", 413);
  const bytes = new Uint8Array(await arquivo.arrayBuffer());
  const formato = validarAudio(bytes, arquivo.type);
  if ("erro" in formato) return erro(formato.erro, 415);
  const remetente = form?.get("remetente");

  let transcricao = transcricaoDeExemplo(bytes);
  const real = transcricaoConfigurada();
  if (!transcricao && !real)
    return erro("No modo demonstração só os áudios de exemplo são transcritos. Para transcrever qualquer áudio, configure TRANSCRICAO_API_KEY.", 422);
  if (!(await dentroDoLimite(d, real ? { chave: "audio", max: LIMITE_AUDIO } : undefined))) return limiteAtingido();
  if (real) {
    try {
      transcricao = await transcrever(bytes, formato);
    } catch (e) {
      console.error("Falha na transcrição:", e);
      if (!transcricao) return erro("Não foi possível transcrever o áudio agora. Tente de novo ou envie o pedido por texto.", 502);
    }
  }

  const r = await processarMensagem(d, transcricao!, {
    origem: "audio",
    remetente: typeof remetente === "string" ? remetente.slice(0, 30) : undefined,
    provedor: provedorConfigurado(),
  });
  salvar();
  return Response.json({ transcricao, resposta: r.resposta, modo: r.modo, pedido: r.pedido && visaoPedido(r.pedido) });
}
