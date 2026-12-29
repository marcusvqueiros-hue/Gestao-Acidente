import { useEffect, useMemo, useState } from "react";
import { ChevronLeft, ChevronRight, ExternalLink, FileDown, Search, Trash2, X } from "lucide-react";
import { contar, fmtData } from "../lib/stats";
import { useAuth } from "../lib/auth";
import { apagarComunicado, fmtEnvio, numeroDe, useComunicados, type Comunicado } from "../lib/comunicados";
import { Card, Empty, Rank, Toast, useTravaRolagem } from "../components/ui";

const PAGE = 20;
const FORMULARIO = "https://comunicado-de-sinistros.vercel.app";
const COR: Record<string, string> = { Leve: "#2e9e4f", Moderado: "#c98a3d", Grave: "#d63a4a", Fatal: "#8b7f93" };

const Gravidade = ({ g }: { g: string }) => <span className="badge" style={{ background: (COR[g] ?? "#8b979b") + "2b", color: COR[g] }}>{g}</span>;

/** Gera o PDF sob demanda: a biblioteca só é carregada no primeiro uso. */
function BotaoPdf({ c, aoFalhar, principal }: { c: Comunicado; aoFalhar: (m: string) => void; principal?: boolean }) {
  const [gerando, setGerando] = useState(false);
  return (
    <button
      className={principal ? "btn primary" : "btn"}
      disabled={gerando}
      aria-label={`Baixar PDF do comunicado ${numeroDe(c)}`}
      onKeyDown={(e) => e.stopPropagation()}
      onClick={async (e) => {
        e.stopPropagation();
        setGerando(true);
        try {
          await (await import("../lib/comunicadoPdf")).baixarPdf(c);
        } catch {
          aoFalhar("Não foi possível gerar o PDF. Tente de novo.");
        } finally {
          setGerando(false);
        }
      }}
    >
      <FileDown size={15} /> {gerando ? "Gerando…" : principal ? "Baixar PDF" : "PDF"}
    </button>
  );
}

function Detalhe({ c, onClose, aoFalhar, aoApagar, apagando }: { c: Comunicado; onClose: () => void; aoFalhar: (m: string) => void; aoApagar?: () => void; apagando: boolean }) {
  useTravaRolagem();
  useEffect(() => {
    const esc = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", esc);
    return () => window.removeEventListener("keydown", esc);
  }, [onClose]);
  const linhas: [string, string | null][] = [
    ["Responsável", c.responsavel_nome],
    ["Cargo", c.responsavel_cargo],
    ["Enviado em", fmtEnvio(c.criado_em)],
    ["Empresa", c.empresa],
    ["Tipo", c.tipo],
    ["Local", c.local],
    ["Data e hora", `${fmtData(c.data)} às ${c.hora}`],
    ["Colaborador", c.colaborador_nome],
    ["Chapa", c.colaborador_chapa],
    ["Função", c.colaborador_cargo],
    ["Setor", c.setor],
    ["Equipe", c.equipe],
    ["Base", c.base],
    ["Atividade", c.atividade],
    ["Lesão", c.lesao],
    ["Afastamento", c.afastamento ? "Sim" : "Não"],
  ];
  return (
    <div className="overlay" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <aside className="drawer" role="dialog" aria-modal="true" aria-label={`Comunicado ${numeroDe(c)}`}>
        <div className="modal-head">
          <h2 style={{ display: "flex", gap: 10, alignItems: "center" }}>Comunicado {numeroDe(c)} <Gravidade g={c.gravidade} /></h2>
          <button className="icon-btn" onClick={onClose} aria-label="Fechar" autoFocus><X size={20} /></button>
        </div>
        <dl className="dl">
          {linhas.filter(([, v]) => v).flatMap(([k, v]) => [<dt key={k + "t"}>{k}</dt>, <dd key={k}>{v}</dd>])}
        </dl>
        <div>
          <div className="form-sec" style={{ marginBottom: 8 }}>Descrição do acidente</div>
          <div className="desc" style={{ overflowWrap: "anywhere" }}>{c.descricao}</div>
        </div>
        <div className="modal-actions" style={{ marginTop: "auto" }}>
          {aoApagar && <button className="btn danger" disabled={apagando} onClick={aoApagar}><Trash2 size={15} /> {apagando ? "Apagando…" : "Apagar"}</button>}
          <BotaoPdf c={c} aoFalhar={aoFalhar} principal />
        </div>
      </aside>
    </div>
  );
}

const VAZIO = { de: "", ate: "", tipo: "", gravidade: "", setor: "", base: "", afastamento: "", comunicador: "" };
type Filtros = typeof VAZIO;

const passa = (c: Comunicado, f: Filtros) =>
  (!f.de || c.data >= f.de) && (!f.ate || c.data <= f.ate) && (!f.tipo || c.tipo === f.tipo) && (!f.gravidade || c.gravidade === f.gravidade) &&
  (!f.setor || c.setor === f.setor) && (!f.base || c.base === f.base) && (!f.afastamento || (c.afastamento ? "Sim" : "Não") === f.afastamento) &&
  (!f.comunicador || c.responsavel_nome === f.comunicador);

const semAcento = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();

export default function Comunicados() {
  const { lista, carregando, erro, recarregar } = useComunicados();
  const { admin } = useAuth();
  const [apagando, setApagando] = useState("");
  const [f, setF] = useState<Filtros>(VAZIO);
  const [q, setQ] = useState("");
  const [pagina, setPagina] = useState(0);
  const [sel, setSel] = useState<Comunicado | null>(null);
  const [toast, setToast] = useState("");

  async function apagar(c: Comunicado) {
    if (!confirm(`Apagar o comunicado ${numeroDe(c)} (${c.colaborador_nome})? Essa ação não pode ser desfeita.`)) return;
    setApagando(c.id);
    const falha = await apagarComunicado(c.id);
    if (!falha) {
      setSel(null);
      await recarregar();
    }
    setApagando("");
    setToast(falha ?? "Comunicado apagado");
  }

  const mudar = (m: Partial<Filtros>) => {
    setF((a) => ({ ...a, ...m }));
    setPagina(0);
  };
  const opcoes = useMemo(() => {
    const unicos = (k: "tipo" | "gravidade" | "setor" | "base" | "responsavel_nome") => [...new Set(lista.map((c) => c[k]).filter(Boolean))].sort((a, b) => a.localeCompare(b));
    return { tipo: unicos("tipo"), gravidade: unicos("gravidade"), setor: unicos("setor"), base: unicos("base"), comunicador: unicos("responsavel_nome") };
  }, [lista]);

  // o ranking ignora o próprio filtro de comunicador, para continuar comparando todos
  const semComunicador = useMemo(() => {
    const t = semAcento(q.trim());
    return lista.filter((c) => passa(c, { ...f, comunicador: "" }) && (!t || semAcento([numeroDe(c), c.responsavel_nome, c.colaborador_nome, c.equipe, c.local, c.atividade, c.lesao, c.descricao].join(" ")).includes(t)));
  }, [lista, f, q]);
  const filtrados = useMemo(() => semComunicador.filter((c) => !f.comunicador || c.responsavel_nome === f.comunicador), [semComunicador, f.comunicador]);
  const ranking = useMemo(() => contar(semComunicador, (c) => c.responsavel_nome), [semComunicador]);

  const paginas = Math.max(1, Math.ceil(filtrados.length / PAGE));
  const pg = Math.min(pagina, paginas - 1);
  const temFiltro = !!q || Object.values(f).some(Boolean);
  const seletor = (k: "tipo" | "gravidade" | "setor" | "base" | "comunicador", rotulo: string, todos: string) => (
    <select className="select" style={{ width: "auto", maxWidth: 260 }} value={f[k]} onChange={(e) => mudar({ [k]: e.target.value })} aria-label={`Filtrar por ${rotulo.toLowerCase()}`}>
      <option value="">{rotulo}: {todos}</option>
      {opcoes[k].map((o) => <option key={o}>{o}</option>)}
    </select>
  );
  const kpis: [string, number][] = [
    ["Comunicados", filtrados.length],
    ["Com afastamento", filtrados.filter((c) => c.afastamento).length],
    ["Graves ou fatais", filtrados.filter((c) => c.gravidade === "Grave" || c.gravidade === "Fatal").length],
    ["Comunicadores", new Set(filtrados.map((c) => c.responsavel_nome)).size],
  ];

  return (
    <>
      {erro && (
        <div className="note" role="alert" style={{ justifyContent: "space-between", alignItems: "center" }}>
          <span>Não foi possível carregar os comunicados: {erro}</span>
          <button className="btn" onClick={recarregar}>Tentar de novo</button>
        </div>
      )}
      <div className="topbar" style={{ gap: 10 }}>
        <div className="search grow">
          <Search size={16} />
          <input className="input" placeholder="Buscar por número, nome, equipe, local, descrição…" aria-label="Buscar comunicados" value={q} onChange={(e) => { setQ(e.target.value); setPagina(0); }} />
        </div>
        <a className="btn" href={FORMULARIO} target="_blank" rel="noreferrer" style={{ textDecoration: "none", color: "inherit" }}><ExternalLink size={15} /> Novo comunicado</a>
      </div>
      <div style={{ display: "flex", gap: 10, flexWrap: "wrap", alignItems: "center", marginBottom: 16 }}>
        <label className="hint-inline">De <input type="date" className="input" style={{ width: "auto" }} value={f.de} max={f.ate || undefined} onChange={(e) => mudar({ de: e.target.value })} /></label>
        <label className="hint-inline">até <input type="date" className="input" style={{ width: "auto" }} value={f.ate} min={f.de || undefined} onChange={(e) => mudar({ ate: e.target.value })} /></label>
        {seletor("tipo", "Tipo", "todos")}
        {seletor("gravidade", "Gravidade", "todas")}
        {seletor("setor", "Setor", "todos")}
        {seletor("base", "Base", "todas")}
        {seletor("comunicador", "Comunicador", "todos")}
        <select className="select" style={{ width: "auto" }} value={f.afastamento} onChange={(e) => mudar({ afastamento: e.target.value })} aria-label="Filtrar por afastamento">
          <option value="">Afastamento: todos</option>
          <option>Sim</option>
          <option>Não</option>
        </select>
        {temFiltro && <button className="btn" onClick={() => { setF(VAZIO); setQ(""); setPagina(0); }}><X size={15} /> Limpar filtros</button>}
      </div>

      <div className="grid">
        <div className="grid s6">
          {kpis.map(([nome, n]) => <Card key={nome} className="kpi s6"><span>{nome}</span><b>{n}</b></Card>)}
        </div>
        <Card title="Por comunicador" extra="clique para filtrar" className="s6">
          <Rank data={ranking} selected={f.comunicador ? [f.comunicador] : []} onPick={(n) => mudar({ comunicador: f.comunicador === n ? "" : n })} />
        </Card>
        <Card title="Comunicados recebidos" className="s12">
          {filtrados.length ? (
            <>
              <div className="table-wrap">
                <table>
                  <thead><tr><th>Número</th><th>Data</th><th>Colaborador / equipe</th><th>Tipo</th><th>Gravidade</th><th>Comunicado por</th><th>{admin ? "Ações" : "PDF"}</th></tr></thead>
                  <tbody>
                    {filtrados.slice(pg * PAGE, pg * PAGE + PAGE).map((c) => (
                      <tr key={c.id} className="click" tabIndex={0} onClick={() => setSel(c)} onKeyDown={(e) => e.key === "Enter" && setSel(c)}>
                        <td style={{ whiteSpace: "nowrap" }}>{numeroDe(c)}</td>
                        <td style={{ whiteSpace: "nowrap" }}>{fmtData(c.data)}<br /><small style={{ color: "var(--muted)" }}>{c.hora}</small></td>
                        <td className="clip" title={c.colaborador_nome}><b>{c.colaborador_nome}</b><br /><small style={{ color: "var(--muted)" }}>{c.equipe} · {c.setor}</small></td>
                        <td>{c.tipo}</td>
                        <td><Gravidade g={c.gravidade} /></td>
                        <td className="clip" title={c.responsavel_nome}>{c.responsavel_nome}</td>
                        <td>
                          <div style={{ display: "flex", gap: 6 }}>
                            <BotaoPdf c={c} aoFalhar={setToast} />
                            {admin && (
                              <button className="btn danger" disabled={apagando === c.id} title="Apagar" aria-label={`Apagar comunicado ${numeroDe(c)}`} onKeyDown={(e) => e.stopPropagation()} onClick={(e) => { e.stopPropagation(); apagar(c); }}>
                                <Trash2 size={15} />
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <div className="pager">
                <span>{filtrados.length} comunicado(s) · página {pg + 1} de {paginas}</span>
                <span style={{ display: "flex", gap: 4 }}>
                  <button className="icon-btn" disabled={pg === 0} onClick={() => setPagina(pg - 1)} aria-label="Página anterior"><ChevronLeft size={18} /></button>
                  <button className="icon-btn" disabled={pg >= paginas - 1} onClick={() => setPagina(pg + 1)} aria-label="Próxima página"><ChevronRight size={18} /></button>
                </span>
              </div>
            </>
          ) : carregando ? (
            <div className="empty">Carregando comunicados…</div>
          ) : lista.length ? (
            <Empty />
          ) : (
            <div className="empty">{erro ? "Lista indisponível no momento." : "Nenhum comunicado recebido ainda. Eles aparecem aqui assim que são enviados pelo formulário."}</div>
          )}
        </Card>
      </div>

      {sel && <Detalhe c={sel} onClose={() => setSel(null)} aoFalhar={setToast} aoApagar={admin ? () => apagar(sel) : undefined} apagando={apagando === sel.id} />}
      {toast && <Toast msg={toast} onDone={() => setToast("")} />}
    </>
  );
}
