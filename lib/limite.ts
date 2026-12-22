// ponytail: contador em memória, zera ao reiniciar e não é compartilhado entre instâncias; usar Redis se escalar horizontalmente.
const contas = new Map<string, { n: number; zeraEm: number }>();
const DIA = 24 * 60 * 60 * 1000;

export function permitir(chave: string, max: number, janela = DIA, agora = Date.now()): boolean {
  const c = contas.get(chave);
  if (!c || c.zeraEm <= agora) {
    if (contas.size > 50_000) for (const [k, v] of contas) if (v.zeraEm <= agora) contas.delete(k);
    contas.set(chave, { n: 1, zeraEm: agora + janela });
    return true;
  }
  if (c.n >= max) return false;
  c.n++;
  return true;
}
