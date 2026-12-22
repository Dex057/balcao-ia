import os from "node:os";
import path from "node:path";
import Anthropic from "@anthropic-ai/sdk";
import { beforeEach, describe, expect, it } from "vitest";
import { processarMensagem, provedorConfigurado, responderPergunta, type Provedor, type RespostaDeepSeek } from "@/lib/llm";
import { pedidosDe } from "@/lib/store";

beforeEach(() => {
  process.env.DATA_FILE = path.join(os.tmpdir(), `balcao-llm-${Math.random()}.json`);
});

// Um passo do roteiro, em formato neutro; cada cliente falso traduz para o formato do seu provedor.
type Passo = { texto?: string; ferramentas?: { nome: string; entrada: object | string }[] } | Error | "recusa";

function claudeFalso(roteiro: Passo[]) {
  const chamadas: Anthropic.MessageCreateParamsNonStreaming[] = [];
  const p: Provedor = {
    nome: "claude",
    cliente: {
      messages: {
        async create(params) {
          chamadas.push(structuredClone(params));
          const s = roteiro.shift()!;
          if (s instanceof Error) throw s;
          if (s === "recusa") return { content: [], stop_reason: "refusal" } as unknown as Anthropic.Message;
          const content: object[] = [{ type: "thinking", thinking: "", signature: "sig" }];
          if (s.texto) content.push({ type: "text", text: s.texto });
          s.ferramentas?.forEach((f, i) => content.push({ type: "tool_use", id: `t${i}`, name: f.nome, input: f.entrada }));
          return { content, stop_reason: s.ferramentas ? "tool_use" : "end_turn" } as unknown as Anthropic.Message;
        },
      },
    },
  };
  return { p, chamadas };
}

function deepseekFalso(roteiro: Passo[]) {
  const chamadas: Record<string, any>[] = [];
  const p: Provedor = {
    nome: "deepseek",
    async chamar(corpo) {
      chamadas.push(structuredClone(corpo));
      const s = roteiro.shift()!;
      if (s instanceof Error) throw s;
      if (s === "recusa") return { choices: [{ finish_reason: "content_filter", message: { content: null } }] };
      const tool_calls = s.ferramentas?.map((f, i) => ({
        id: `call_${i}`,
        type: "function",
        function: { name: f.nome, arguments: typeof f.entrada === "string" ? f.entrada : JSON.stringify(f.entrada) },
      }));
      return { choices: [{ finish_reason: tool_calls ? "tool_calls" : "stop", message: { content: s.texto ?? null, tool_calls } }] } as RespostaDeepSeek;
    },
  };
  return { p, chamadas };
}

const PEDIDO = { cliente_id: "C02", itens: [{ produto_id: "P09", quantidade: 3 }] };
const MSG = "Bar do Tião aqui, manda 3 fardos de refrigerante";
// Resultados de ferramenta da última volta (Claude: uma mensagem user; DeepSeek: uma mensagem "tool" por chamada).
const ultimaMsg = (c: object) => {
  const m = (c as { messages: { role: string }[] }).messages;
  return JSON.stringify(m.slice(m.findLastIndex((x) => x.role === "assistant") + 1));
};

for (const [nome, falso] of [["Claude", claudeFalso], ["DeepSeek", deepseekFalso]] as const) {
  describe(`provedor ${nome}`, () => {
    it("pedido: registra pela ferramenta como pendente e devolve o texto do modelo", async () => {
      const { p, chamadas } = falso([{ ferramentas: [{ nome: "registrar_pedido", entrada: PEDIDO }] }, { texto: "Anotado! Seu pedido aguarda aprovação." }]);
      const r = await processarMensagem("v1", MSG, { origem: "mensagem", remetente: "+55 11 95555-0102", provedor: p });
      expect(r).toMatchObject({ resposta: "Anotado! Seu pedido aguarda aprovação.", modo: "ia", pedido: { status: "pendente", clienteId: "C02", totalCentavos: 13770 } });
      expect(pedidosDe("v1")).toHaveLength(1);
      expect(JSON.stringify(chamadas[0])).toContain("Bar do Tião | 11955550102"); // clientes e catálogo no prompt
      expect(JSON.stringify(chamadas[0])).toContain("5511955550102"); // telefone do remetente
      expect(ultimaMsg(chamadas[1])).toContain("pendente"); // resultado da ferramenta volta ao modelo
    });

    it("pedido: entrada inválida não grava e o erro volta ao modelo; segunda gravação é bloqueada", async () => {
      const { p, chamadas } = falso([
        { ferramentas: [{ nome: "registrar_pedido", entrada: { ...PEDIDO, itens: [{ produto_id: "P09", quantidade: 0 }] } }] },
        { ferramentas: [{ nome: "registrar_pedido", entrada: PEDIDO }, { nome: "registrar_pedido", entrada: PEDIDO }, { nome: "apagar_tudo", entrada: {} }] },
        { texto: "Pronto." },
      ]);
      await processarMensagem("v1", MSG, { origem: "mensagem", provedor: p });
      expect(ultimaMsg(chamadas[1])).toContain("Quantidade inválida");
      expect(ultimaMsg(chamadas[2])).toContain("já foi registrado");
      expect(ultimaMsg(chamadas[2])).toContain("ferramenta desconhecida");
      expect(pedidosDe("v1")).toHaveLength(1);
    });

    it("pedido: modelo pede esclarecimento sem registrar", async () => {
      const { p } = falso([{ texto: "Qual a quantidade de arroz?" }]);
      const r = await processarMensagem("v1", "manda arroz", { origem: "mensagem", provedor: p });
      expect(r).toMatchObject({ resposta: "Qual a quantidade de arroz?", modo: "ia" });
      expect(r.pedido).toBeUndefined();
    });

    it("pedido: erro de rede, recusa ou resposta sem texto caem nas regras", async () => {
      for (const passo of [new Error("rede caiu"), "recusa" as const, {}]) {
        const { p } = falso([passo]);
        const r = await processarMensagem("v-" + Math.random(), MSG, { origem: "mensagem", provedor: p });
        expect(r.modo).toBe("regras-apos-falha");
        expect(r.pedido?.clienteId).toBe("C02");
      }
    });

    it("pedido: se o modelo registrou e depois falhou, não registra de novo", async () => {
      const { p } = falso([{ ferramentas: [{ nome: "registrar_pedido", entrada: PEDIDO }] }, new Error("caiu")]);
      const r = await processarMensagem("v1", MSG, { origem: "mensagem", provedor: p });
      expect(r).toMatchObject({ modo: "ia", resposta: expect.stringContaining("Aguardando aprovação") });
      expect(pedidosDe("v1")).toHaveLength(1);
    });

    it("pergunta: consulta pelas ferramentas e responde", async () => {
      const { p, chamadas } = falso([
        { ferramentas: [{ nome: "resumo_vendas", entrada: { de: "ontem", ate: "2026-12-01" } }] },
        { ferramentas: [{ nome: "ranking_produtos", entrada: { de: "2026-12-01", ate: "2026-12-01", limite: 3 } }] },
        { texto: "O arroz foi o que mais saiu." },
      ]);
      const r = await responderPergunta("v1", "qual produto mais saiu?", p);
      expect(r).toEqual({ resposta: "O arroz foi o que mais saiu.", modo: "ia" });
      expect(JSON.stringify(chamadas[0])).toMatch(/Hoje é \d{4}-\d{2}-\d{2}/);
      expect(ultimaMsg(chamadas[1])).toContain("erro");
      expect(ultimaMsg(chamadas[2])).toContain("produtos");
    });

    it("pergunta: falha do modelo cai nas regras", async () => {
      const { p } = falso(["recusa"]);
      expect(await responderPergunta("v1", "quanto vendi hoje?", p)).toMatchObject({ modo: "regras-apos-falha", resposta: expect.stringMatching(/hoje|Nenhuma venda/) });
    });

    it("laço termina mesmo se o modelo só chamar ferramentas", async () => {
      const { p, chamadas } = falso(Array.from({ length: 10 }, () => ({ ferramentas: [{ nome: "catalogo", entrada: {} }] })));
      expect((await responderPergunta("v1", "preços?", p)).modo).toBe("regras-apos-falha");
      expect(chamadas).toHaveLength(5);
    });
  });
}

it("Claude: formato do pedido (modelo, esforço, ferramentas estritas, cache, histórico com thinking)", async () => {
  const { p, chamadas } = claudeFalso([{ ferramentas: [{ nome: "catalogo", entrada: {} }] }, { texto: "ok" }]);
  await responderPergunta("v1", "preços?", p);
  const r = chamadas[0];
  expect(r.model).toBe("claude-haiku-5-5");
  expect(r.output_config).toEqual({ effort: "low" });
  expect(r.tools!.every((t) => "strict" in t && t.strict)).toBe(true);
  expect(JSON.stringify(r.tools)).not.toMatch(/minimum|maximum/); // não suportados no modo estrito
  expect((r.system as { cache_control?: object }[])[0].cache_control).toEqual({ type: "ephemeral" });
  const r2 = chamadas[1];
  expect(r2.messages.map((m) => m.role)).toEqual(["user", "assistant", "user"]);
  expect(JSON.stringify(r2.messages[1].content)).toContain("thinking"); // bloco de thinking devolvido intacto
  expect(r2.messages[2].content).toEqual([{ type: "tool_result", tool_use_id: "t0", content: expect.stringContaining("produtos") }]);
});

it("DeepSeek: formato do pedido e argumentos que não são JSON", async () => {
  const { p, chamadas } = deepseekFalso([{ ferramentas: [{ nome: "registrar_pedido", entrada: "{quebrado" }] }, { texto: "Pode repetir?" }]);
  await processarMensagem("v1", MSG, { origem: "mensagem", provedor: p });
  const r = chamadas[0];
  expect(r.model).toBe("deepseek-flash");
  expect(r.thinking).toEqual({ type: "disabled" });
  expect(r.messages[0].role).toBe("system");
  expect(r.tools[0]).toMatchObject({ type: "function", function: { name: "registrar_pedido" } });
  expect(chamadas[1].messages.at(-2)).toMatchObject({ role: "assistant", tool_calls: [{ id: "call_0" }] });
  expect(chamadas[1].messages.at(-1)).toMatchObject({ role: "tool", tool_call_id: "call_0", content: expect.stringContaining("JSON") });
  expect(pedidosDe("v1")).toHaveLength(0);
});

it("escolhe o provedor pela chave configurada", () => {
  expect(provedorConfigurado({})).toBeNull();
  expect(provedorConfigurado({ ANTHROPIC_API_KEY: "a" })?.nome).toBe("claude");
  expect(provedorConfigurado({ DEEPSEEK_API_KEY: "d" })?.nome).toBe("deepseek");
  expect(provedorConfigurado({ ANTHROPIC_API_KEY: "a", DEEPSEEK_API_KEY: "d" })?.nome).toBe("claude");
  expect(provedorConfigurado({ ANTHROPIC_API_KEY: "a", DEEPSEEK_API_KEY: "d", LLM_PROVIDER: "deepseek" })?.nome).toBe("deepseek");
});

const CANCELAMENTOS = [
  "Bar do Tião: não quero mais os 3 refrigerantes, cancela",
  "Bar do Tião, cancela o pedido de 3 refrigerantes",
  "Bar do Tião: não manda os 2 fardos de água",
  "Bar do Tião, manda 3 refri, mas não quero cerveja",
  "Bar do Tião desistiu dos 3 refrigerantes",
];

it("cancelamento ou negação nunca cria pedido (regras e IA)", async () => {
  for (const texto of CANCELAMENTOS) {
    const r = await processarMensagem("v1", texto, { origem: "mensagem", provedor: null });
    expect(r.pedido, texto).toBeUndefined();
    expect(r.resposta).toMatch(/Nada foi registrado.*pessoa.*painel/);
    const { p, chamadas } = claudeFalso([{ ferramentas: [{ nome: "registrar_pedido", entrada: PEDIDO }] }, { texto: "ok" }]);
    expect((await processarMensagem("v1", texto, { origem: "mensagem", provedor: p })).pedido).toBeUndefined();
    expect(chamadas).toHaveLength(0); // a trava vem antes do modelo
  }
  expect(pedidosDe("v1")).toHaveLength(0);
});

it("o prompt do pedido cobre cancelamento e pergunta de preço", async () => {
  const { p, chamadas } = claudeFalso([{ texto: "ok" }]);
  await processarMensagem("v1", "oi", { origem: "mensagem", provedor: p });
  const sistema = JSON.stringify(chamadas[0].system);
  expect(sistema).toMatch(/cancel/);
  expect(sistema).toMatch(/preço/);
});

it("pergunta de preço responde o preço sem registrar; pedido educado em forma de pergunta registra", async () => {
  const r = await processarMensagem("v1", "Bar do Tião, quanto custa o feijão?", { origem: "mensagem", provedor: null });
  expect(r.pedido).toBeUndefined();
  expect(r.resposta).toContain("R$ 8,49");
  expect(r.resposta).not.toContain("falta");
  const educado = await processarMensagem("v1", "Bar do Tião aqui, pode mandar 3 fardos de refri?", { origem: "mensagem", provedor: null });
  expect(educado.pedido?.itens).toEqual([expect.objectContaining({ produtoId: "P09", quantidade: 3 })]);
});

it("sem provedor: modo demonstração por regras", async () => {
  const r = await processarMensagem("v1", MSG, { origem: "mensagem", provedor: null });
  expect(r).toMatchObject({ modo: "regras", pedido: { clienteId: "C02" } });
  expect((await processarMensagem("v1", "manda arroz", { origem: "mensagem", provedor: null })).resposta).toContain("falta");
});
