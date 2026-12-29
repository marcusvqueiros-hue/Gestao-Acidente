import { useRef, useState } from "react";
import { MessageCircle, Send } from "lucide-react";
import { useData } from "../lib/store";
import { supabase } from "../lib/supabase";
import { conferencia, consultar } from "../lib/consultas";
import { Card } from "./ui";

type Msg = { role: "user" | "assistant" | "tool"; content: string; tool_calls?: any[]; tool_call_id?: string; conferencia?: string };

const EXEMPLOS = ["Qual base teve mais sinistros este ano?", "Compare 2025 e 2026 por gerência", "Como está a TFCA em relação à meta?", "Que ações priorizar em 2027 e por quê?"];

export default function Chat() {
  const { data } = useData();
  const [conversa, setConversa] = useState<Msg[]>([]);
  const [pergunta, setPergunta] = useState("");
  const [erro, setErro] = useState("");
  const [pensando, setPensando] = useState(false);
  const fim = useRef<HTMLDivElement>(null);

  async function chamar(mensagens: Msg[]): Promise<Msg> {
    const sessao = supabase ? (await supabase.auth.getSession()).data.session : null;
    const r = await fetch("/api/chat", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${sessao?.access_token ?? ""}` },
      body: JSON.stringify({ mensagens }),
    });
    const corpo = await r.json().catch(() => null);
    if (!r.ok || !corpo?.mensagem) throw new Error(corpo?.erro ?? "O chat só funciona no sistema publicado.");
    return corpo.mensagem;
  }

  async function enviar(texto: string) {
    const q = texto.trim();
    if (!q || pensando) return;
    setErro("");
    setPergunta("");
    setPensando(true);
    const nova: Msg = { role: "user", content: q };
    setConversa((c) => [...c, nova]);
    try {
      // só as últimas trocas vão junto, para caber no limite gratuito
      const mensagens: Msg[] = [...conversa.slice(-4), nova];
      let base = "";
      for (let volta = 0; volta < 4; volta++) {
        const resposta = await chamar(mensagens);
        if (!resposta.tool_calls?.length) {
          setConversa((c) => [...c, { role: "assistant", content: resposta.content || "Não consegui responder. Reformule a pergunta.", conferencia: base }]);
          return;
        }
        mensagens.push(resposta);
        for (const t of resposta.tool_calls) {
          let resultado: unknown;
          try {
            resultado = consultar(data, t.function.name, JSON.parse(t.function.arguments || "{}"));
            if (t.function.name === "diagnostico_para_recomendacoes") base = conferencia(resultado);
          } catch {
            resultado = { erro: "argumentos inválidos" };
          }
          mensagens.push({ role: "tool", tool_call_id: t.id, content: JSON.stringify(resultado) });
        }
      }
      throw new Error("Não consegui concluir a consulta. Tente uma pergunta mais específica.");
    } catch (e) {
      setErro(e instanceof Error ? e.message : "Falha no chat.");
      setConversa((c) => c.filter((m) => m !== nova));
      setPergunta(q);
    } finally {
      setPensando(false);
      setTimeout(() => fim.current?.scrollIntoView({ block: "nearest", behavior: "smooth" }), 50);
    }
  }

  return (
    <Card className="chat">
      <h3>
        <span className="chat-titulo"><MessageCircle size={15} /> Pergunte aos dados</span>
        {conversa.length > 0 && <button type="button" className="btn" onClick={() => { setConversa([]); setErro(""); }}>Limpar conversa</button>}
      </h3>
      {conversa.length === 0 ? (
        <div className="chat-exemplos">
          {EXEMPLOS.map((e) => <button key={e} type="button" className="btn" onClick={() => enviar(e)} disabled={pensando}>{e}</button>)}
        </div>
      ) : (
        <div className="chat-msgs" aria-live="polite">
          {conversa.map((m, i) => <p key={i} className={`chat-msg ${m.role}`}>{m.content.replace(/\*\*/g, "")}{m.conferencia && <small className="chat-conf">{m.conferencia}</small>}</p>)}
          {pensando && <p className="chat-msg assistant">Consultando os dados…</p>}
          <div ref={fim} />
        </div>
      )}
      {erro && <p className="chat-erro" role="alert">{erro}</p>}
      <form className="chat-form" onSubmit={(e) => { e.preventDefault(); enviar(pergunta); }}>
        <input className="input" value={pergunta} onChange={(e) => setPergunta(e.target.value)} placeholder="Digite sua pergunta sobre os sinistros…" maxLength={500} aria-label="Pergunta" />
        <button type="submit" className="btn primary" disabled={pensando || !pergunta.trim()}><Send size={15} /> Enviar</button>
      </form>
      <small className="chat-nota">Respostas geradas por IA a partir dos totais do sistema. Confira antes de decidir. Não digite nomes ou dados pessoais.</small>
    </Card>
  );
}
