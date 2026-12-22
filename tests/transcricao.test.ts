import fs from "node:fs";
import { expect, it } from "vitest";
import { EXEMPLOS, MAX_AUDIO, transcrever, transcricaoDeExemplo, validarAudio, type Formato } from "@/lib/transcricao";
import { interpretar } from "@/lib/pedido";

const wav = (arquivo: string) => new Uint8Array(fs.readFileSync(`public/audios/${arquivo}`));

it("aceita só áudio de verdade e dentro do limite", () => {
  expect(validarAudio(wav(EXEMPLOS[0].arquivo), "audio/wav")).toMatchObject({ ext: "wav" });
  const webm = new Uint8Array(200); webm.set([0x1a, 0x45, 0xdf, 0xa3]);
  expect(validarAudio(webm, "audio/webm;codecs=opus")).toMatchObject({ ext: "webm" });
  const m4a = new Uint8Array(200); m4a.set([0, 0, 0, 0x20, ...Buffer.from("ftyp")]);
  expect(validarAudio(m4a, "audio/mp4")).toMatchObject({ ext: "m4a" });
  expect(validarAudio(new Uint8Array(10), "audio/wav")).toHaveProperty("erro");
  expect(validarAudio(new Uint8Array(MAX_AUDIO + 1), "audio/wav")).toHaveProperty("erro");
  expect(validarAudio(new TextEncoder().encode("<html>".repeat(50)), "audio/wav")).toHaveProperty("erro"); // tipo mentido
  expect(validarAudio(wav(EXEMPLOS[0].arquivo), "text/html")).toHaveProperty("erro");
});

it("os áudios de exemplo têm transcrição guardada que vira pedido completo", () => {
  expect(EXEMPLOS).toHaveLength(3);
  for (const e of EXEMPLOS) {
    expect(transcricaoDeExemplo(wav(e.arquivo))).toBe(e.transcricao);
    const r = interpretar(e.transcricao);
    expect(r.clienteId).toBeTruthy();
    expect(r.itens.length).toBeGreaterThanOrEqual(2);
    expect(r.semQuantidade).toEqual([]);
  }
  expect(transcricaoDeExemplo(new Uint8Array(500))).toBeNull();
});

it("chama o endpoint de transcrição no formato multipart esperado", async () => {
  let pedido: { url: string; init: RequestInit } | undefined;
  const falso = (async (url: string, init: RequestInit) => {
    pedido = { url, init };
    return Response.json({ text: "  manda dois arroz  " });
  }) as typeof fetch;
  const fmt = validarAudio(wav(EXEMPLOS[0].arquivo), "audio/wav") as Formato;
  const texto = await transcrever(wav(EXEMPLOS[0].arquivo), fmt, { TRANSCRICAO_API_KEY: "k", TRANSCRICAO_IDIOMA: "pt" }, falso);
  expect(texto).toBe("manda dois arroz");
  expect(pedido!.url).toBe("https://api.openai.com/v1/audio/transcriptions");
  expect((pedido!.init.headers as Record<string, string>).Authorization).toBe("Bearer k");
  const form = pedido!.init.body as FormData;
  expect(form.get("model")).toBe("gpt-transcribe");
  expect(form.get("language")).toBe("pt");
  expect((form.get("file") as File).name).toBe("audio.wav");

  const erro = (async () => new Response("quota", { status: 429 })) as typeof fetch;
  await expect(transcrever(wav(EXEMPLOS[0].arquivo), fmt, { TRANSCRICAO_API_KEY: "k" }, erro)).rejects.toThrow("429");
  const vazio = (async () => Response.json({ text: "" })) as typeof fetch;
  await expect(transcrever(wav(EXEMPLOS[0].arquivo), fmt, { TRANSCRICAO_API_KEY: "k" }, vazio)).rejects.toThrow("sem texto");
});
