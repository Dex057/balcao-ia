import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, expect, it } from "vitest";
import { processarMensagem, provedorConfigurado, responderPergunta } from "@/lib/llm";
import { EXEMPLOS, transcrever, validarAudio, type Formato } from "@/lib/transcricao";
import { iniciarServidorFalso } from "./servidor-falso";

// Caminho real (SDK oficial do Claude, fetch do DeepSeek, multipart da transcrição) contra um servidor local.
let srv: Awaited<ReturnType<typeof iniciarServidorFalso>>;
const env = { ...process.env };
beforeEach(() => {
  process.env.DATA_FILE = path.join(os.tmpdir(), `balcao-http-${Math.random()}.json`);
});
afterEach(async () => {
  process.env = { ...env };
  await srv?.fechar();
});

it("Claude pelo SDK: pedido e pergunta com laço de ferramentas", async () => {
  srv = await iniciarServidorFalso();
  process.env.ANTHROPIC_BASE_URL = srv.url;
  const p = provedorConfigurado({ ANTHROPIC_API_KEY: "chave-falsa" })!;
  const r = await processarMensagem("v1", "Bar do Tião: 3 fardos de refrigerante", { origem: "mensagem", provedor: p });
  expect(r).toMatchObject({ modo: "ia", pedido: { clienteId: "C02", status: "pendente" } });
  const q = await responderPergunta("v1", "quanto vendi essa semana?", p);
  expect(q.modo).toBe("ia");
  expect(q.resposta).toContain("faturamento");
  const primeira = srv.registros[0];
  expect(primeira.headers["x-api-key"] ?? primeira.headers.authorization).toMatch(/^(Bearer )?chave-falsa$/); // o SDK escolhe o cabeçalho
  expect(primeira.headers["anthropic-version"]).toBeTruthy();
  expect(JSON.parse(primeira.corpo)).toMatchObject({ model: "claude-haiku-5-5", output_config: { effort: "low" } });
});

it("Claude: erro da API cai nas regras sem derrubar o fluxo", async () => {
  srv = await iniciarServidorFalso({ falharClaude: true });
  process.env.ANTHROPIC_BASE_URL = srv.url;
  const p = provedorConfigurado({ ANTHROPIC_API_KEY: "chave-falsa" })!;
  const r = await processarMensagem("v1", "Bar do Tião: 3 fardos de refrigerante", { origem: "mensagem", provedor: p });
  expect(r).toMatchObject({ modo: "regras-apos-falha", pedido: { clienteId: "C02" } });
});

it("DeepSeek por fetch: pedido e pergunta", async () => {
  srv = await iniciarServidorFalso();
  process.env.DEEPSEEK_BASE_URL = srv.url;
  process.env.DEEPSEEK_API_KEY = "ds-falsa";
  const p = provedorConfigurado({ DEEPSEEK_API_KEY: "ds-falsa" })!;
  const r = await processarMensagem("v1", "Padaria Pão Quente quer 4 cafés", { origem: "mensagem", provedor: p });
  expect(r).toMatchObject({ modo: "ia", pedido: { clienteId: "C03" } });
  expect((await responderPergunta("v1", "quanto vendi?", p)).modo).toBe("ia");
  expect(srv.registros[0].headers.authorization).toBe("Bearer ds-falsa");
});

it("transcrição: multipart real até o endpoint configurado", async () => {
  srv = await iniciarServidorFalso({ transcricao: "Mercadinho São Jorge, 5 arroz" });
  const bytes = new Uint8Array(fs.readFileSync(`public/audios/${EXEMPLOS[0].arquivo}`));
  const texto = await transcrever(bytes, validarAudio(bytes, "audio/wav") as Formato, { TRANSCRICAO_API_KEY: "t", TRANSCRICAO_URL: `${srv.url}/audio/transcriptions` });
  expect(texto).toBe("Mercadinho São Jorge, 5 arroz");
  expect(srv.registros[0].corpo).toContain('name="model"');
  expect(srv.registros[0].headers.authorization).toBe("Bearer t");
});
