import os from "node:os";
import path from "node:path";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { afterAll, beforeAll, expect, it } from "vitest";
import { hoje, somarDias } from "@/lib/dados";

// Sobe o servidor MCP de verdade (processo filho, stdio) e conversa com ele como um cliente MCP.
const cliente = new Client({ name: "teste", version: "1.0.0" });

beforeAll(async () => {
  const env = { ...process.env, DATA_FILE: path.join(os.tmpdir(), `balcao-mcp-${Math.random()}.json`) } as Record<string, string>;
  await cliente.connect(new StdioClientTransport({ command: process.execPath, args: ["--import", "tsx", "mcp/servidor.ts"], env, cwd: process.cwd(), stderr: "pipe" }));
});
afterAll(() => cliente.close());

const texto = (r: Awaited<ReturnType<typeof cliente.callTool>>) => JSON.parse((r.content as { text: string }[])[0].text);

it("lista as ferramentas de consulta", async () => {
  const { tools } = await cliente.listTools();
  expect(tools.map((t) => t.name).sort()).toEqual(["catalogo", "pedidos_pendentes", "ranking_clientes", "ranking_produtos", "resumo_vendas"]);
  expect(tools.find((t) => t.name === "ranking_produtos")!.inputSchema.required).toEqual(["de", "ate", "limite"]);
});

it("consulta vendas e ranking pelo protocolo", async () => {
  const ate = hoje(), de = somarDias(ate, -29);
  const resumo = texto(await cliente.callTool({ name: "resumo_vendas", arguments: { de, ate } }));
  expect(resumo.pedidos).toBeGreaterThan(0);
  expect(resumo.faturamento).toMatch(/^R\$ /);
  const ranking = texto(await cliente.callTool({ name: "ranking_produtos", arguments: { de, ate, limite: 3 } }));
  expect(ranking.produtos).toHaveLength(3);
});

it("erro de validação volta como isError", async () => {
  const r = await cliente.callTool({ name: "resumo_vendas", arguments: { de: "ontem", ate: hoje() } });
  expect(r.isError).toBe(true);
  expect(texto(r).erro).toContain("AAAA-MM-DD");
});
