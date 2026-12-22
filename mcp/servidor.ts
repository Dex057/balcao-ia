// Servidor MCP (stdio) com as mesmas ferramentas de consulta usadas pelo agente.
// Uso: npm run mcp   (lê os pedidos do dono MCP_DONO, padrão "externo", no mesmo arquivo de dados do app)
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";
import { FERRAMENTAS_CONSULTA, consultar } from "../lib/consultas";
import { contexto } from "../lib/llm";

const servidor = new McpServer({ name: "balcao-ia", version: "1.0.0" });
const dono = process.env.MCP_DONO || "externo";

for (const f of FERRAMENTAS_CONSULTA) {
  const forma = Object.fromEntries(
    Object.entries(f.schema.properties).map(([nome, p]) => {
      const { type, description } = p as { type: string; description: string };
      return [nome, (type === "integer" ? z.number().int() : z.string()).describe(description)];
    }),
  );
  servidor.registerTool(f.name, { description: f.description, inputSchema: forma, annotations: { readOnlyHint: true } }, async (entrada) => {
    const r = consultar(f.name, entrada, contexto(dono));
    return { content: [{ type: "text" as const, text: JSON.stringify(r) }], isError: "erro" in r };
  });
}

servidor.connect(new StdioServerTransport()).catch((erro) => {
  console.error("Falha ao iniciar o servidor MCP:", erro);
  process.exit(1);
});
