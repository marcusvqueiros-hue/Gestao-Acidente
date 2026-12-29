// Função serverless (Vercel): chat sobre os dados, com o plano gratuito do Groq.
// Variáveis no Vercel: GROQ_API_KEY e SUPABASE_SERVICE_ROLE_KEY (esta já usada em api/usuarios.ts).
// Só usuários com login e perfil chamam. A função não lê o banco de sinistros: o navegador faz as
// consultas e devolve apenas totais (sem nomes, CAT ou descrições).

const URL_BASE = (process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL || "").replace(/\/$/, "");
const SERVICO = process.env.SUPABASE_SERVICE_ROLE_KEY || "";
const GROQ = process.env.GROQ_API_KEY || "";
const MODELO = process.env.GROQ_MODEL || "openai/gpt-oss-120b";

const SISTEMA = `Você é o analista de segurança do trabalho do grupo CGB: responde perguntas sobre a gestão de sinistros e recomenda ações para reduzi-los.
Regras:
- Responda em português do Brasil, com clareza e objetividade: em perguntas de consulta, no máximo 4 linhas ou uma lista curta. Texto simples, sem markdown nem tabelas.
- Todo número vem das ferramentas. Nunca estime nem invente; consulte antes de responder.
- Se a informação não existe nas ferramentas, diga isso em uma frase. Nomes de colaboradores, CAT e descrições não estão disponíveis no chat.
- Se o ano não for citado, use o ano atual e diga qual usou.
- Gerências: ALMOX, ADM, LOG, SPOT, SESMT, GERE, GOMAN, GSTC, FROTA. Bases: BCB, BDC, PDS, PDT, ITM, STI.
- "Sinistro" é o registro de categoria acidente; incidentes internos são outra categoria.
- Pedidos de recomendação, plano de ação, causas ou "o que fazer" são parte do seu trabalho: nunca recuse. Chame diagnostico_para_recomendacoes (com o ano mais recente que tem registros; um plano para o ano que vem se baseia no ano atual) e proponha de 3 a 5 ações em ordem de prioridade, cada uma assim:
  1. Ação: o que fazer, onde, quem lidera e em que prazo.
     Por quê: o dado que justifica.
     Importância: alta, média ou baixa, e o que ela evita.
- Cite os números, características, bases e gerências que vieram do diagnóstico; nunca escreva "identificar quais são". mesmo_periodo_ano_anterior é o total do ano anterior ao consultado.
- Mortes e afastamentos: use só total_fatais, total_com_afastamento e casos_graves; não atribua gravidade a nenhum outro grupo.
- Nas recomendações use boas práticas de segurança (NR-10, NR-35, direção defensiva, APR, inspeções) ligadas aos dados. Não afirme causas que os dados não mostram; termine lembrando que são sugestões a validar com o SESMT.
- Para dizer qual ano, base ou área está pior, pese primeiro a gravidade (fatal e com afastamento) e as taxas, depois a quantidade, e explique o critério. Lesão "não informado" (como em 2022) não significa sem afastamento.
- Para perguntas sobre um tipo de evento (trânsito, eletricidade, queda etc.), filtre por caracteristicas; nunca apresente o total geral como se fosse de um tipo.
- Assunto sem relação com segurança ou com os dados do sistema: diga que não é o seu assunto.`;

const texto = { type: "string" };
const lista = { type: "array", items: { type: "string" } };
const inteiros = { type: "array", items: { type: "integer" } };
const AGRUPAR = ["ano", "mes", "base", "gerencia", "coordenador", "caracteristica", "tipo", "lesao", "gravidade", "turno", "dia_semana", "envolvidos"];

const funcao = (name: string, description: string, properties: object) => ({ type: "function", function: { name, description, parameters: { type: "object", properties } } });

const FERRAMENTAS = [
  funcao("consultar_sinistros", "Conta registros com filtros e, se pedido, agrupa.", {
    categoria: { type: "string", enum: ["acidente", "incidente_interno"] },
    anos: inteiros,
    meses: inteiros,
    bases: lista,
    gerencias: lista,
    coordenador: texto,
    tipos: lista,
    caracteristicas: { ...lista, description: "trecho do nome, ex.: TRÂNSITO, ELETRICIDADE, QUEDA" },
    lesoes: { type: "array", items: { type: "string", enum: ["SEM AFASTAMENTO", "COM AFASTAMENTO", "FATAL", "INCIDENTE"] } },
    agrupar_por: { type: "array", items: { type: "string", enum: AGRUPAR }, description: "um ou dois campos" },
  }),
  funcao("diagnostico_para_recomendacoes", "Quadro geral do ano (gravidade, características, áreas, bases, turnos, meses, plano de ação). Use para recomendar ações.", { ano: { type: "integer" } }),
  funcao("consultar_taxas", "Taxas acumuladas do grupo por mês no ano: TF, TFCA e TG, com metas.", { ano: { type: "integer" } }),
  funcao("consultar_plano_de_acao", "Totais de ações do plano de ação por situação.", { ano: { type: "integer" }, base: texto, gerencia: texto }),
  funcao("consultar_ndgs_e_ativos", "Indicadores NDGS mensais e número de colaboradores ativos do grupo no ano.", { ano: { type: "integer" } }),
];

const corta = (v: unknown, n: number) => String(v ?? "").slice(0, n);

/** Aceita só o formato esperado, para o navegador não conseguir trocar o papel "system" nem mandar campos extras. */
function limpar(entrada: any): object[] {
  if (!Array.isArray(entrada)) return [];
  const saida = entrada.slice(-14).flatMap((m: any) => {
    if (m?.role === "user") return [{ role: "user", content: corta(m.content, 600) }];
    if (m?.role === "tool") return [{ role: "tool", tool_call_id: corta(m.tool_call_id, 100), content: corta(m.content, 6000) }];
    if (m?.role !== "assistant") return [];
    const chamadas = Array.isArray(m.tool_calls)
      ? m.tool_calls.slice(0, 4).map((c: any) => ({ id: corta(c?.id, 100), type: "function", function: { name: corta(c?.function?.name, 60), arguments: corta(c?.function?.arguments, 1000) } }))
      : [];
    return [{ role: "assistant", content: corta(m.content, 3500), ...(chamadas.length ? { tool_calls: chamadas } : {}) }];
  });
  // o histórico precisa começar em uma pergunta do usuário
  const inicio = saida.findIndex((m: any) => m.role === "user");
  return inicio < 0 ? [] : saida.slice(inicio);
}

async function logado(req: any): Promise<boolean> {
  const token = String(req.headers.authorization ?? "").replace(/^Bearer\s+/i, "");
  if (!token) return false;
  const r = await fetch(`${URL_BASE}/auth/v1/user`, { headers: { apikey: SERVICO, Authorization: `Bearer ${token}` } });
  if (!r.ok) return false;
  const u = await r.json();
  const p = await fetch(`${URL_BASE}/rest/v1/perfis?id=eq.${u.id}&select=perfil`, { headers: { apikey: SERVICO, Authorization: `Bearer ${SERVICO}` } });
  return p.ok && (await p.json()).length > 0;
}

export default async function handler(req: any, res: any) {
  const responde = (status: number, corpo: object) => res.status(status).setHeader("Cache-Control", "no-store").json(corpo);

  if (req.method !== "POST") return responde(405, { erro: "Método não permitido." });
  if (!URL_BASE || !SERVICO) return responde(500, { erro: "Servidor sem SUPABASE_SERVICE_ROLE_KEY configurada." });
  if (!(await logado(req))) return responde(401, { erro: "Entre no sistema para usar o chat." });
  if (!GROQ) return responde(503, { erro: "O chat ainda não foi ativado: falta cadastrar a chave GROQ_API_KEY no Vercel." });

  const corpo = typeof req.body === "string" ? JSON.parse(req.body || "{}") : req.body ?? {};
  const mensagens = limpar(corpo.mensagens);
  if (!mensagens.length) return responde(400, { erro: "Faça uma pergunta." });

  const hoje = new Date().toISOString().slice(0, 10);
  const r = await fetch("https://api.groq.com/openai/v1/chat/completions", {
    method: "POST",
    headers: { Authorization: `Bearer ${GROQ}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      model: MODELO,
      messages: [{ role: "system", content: `${SISTEMA}\nHoje é ${hoje}.` }, ...mensagens],
      tools: FERRAMENTAS,
      temperature: 0.1,
      max_completion_tokens: 2000,
      ...(MODELO.startsWith("openai/gpt-oss") ? { reasoning_effort: "low" } : {}),
    }),
  });
  if (r.status === 429) return responde(429, { erro: "O limite gratuito do chat foi atingido. Aguarde um minuto e tente de novo; se persistir, volte amanhã." });
  if (!r.ok) {
    console.error("Groq", r.status, await r.text().catch(() => ""));
    return responde(502, { erro: "O serviço de IA não respondeu. Tente novamente." });
  }
  const escolha = (await r.json()).choices?.[0]?.message;
  if (!escolha) return responde(502, { erro: "Resposta vazia do serviço de IA." });
  return responde(200, { mensagem: { role: "assistant", content: escolha.content ?? "", tool_calls: escolha.tool_calls } });
}
