// Exercita as três capacidades contra as APIs reais, com as chaves do .env.
// Uso: npm run testar-real
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { normalizar } from "../lib/dados";
import { NOME_PROVEDOR, processarMensagem, provedorConfigurado, responderPergunta } from "../lib/llm";
import { EXEMPLOS, transcrever, transcricaoConfigurada, validarAudio, type Formato } from "../lib/transcricao";

if (fs.existsSync(".env")) process.loadEnvFile(".env");
process.env.DATA_FILE = path.join(os.tmpdir(), `balcao-testar-real-${Date.now()}.json`); // não mexe nos dados do app

const provedor = provedorConfigurado();
const temTranscricao = transcricaoConfigurada();
const resultados: { nome: string; ok: boolean | null; detalhe: string }[] = [];

async function caso(nome: string, falta: string | null, fn: () => Promise<string>) {
  if (falta) return resultados.push({ nome, ok: null, detalhe: `pulado: falta ${falta}` });
  const inicio = Date.now();
  try {
    const detalhe = await fn();
    resultados.push({ nome, ok: true, detalhe: `${detalhe} (${Date.now() - inicio} ms)` });
  } catch (e) {
    resultados.push({ nome, ok: false, detalhe: e instanceof Error ? e.message : String(e) });
  }
}

function confere(condicao: unknown, mensagem: string): asserts condicao {
  if (!condicao) throw new Error(mensagem);
}

async function main() {
  if (!provedor && !temTranscricao) {
    console.log("Nenhuma chave configurada. Preencha no .env (veja .env.example):");
    console.log("  - ANTHROPIC_API_KEY ou DEEPSEEK_API_KEY: pedidos por mensagem e perguntas com IA");
    console.log("  - TRANSCRICAO_API_KEY (e, se não for OpenAI, TRANSCRICAO_URL e TRANSCRICAO_MODELO): áudio");
    process.exit(1);
  }
  const semLLM = provedor ? null : "ANTHROPIC_API_KEY ou DEEPSEEK_API_KEY";
  console.log(`Provedor: ${provedor ? NOME_PROVEDOR[provedor.nome] : "nenhum"} · Transcrição: ${temTranscricao ? process.env.TRANSCRICAO_URL || "OpenAI" : "não configurada"}\n`);

  await caso("1. Mensagem completa vira pedido pendente", semLLM, async () => {
    const r = await processarMensagem("teste", "Oi, aqui é do Empório Dona Lurdes. Manda 6 cafés e 4 detergentes, por favor.", { origem: "mensagem", provedor });
    confere(r.modo === "ia", `modo ${r.modo} (a IA não respondeu; veja o log acima)`);
    confere(r.pedido, `nenhum pedido registrado. Resposta: ${r.resposta}`);
    const itens = Object.fromEntries(r.pedido.itens.map((i) => [i.produtoId, i.quantidade]));
    confere(r.pedido.clienteId === "C04" && itens.P04 === 6 && itens.P12 === 4, `pedido diferente do esperado: ${JSON.stringify(r.pedido.itens)} cliente ${r.pedido.clienteId}`);
    return `"${r.resposta}"`;
  });

  await caso("2. Mensagem incompleta não registra e pede o que falta", semLLM, async () => {
    const r = await processarMensagem("teste", "manda arroz e feijão", { origem: "mensagem", provedor });
    confere(r.modo === "ia", `modo ${r.modo}`);
    confere(!r.pedido, "registrou pedido sem cliente nem quantidade");
    return `"${r.resposta}"`;
  });

  await caso("3. Mensagem identifica o cliente pelo telefone", semLLM, async () => {
    const r = await processarMensagem("teste", "Bom dia, manda 2 fardos de água", { origem: "mensagem", remetente: "+55 11 95555-0106", provedor });
    confere(r.pedido?.clienteId === "C06", `cliente ${r.pedido?.clienteId ?? "nenhum"}. Resposta: ${r.resposta}`);
    return `"${r.resposta}"`;
  });

  await caso("4. Pergunta: quanto vendi essa semana", semLLM, async () => {
    const r = await responderPergunta("teste", "Quanto vendi essa semana?", provedor);
    confere(r.modo === "ia", `modo ${r.modo}`);
    confere(/R\$\s?\d/.test(r.resposta), `resposta sem valor em reais: ${r.resposta}`);
    return `"${r.resposta}"`;
  });

  await caso("5. Pergunta: produto que mais saiu no mês passado", semLLM, async () => {
    const r = await responderPergunta("teste", "Qual produto mais saiu no mês passado?", provedor);
    confere(r.modo === "ia", `modo ${r.modo}`);
    const nomes = ["arroz", "feijao", "acucar", "cafe", "oleo", "farinha", "macarrao", "leite", "refrigerante", "agua", "sabao", "detergente"];
    confere(nomes.some((n) => normalizar(r.resposta).includes(n)), `nenhum produto citado: ${r.resposta}`);
    return `"${r.resposta}"`;
  });

  for (const ex of EXEMPLOS) {
    await caso(`6. Áudio "${ex.titulo}" transcrito e registrado`, temTranscricao ? null : "TRANSCRICAO_API_KEY", async () => {
      const bytes = new Uint8Array(fs.readFileSync(path.join("public", "audios", ex.arquivo)));
      const texto = await transcrever(bytes, validarAudio(bytes, "audio/wav") as Formato);
      const palavras = (s: string) => new Set(normalizar(s).split(/[^a-z0-9]+/).filter((w) => w.length > 2));
      const esperado = palavras(ex.transcricao), obtido = palavras(texto);
      const acerto = [...esperado].filter((w) => obtido.has(w)).length / esperado.size;
      confere(acerto >= 0.7, `transcrição diferente (${Math.round(acerto * 100)}% das palavras): "${texto}"`);
      const r = await processarMensagem("teste", texto, { origem: "audio", provedor });
      confere(r.pedido, `transcreveu ("${texto}") mas não registrou pedido (${r.modo}): ${r.resposta}`);
      return `${Math.round(acerto * 100)}% das palavras · "${texto}" → pedido ${r.modo === "ia" ? "pela IA" : "pelas regras"}`;
    });
  }

  console.log("");
  for (const r of resultados) console.log(`${r.ok === null ? "–" : r.ok ? "✔" : "✘"} ${r.nome}\n    ${r.detalhe}`);
  const falhas = resultados.filter((r) => r.ok === false).length, pulados = resultados.filter((r) => r.ok === null).length;
  console.log(`\n${resultados.length - falhas - pulados} passaram, ${falhas} falharam, ${pulados} pulados.`);
  fs.rmSync(process.env.DATA_FILE!, { force: true });
  process.exit(falhas ? 1 : 0);
}

main();
