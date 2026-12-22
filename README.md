# Balcão · Distribuidora Vale do Ipê

**Demonstração no ar:** https://balcao-ia.vercel.app

Demonstração de um balcão digital para uma distribuidora de alimentos e bebidas **fictícia**. Catálogo, clientes, pedidos e histórico de vendas são inventados. Sobre a mesma base de dados, o sistema faz três coisas:

1. **Agente que executa.** Chega uma mensagem de texto com um pedido. O agente identifica cliente, produtos e quantidades e registra o pedido como **pendente**. Uma pessoa aprova ou recusa no painel. Só depois de aprovado o pedido conta como venda.
2. **Pergunte ao seu sistema.** Perguntas em linguagem natural ("quanto vendi essa semana?", "qual produto mais saiu?") são respondidas com consultas aos dados por ferramentas. As mesmas ferramentas ficam disponíveis num **servidor MCP**.
3. **Áudio vira pedido.** Envie ou grave um áudio. Ele é transcrito e segue o fluxo 1.

## Modos de funcionamento

| | Sem chave (modo demonstração) | Com chave |
|---|---|---|
| Pedido por mensagem | Regras: reconhece clientes, produtos, quantidades por extenso ("duas", "meia dúzia") e o telefone do remetente | Claude ou DeepSeek com a ferramenta `registrar_pedido` |
| Perguntas | Regras para as perguntas mais comuns (períodos, ranking, cliente, preço, pendentes) | Claude ou DeepSeek com as ferramentas de consulta |
| Áudio | Só os três áudios de exemplo, com transcrição guardada | Qualquer áudio, por um endpoint compatível com `/audio/transcriptions` |

O modelo nunca grava nada diretamente: tudo o que ele devolve passa pela mesma validação do modo por regras (cliente e produtos existentes, quantidades inteiras de 1 a 999, até 20 itens). Se o modelo falhar, recusar ou não devolver texto, as regras assumem e a resposta indica isso.

A API do Claude não recebe áudio, por isso a transcrição usa um serviço separado (OpenAI, Groq ou outro compatível).

## Como rodar

Requer Node.js 22 ou mais recente.

```bash
npm install
npm run dev          # http://localhost:3104
```

Outros comandos:

```bash
npm test             # testes (vitest)
npm run build        # build de produção
npm run mcp          # servidor MCP por stdio
npm run testar-real  # testa as três capacidades com as chaves do .env
```

## Colocando as chaves

1. Copie `.env.example` para `.env`.
2. Preencha `ANTHROPIC_API_KEY` (ou `DEEPSEEK_API_KEY`) e, para áudio, `TRANSCRICAO_API_KEY`. Os modelos padrão são `claude-haiku-5-5`, `deepseek-flash` e `gpt-transcribe`, trocáveis pelas variáveis do arquivo.
3. Rode `npm run testar-real`. Ele registra pedidos por mensagem (completo, incompleto e identificado pelo telefone), faz duas perguntas e transcreve os três áudios de exemplo, e imprime o que passou e o que falhou. Usa um arquivo de dados temporário, sem mexer nos dados do app. Sem nenhuma chave, ele lista o que falta e sai.

## Integrações (n8n, WhatsApp)

As rotas aceitam o cabeçalho `Authorization: Bearer <WEBHOOK_TOKEN>`. Com ele, os pedidos vão para a área `externo`, separada dos visitantes da página.

```bash
# Registrar um pedido a partir de uma mensagem
curl -X POST http://localhost:3104/api/mensagem \
  -H "Authorization: Bearer $WEBHOOK_TOKEN" -H "Content-Type: application/json" \
  -d '{"texto":"Bar do Tião: 3 fardos de refrigerante","remetente":"+55 11 95555-0102"}'

# Áudio (multipart, campo "audio", até 4 MB)
curl -X POST http://localhost:3104/api/audio -H "Authorization: Bearer $WEBHOOK_TOKEN" -F audio=@public/audios/pedido-padaria.wav

# Listar, aprovar ou recusar
curl http://localhost:3104/api/pedidos -H "Authorization: Bearer $WEBHOOK_TOKEN"
curl -X POST http://localhost:3104/api/pedidos -H "Authorization: Bearer $WEBHOOK_TOKEN" \
  -H "Content-Type: application/json" -d '{"id":"<id>","acao":"aprovar"}'

# Pergunta
curl -X POST http://localhost:3104/api/pergunta -H "Authorization: Bearer $WEBHOOK_TOKEN" \
  -H "Content-Type: application/json" -d '{"pergunta":"quanto vendi essa semana?"}'
```

## Servidor MCP

`npm run mcp` sobe um servidor MCP por stdio (SDK oficial) com as ferramentas `resumo_vendas`, `ranking_produtos`, `ranking_clientes`, `pedidos_pendentes` e `catalogo`. Ele consulta o histórico e os pedidos aprovados da área `MCP_DONO` (padrão `externo`). Exemplo de configuração num cliente MCP:

```json
{
  "mcpServers": {
    "balcao": { "command": "npm", "args": ["run", "mcp", "--silent", "--prefix", "/caminho/para/balcao-ia"] }
  }
}
```

## Áudios de exemplo

Os arquivos em `public/audios` foram gerados com a voz do Windows "Microsoft Maria Desktop" por `scripts/gerar-audios.ps1`, que também grava a transcrição de cada um em `lib/audios-exemplo.json`. Para refazer:

```powershell
powershell -ExecutionPolicy Bypass -File scripts/gerar-audios.ps1
```

## Estrutura

```
app/                 página (abas + painel) e rotas /api/mensagem, /api/pergunta, /api/audio, /api/pedidos
lib/dados.ts         catálogo, clientes e histórico de vendas gerado (90 dias)
lib/pedido.ts        leitura do pedido por regras e validação
lib/consultas.ts     ferramentas de consulta e respostas por regras
lib/llm.ts           Claude e DeepSeek, laço de ferramentas e os dois fluxos
lib/transcricao.ts   validação do áudio e chamada de transcrição
lib/store.ts         pedidos em arquivo JSON, separados por visitante
mcp/servidor.ts      servidor MCP
scripts/             testar-real e geração dos áudios
tests/               testes, incluindo um servidor local que imita as APIs
```

Os dados ficam em `data/banco.json`. Na Vercel, como a pasta do projeto é somente leitura, ficam no diretório temporário e somem quando a instância reinicia.
