import { createHash, randomUUID, timingSafeEqual } from "node:crypto";
import { cookies, headers } from "next/headers";
import { permitir } from "./limite";

// Identificador anônimo do navegador. Cada visitante só enxerga e decide os próprios pedidos.
export async function visitante(): Promise<string> {
  const jar = await cookies();
  let id = jar.get("vid")?.value;
  if (!id || !/^[0-9a-f-]{36}$/.test(id)) {
    id = randomUUID();
    jar.set("vid", id, { httpOnly: true, sameSite: "lax", secure: process.env.NODE_ENV === "production", path: "/", maxAge: 60 * 60 * 24 * 30 });
  }
  return id;
}

export async function ip(): Promise<string> {
  const h = await headers();
  return h.get("x-forwarded-for")?.split(",")[0].trim() || h.get("x-real-ip") || "local";
}

const resumo = (s: string) => createHash("sha256").update(s).digest();

// Integrações (n8n, webhook de WhatsApp) mandam "Authorization: Bearer <WEBHOOK_TOKEN>" e usam o dono "externo".
// Sem cabeçalho: visitante do navegador. Cabeçalho errado ou sem WEBHOOK_TOKEN configurado: null (401).
export async function dono(req: Request): Promise<string | null> {
  const auth = req.headers.get("authorization");
  if (!auth) return visitante();
  const token = process.env.WEBHOOK_TOKEN;
  const enviado = auth.replace(/^Bearer\s+/i, "");
  return token && timingSafeEqual(resumo(enviado), resumo(token)) ? "externo" : null;
}

export const LIMITE_VISITANTE = Number(process.env.LIMITE_POR_VISITANTE) || 30;
export const LIMITE_AUDIO = Number(process.env.LIMITE_AUDIO_POR_VISITANTE) || 10;

// Mensagens, perguntas e áudios contam juntos por visitante (e 3x isso por IP). O dono "externo" não tem limite.
export async function dentroDoLimite(d: string, extra?: { chave: string; max: number }): Promise<boolean> {
  if (d === "externo") return true;
  if (extra && !permitir(`${extra.chave}:${d}`, extra.max)) return false;
  return permitir("v:" + d, LIMITE_VISITANTE) && permitir("ip:" + (await ip()), LIMITE_VISITANTE * 3);
}

export const negado = () => Response.json({ erro: "Token de integração inválido." }, { status: 401 });
export const limiteAtingido = () => Response.json({ erro: "Limite de uso desta demonstração atingido. Tente novamente amanhã." }, { status: 429 });
