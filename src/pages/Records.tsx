import { useMemo, useRef, useState } from "react";
import { ArrowDown, ArrowUp, ChevronLeft, ChevronRight, Download, Pencil, Plus, Search, Trash2, Upload, Users, X } from "lucide-react";
import { useData } from "../lib/store";
import { useAuth } from "../lib/auth";
import { aplicar, useFiltros } from "../lib/filters";
import { fmtData } from "../lib/stats";
import { parseWorkbook } from "../lib/parse";
import { parseHistorico } from "../lib/historico";
import { gerenteDe, parseEquipes } from "../lib/equipes";
import { colaboradorDe } from "../lib/colaboradores";
import { coordenadorDe, NOMES_DAS_REGRAS } from "../lib/coordenacao";
import { MESES, type Registro } from "../types";
import { Badge, Card, Empty, Toast, useTravaRolagem } from "../components/ui";
import RecordForm from "../components/RecordForm";

const PAGE = 20;

function Detail({ r, registra, onClose, onEdit, onDelete }: { r: Registro; registra: boolean; onClose: () => void; onEdit: () => void; onDelete: () => void }) {
  useTravaRolagem();
  const linhas: [string, string | undefined][] = [
    ["Data", `${fmtData(r.data)}${r.hora ? " às " + r.hora : ""}`],
    ["Turno", r.turno],
    ["Colaborador", r.colaborador],
    ["Chapa", colaboradorDe(r.colaborador)?.chapa],
    ["Função", colaboradorDe(r.colaborador)?.funcao],
    ["Prefixo", r.prefixo],
    ["Gerência", r.processo],
    ["Base", r.base],
    ["Cidade", r.cidade],
    ["Supervisor", r.supervisor],
    ["Coordenador", coordenadorDe(r)],
    ["Gerente", gerenteDe(r)],
    ["Tipo", r.tipo],
    ["Característica", r.caracteristica],
    ["Definição", r.definicao],
    ["Envolvidos", r.envolvidos],
    ["Gravidade", r.gravidade],
    ["Dias perdidos", r.diasPerdidos != null ? String(r.diasPerdidos) : undefined],
    ["Dias debitados", r.diasDebitados != null ? String(r.diasDebitados) : r.lesao === "FATAL" ? "6000 (padrão)" : undefined],
    ["Nº da CAT", r.cat],
    ["Trajeto", r.trajeto],
    ["Comunicado EQTL", r.comunicadoEqtl],
  ];
  return (
    <div className="overlay" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <aside className="drawer" role="dialog" aria-modal="true" aria-label="Detalhes do registro">
        <div className="modal-head">
          <div><Badge lesao={r.lesao} /></div>
          <button className="icon-btn" onClick={onClose} aria-label="Fechar"><X size={20} /></button>
        </div>
        <dl className="dl">
          {linhas.filter(([, v]) => v).map(([k, v]) => (<><dt key={k + "t"}>{k}</dt><dd key={k}>{v}</dd></>))}
        </dl>
        <div>
          <div className="form-sec" style={{ marginBottom: 8 }}>Descrição</div>
          <div className="desc">{r.descricao || "—"}</div>
        </div>
        {!!r.acoes?.length && (
          <div>
            <div className="form-sec" style={{ marginBottom: 8 }}>Plano de ação</div>
            <div className="steps">
              {r.acoes.map((a) => (
                <div key={a.etapa}>
                  <b>{a.etapa}</b>
                  <span>Prazo {a.prazo ? fmtData(a.prazo) : "—"} · {a.realizacao ? "realizado " + fmtData(a.realizacao) : "pendente"}</span>
                  <span className="badge" style={{ background: a.status === "ATRASADO" ? "#fbe3e5" : "#e3f3e8", color: a.status === "ATRASADO" ? "#b3202f" : "#1f7a3d" }}>{a.status ?? "—"}</span>
                </div>
              ))}
            </div>
          </div>
        )}
        {registra && (
          <div className="modal-actions" style={{ marginTop: "auto" }}>
            <button className="btn danger" onClick={onDelete}><Trash2 size={15} /> Excluir</button>
            <button className="btn primary" onClick={onEdit}><Pencil size={15} /> Editar</button>
          </div>
        )}
      </aside>
    </div>
  );
}

export default function Records() {
  const { data, addRegistro, updateRegistro, removeRegistro, replaceAll, addHistorico, setEquipes, carregando, nuvem } = useData();
  const { filtros } = useFiltros();
  const { admin, registra } = useAuth();
  const [categoria, setCategoria] = useState<Registro["categoria"]>("acidente");
  const [q, setQ] = useState("");
  const [pagina, setPagina] = useState(0);
  const [fAno, setFAno] = useState("");
  const [fGer, setFGer] = useState("");
  const [fBase, setFBase] = useState("");
  const [fMes, setFMes] = useState("");
  const [maisRecente, setMaisRecente] = useState(true);
  const [sel, setSel] = useState<Registro | null>(null);
  const [form, setForm] = useState<{ inicial?: Registro } | null>(null);
  const [toast, setToast] = useState("");
  const file = useRef<HTMLInputElement>(null);
  const fileEq = useRef<HTMLInputElement>(null);

  const daCategoria = useMemo(() => aplicar(data.registros.filter((r) => r.categoria === categoria), filtros), [data, categoria, filtros]);
  const opcoes = useMemo(() => {
    const unicos = (f: (r: Registro) => string) => [...new Set(daCategoria.map(f).filter(Boolean))];
    return { anos: unicos((r) => r.data.slice(0, 4)).sort().reverse(), meses: unicos((r) => r.data.slice(5, 7)).sort(), gerencias: unicos((r) => r.processo).sort(), bases: unicos((r) => r.base).sort() };
  }, [daCategoria]);
  const temFiltro = !!(fAno || fMes || fGer || fBase);

  const lista = useMemo(() => {
    const t = q.trim().toLowerCase();
    return daCategoria
      .filter((r) => (!fAno || r.data.startsWith(fAno)) && (!fMes || r.data.slice(5, 7) === fMes) && (!fGer || r.processo === fGer) && (!fBase || r.base === fBase))
      .filter((r) => !t || [r.colaborador, r.prefixo, r.cidade, r.tipo, r.caracteristica, r.descricao, r.supervisor].join(" ").toLowerCase().includes(t))
      .sort((a, b) => (maisRecente ? b.data.localeCompare(a.data) : a.data.localeCompare(b.data)));
  }, [daCategoria, q, fAno, fMes, fGer, fBase, maisRecente]);

  const paginas = Math.max(1, Math.ceil(lista.length / PAGE));
  const pg = Math.min(pagina, paginas - 1);
  const visiveis = lista.slice(pg * PAGE, pg * PAGE + PAGE);

  async function salvar(r: Omit<Registro, "id"> | Registro) {
    const erro = "id" in r && r.id ? await updateRegistro(r as Registro) : await addRegistro(r);
    if (erro) return setToast(erro);
    setForm(null);
    setSel(null);
    setToast("Registro salvo");
  }

  async function excluir(r: Registro) {
    if (!confirm(`Excluir o registro de ${fmtData(r.data)} (${r.colaborador})? Essa ação não pode ser desfeita.`)) return;
    const erro = await removeRegistro(r.id);
    if (erro) return setToast(erro);
    setSel(null);
    setToast("Registro excluído");
  }

  async function importar(f: File) {
    try {
      const X = await import("xlsx");
      const wb = X.read(await f.arrayBuffer(), { type: "array" });
      const antigos = parseHistorico(X, wb);
      if (antigos) {
        if (!antigos.length) return setToast("Nenhum registro encontrado na planilha");
        const nAc = antigos.filter((r) => r.categoria === "acidente").length;
        const anos = [...new Set(antigos.map((r) => r.data.slice(0, 4)))].sort().join(" e ");
        if (!confirm(`Acrescentar ${nAc} sinistros e ${antigos.length - nAc} incidentes internos de ${anos}? Nada do que já está na base será apagado.`)) return;
        setToast("Importando… aguarde");
        const erro = await addHistorico(antigos);
        return setToast(erro ?? "Histórico acrescentado");
      }
      const ds = parseWorkbook(X, wb);
      if (!ds.registros.length) return setToast("Nenhum registro encontrado na planilha (aba BASE)");
      const ac = ds.registros.filter((r) => r.categoria === "acidente").length;
      if (!confirm(`Substituir os registros de ${[...new Set(ds.registros.map((r) => r.data.slice(0, 4)))].sort().join(", ")} por ${ac} sinistros, ${ds.registros.length - ac} incidentes internos e ${ds.taxas.length} meses de taxas?`)) return;
      setToast("Importando… aguarde");
      const erro = await replaceAll(ds.taxas.length ? ds : { ...ds, taxas: data.taxas });
      setToast(erro ?? "Base importada");
    } catch {
      setToast("Não foi possível ler a planilha");
    }
  }

  async function importarEquipes(f: File) {
    try {
      const X = await import("xlsx");
      const lista = parseEquipes(X, X.read(await f.arrayBuffer(), { type: "array" }), NOMES_DAS_REGRAS);
      if (!lista.length) return setToast("Nenhuma equipe encontrada (colunas: Prefixo, Base, Gerência, Coordenador, Gerente)");
      if (!confirm(`Substituir o cadastro atual (${data.equipes.length} equipes) por ${lista.length} equipes da planilha?`)) return;
      setToast("Importando equipes… aguarde");
      const erro = await setEquipes(lista);
      setToast(erro ?? `${lista.length} equipes importadas`);
    } catch {
      setToast("Não foi possível ler a planilha de equipes");
    }
  }

  async function exportar() {
    const X = await import("xlsx");
    const linhas = lista.map((r) => ({
      DATA: fmtData(r.data), HORA: r.hora ?? "", TURNO: r.turno, COLABORADOR: r.colaborador, PREFIXO: r.prefixo,
      GERÊNCIA: r.processo, BASE: r.base, CIDADE: r.cidade, SUPERVISOR: r.supervisor, COORDENADOR: coordenadorDe(r), GERENTE: gerenteDe(r), TIPO: r.tipo,
      CARACTERÍSTICA: r.caracteristica, DEFINIÇÃO: r.definicao, DESCRIÇÃO: r.descricao, ENVOLVIDOS: r.envolvidos,
      GRAVIDADE: r.gravidade, LESÃO: r.lesao, "DIAS PERDIDOS": r.diasPerdidos ?? "", "DIAS DEBITADOS": r.diasDebitados ?? "", CAT: r.cat, TRAJETO: r.trajeto,
      // etapas do plano registradas junto do sinistro
      ...Object.fromEntries((r.acoes ?? []).flatMap((a) => [[`ETAPA ${a.etapa} PRAZO`, a.prazo ? fmtData(a.prazo) : ""], [`ETAPA ${a.etapa} REALIZAÇÃO`, a.realizacao ? fmtData(a.realizacao) : ""], [`ETAPA ${a.etapa} STATUS`, a.status ?? ""]])),
    }));
    const wb = X.utils.book_new();
    X.utils.book_append_sheet(wb, X.utils.json_to_sheet(linhas, { header: [...new Set(linhas.flatMap((l) => Object.keys(l)))] }), categoria === "acidente" ? "Sinistros" : "Incidentes");
    X.writeFile(wb, `registros-${categoria}-${new Date().toISOString().slice(0, 10)}.xlsx`);
  }

  return (
    <>
      <div className="topbar" style={{ gap: 10 }}>
        <div className="seg" role="group" aria-label="Tipo de registro">
          <button className={categoria === "acidente" ? "on" : ""} onClick={() => { setCategoria("acidente"); setPagina(0); }}>Sinistros</button>
          <button className={categoria === "incidente_interno" ? "on" : ""} onClick={() => { setCategoria("incidente_interno"); setPagina(0); }}>Incidentes internos</button>
        </div>
        <div className="search grow">
          <Search size={16} />
          <input className="input" placeholder="Buscar por colaborador, prefixo, cidade, descrição…" value={q} onChange={(e) => { setQ(e.target.value); setPagina(0); }} />
        </div>
        {admin && <button className="btn" onClick={() => file.current?.click()}><Upload size={15} /> Importar</button>}
        {admin && <button className="btn" onClick={() => fileEq.current?.click()}><Users size={15} /> Importar equipes</button>}
        <button className="btn" onClick={exportar} disabled={!lista.length}><Download size={15} /> Exportar</button>
        {registra && <button className="btn primary" onClick={() => setForm({})}><Plus size={15} /> Novo registro</button>}
        <input ref={fileEq} type="file" accept=".xlsx,.xlsm" hidden onChange={(e) => { const f = e.target.files?.[0]; if (f) importarEquipes(f); e.target.value = ""; }} />
        <input ref={file} type="file" accept=".xlsx,.xlsm" hidden onChange={(e) => { const f = e.target.files?.[0]; if (f) importar(f); e.target.value = ""; }} />
      </div>

      <div style={{ display: "flex", gap: 10, flexWrap: "wrap", alignItems: "center", margin: "12px 0" }}>
        <select className="select" style={{ width: "auto", minWidth: 150 }} value={fAno} onChange={(e) => { setFAno(e.target.value); setPagina(0); }} aria-label="Filtrar por ano">
          <option value="">Ano: todos</option>
          {opcoes.anos.map((a) => <option key={a} value={a}>{a}</option>)}
        </select>
        <select className="select" style={{ width: "auto", minWidth: 150 }} value={fMes} onChange={(e) => { setFMes(e.target.value); setPagina(0); }} aria-label="Filtrar por mês">
          <option value="">Mês: todos</option>
          {opcoes.meses.map((m) => <option key={m} value={m}>{MESES[Number(m) - 1]}</option>)}
        </select>
        <select className="select" style={{ width: "auto", minWidth: 170 }} value={fGer} onChange={(e) => { setFGer(e.target.value); setPagina(0); }} aria-label="Filtrar por gerência">
          <option value="">Gerência: todas</option>
          {opcoes.gerencias.map((g) => <option key={g} value={g}>{g}</option>)}
        </select>
        <select className="select" style={{ width: "auto", minWidth: 150 }} value={fBase} onChange={(e) => { setFBase(e.target.value); setPagina(0); }} aria-label="Filtrar por base">
          <option value="">Base: todas</option>
          {opcoes.bases.map((b) => <option key={b} value={b}>{b}</option>)}
        </select>
        {temFiltro && <button className="btn" onClick={() => { setFAno(""); setFMes(""); setFGer(""); setFBase(""); setPagina(0); }}><X size={15} /> Limpar filtros</button>}
      </div>

      <Card>
        {lista.length ? (
          <>
            <div className="table-wrap table-scroll">
              <table>
                <thead>
                  <tr><th><button type="button" onClick={() => { setMaisRecente(!maisRecente); setPagina(0); }} title={maisRecente ? "Do mais recente para o mais antigo (clique para inverter)" : "Do mais antigo para o mais recente (clique para inverter)"} style={{ all: "unset", cursor: "pointer", display: "inline-flex", alignItems: "center", gap: 4 }}>Data {maisRecente ? <ArrowDown size={13} /> : <ArrowUp size={13} />}</button></th><th>Colaborador / equipe</th><th>Gerência</th><th>Base</th><th>{categoria === "acidente" ? "Característica" : "Tipo"}</th><th>Lesão</th><th>Envolvidos</th></tr>
                </thead>
                <tbody>
                  {visiveis.map((r) => (
                    <tr key={r.id} className="click" onClick={() => setSel(r)} tabIndex={0} onKeyDown={(e) => e.key === "Enter" && setSel(r)}>
                      <td style={{ whiteSpace: "nowrap" }}>{fmtData(r.data)}</td>
                      <td className="clip" title={r.colaborador}><b>{r.colaborador}</b><br /><small style={{ color: "var(--muted)" }}>{r.prefixo}</small></td>
                      <td>{r.processo}</td>
                      <td>{r.base}</td>
                      <td className="clip" title={r.caracteristica || r.tipo}>{(categoria === "acidente" ? r.caracteristica : r.tipo) || "—"}</td>
                      <td><Badge lesao={r.lesao} /></td>
                      <td>{r.envolvidos === "TERCEIROS" ? "Terceiros" : "Próprios"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="pager">
              <span>{lista.length} registro(s) · página {pg + 1} de {paginas}</span>
              <span style={{ display: "flex", gap: 4 }}>
                <button className="icon-btn" disabled={pg === 0} onClick={() => setPagina(pg - 1)} aria-label="Página anterior"><ChevronLeft size={18} /></button>
                <button className="icon-btn" disabled={pg >= paginas - 1} onClick={() => setPagina(pg + 1)} aria-label="Próxima página"><ChevronRight size={18} /></button>
              </span>
            </div>
          </>
        ) : carregando ? (
          <div className="empty">Carregando registros…</div>
        ) : !data.registros.length ? (
          <div className="empty">{admin ? "O banco ainda está vazio. Use Importar para carregar a planilha de monitoramento (aba BASE)." : "Ainda não há registros cadastrados."}</div>
        ) : (
          <Empty />
        )}
      </Card>

      <p style={{ color: "var(--muted)", fontSize: 12, marginTop: 14 }}>
        {registra ? (
          <>
            {nuvem ? "Os registros ficam no banco de dados e aparecem em todos os aparelhos." : "Os registros ficam salvos neste navegador."} Use Exportar para guardar uma cópia{admin ? " e Importar para carregar a planilha completa" : ""}.

          </>
        ) : (
          "Você tem acesso de consulta: use os filtros e o botão Exportar para baixar os registros em Excel. Somente administradores podem cadastrar, editar ou excluir."
        )}
      </p>

      {sel && !form && <Detail r={sel} registra={registra} onClose={() => setSel(null)} onEdit={() => setForm({ inicial: sel })} onDelete={() => excluir(sel)} />}
      {registra && form && <RecordForm inicial={form.inicial} categoria={categoria} onSave={salvar} onClose={() => setForm(null)} />}
      {toast && <Toast msg={toast} onDone={() => setToast("")} />}
    </>
  );
}
