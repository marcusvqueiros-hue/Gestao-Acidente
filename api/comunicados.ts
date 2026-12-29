// Função serverless (Vercel): apaga um comunicado. Somente administradores autenticados.
// No banco, os usuários só têm leitura em "comunicados"; a exclusão passa por aqui com a chave de serviço.

const URL_BASE = (process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL || "").replace(/\/$/, "");
const SERVICO = process.env.SUPABASE_SERVICE_ROLE_KEY || "";
const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

const rest = (caminho: string, init: RequestInit = {}) =>
  fetch(`${URL_BASE}/rest/v1/${caminho}`, { ...init, headers: { apikey: SERVICO, Authorization: `Bearer ${SERVICO}`, Prefer: "return=representation" } });

async function ehAdmin(req: any): Promise<boolean> {
  const token = String(req.headers.authorization ?? "").replace(/^Bearer\s+/i, "");
  if (!token) return false;
  const r = await fetch(`${URL_BASE}/auth/v1/user`, { headers: { apikey: SERVICO, Authorization: `Bearer ${token}` } });
  if (!r.ok) return false;
  const { id } = await r.json();
  if (!UUID.test(String(id))) return false;
  const p = await rest(`perfis?id=eq.${id}&select=perfil`);
  return p.ok && (await p.json())[0]?.perfil === "admin";
}

export default async function handler(req: any, res: any) {
  const responde = (status: number, corpo: object) => res.status(status).setHeader("Cache-Control", "no-store").json(corpo);
  if (!URL_BASE || !SERVICO) return responde(500, { erro: "Servidor sem SUPABASE_SERVICE_ROLE_KEY configurada." });
  if (req.method !== "DELETE") return responde(405, { erro: "Método não permitido." });
  try {
    if (!(await ehAdmin(req))) return responde(403, { erro: "Apenas administradores podem apagar comunicados." });
    const id = String(req.query?.id ?? "");
    if (!UUID.test(id)) return responde(400, { erro: "Comunicado inválido." });
    const r = await rest(`comunicados?id=eq.${id}&select=numero`, { method: "DELETE" });
    if (!r.ok) return responde(502, { erro: "Não foi possível apagar o comunicado. Tente de novo." });
    // lista vazia = outro administrador já apagou: o resultado é o mesmo
    return responde(200, { ok: true });
  } catch {
    return responde(502, { erro: "Não foi possível acessar o banco. Tente de novo." });
  }
}
