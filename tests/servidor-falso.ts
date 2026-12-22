// Servidor HTTP local que imita as APIs do Claude (/v1/messages), do DeepSeek (/chat/completions)
// e de transcrição (/audio/transcriptions), para exercitar o caminho real (SDK, fetch, multipart) sem chave.
import fs from "node:fs";
import http from "node:http";
import EXEMPLOS from "../lib/audios-exemplo.json";
import type { AddressInfo } from "node:net";
import { hoje, somarDias } from "../lib/dados";
import { interpretar } from "../lib/pedido";

export type Registro = { rota: string; headers: http.IncomingHttpHeaders; corpo: string };
type Decisao = { ferramenta?: { nome: string; entrada: object }; texto?: string };

// "Modelo" simples: na primeira volta chama a ferramenta adequada; depois responde com o resultado.
function decidir(tools: string[], textoUsuario: string, resultado?: string): Decisao {
  if (resultado !== undefined) return { texto: `Feito. ${resultado.slice(0, 200)}` };
  if (tools.includes("registrar_pedido")) {
    const r = interpretar(textoUsuario, textoUsuario.match(/remetente: ([\d+]+)/)?.[1]);
    if (!r.clienteId || !r.itens.length) return { texto: "Qual o cliente e as quantidades?" };
    return { ferramenta: { nome: "registrar_pedido", entrada: { cliente_id: r.clienteId, itens: r.itens.map((i) => ({ produto_id: i.produtoId, quantidade: i.quantidade })) } } };
  }
  const de = somarDias(hoje(), -29), ate = hoje();
  if (/mais saiu/i.test(textoUsuario)) return { ferramenta: { nome: "ranking_produtos", entrada: { de, ate, limite: 3 } } };
  return { ferramenta: { nome: "resumo_vendas", entrada: { de, ate } } };
}

export async function iniciarServidorFalso(opcoes: { falharClaude?: boolean; transcricao?: string } = {}) {
  const registros: Registro[] = [];
  const servidor = http.createServer(async (req, res) => {
    const partes: Buffer[] = [];
    for await (const p of req) partes.push(p as Buffer);
    const corpo = Buffer.concat(partes).toString("latin1");
    registros.push({ rota: req.url ?? "", headers: req.headers, corpo });
    const json = (status: number, dados: unknown) => {
      res.writeHead(status, { "content-type": "application/json" });
      res.end(JSON.stringify(dados));
    };

    if (req.url === "/v1/messages") {
      if (opcoes.falharClaude) return json(400, { type: "error", error: { type: "invalid_request_error", message: "falha simulada" } });
      const b = JSON.parse(Buffer.from(corpo, "latin1").toString("utf8"));
      const ultima = b.messages.at(-1);
      const resultado = Array.isArray(ultima.content) ? ultima.content.find((c: { type: string }) => c.type === "tool_result")?.content : undefined;
      const d = decidir(b.tools.map((t: { name: string }) => t.name), typeof b.messages[0].content === "string" ? b.messages[0].content : "", resultado);
      const content = d.ferramenta
        ? [{ type: "tool_use", id: "toolu_" + registros.length, name: d.ferramenta.nome, input: d.ferramenta.entrada }]
        : [{ type: "text", text: d.texto }];
      return json(200, {
        id: "msg_falso", type: "message", role: "assistant", model: b.model, content,
        stop_reason: d.ferramenta ? "tool_use" : "end_turn", stop_sequence: null, usage: { input_tokens: 10, output_tokens: 10 },
      });
    }
    if (req.url === "/chat/completions") {
      const b = JSON.parse(Buffer.from(corpo, "latin1").toString("utf8"));
      const ultima = b.messages.at(-1);
      const d = decidir(b.tools.map((t: { function: { name: string } }) => t.function.name), b.messages[1].content, ultima.role === "tool" ? ultima.content : undefined);
      const tool_calls = d.ferramenta && [{ id: "call_" + registros.length, type: "function", function: { name: d.ferramenta.nome, arguments: JSON.stringify(d.ferramenta.entrada) } }];
      return json(200, { choices: [{ index: 0, finish_reason: tool_calls ? "tool_calls" : "stop", message: { role: "assistant", content: d.texto ?? null, tool_calls } }] });
    }
    if (req.url === "/audio/transcriptions") {
      if (!String(req.headers["content-type"]).startsWith("multipart/form-data") || !corpo.includes('name="file"; filename="audio.')) return json(400, { error: "multipart inválido" });
      // Reconhece os áudios de exemplo pelo conteúdo e devolve a transcrição guardada.
      const exemplo = EXEMPLOS.find((e) => corpo.includes(fs.readFileSync(`public/audios/${e.arquivo}`).toString("latin1").slice(44, 4000)));
      return json(200, { text: opcoes.transcricao ?? exemplo?.transcricao ?? "Bar do Tião, manda 2 fardos de água" });
    }
    json(404, { erro: "rota desconhecida" });
  });
  await new Promise<void>((ok) => servidor.listen(0, "127.0.0.1", ok));
  const url = `http://127.0.0.1:${(servidor.address() as AddressInfo).port}`;
  return { url, registros, fechar: () => new Promise((ok) => servidor.close(ok)) };
}
