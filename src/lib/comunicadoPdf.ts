import { jsPDF } from "jspdf";
import { fmtEnvio, numeroDe, type Comunicado } from "./comunicados";

const MARGEM = 18;
const LARGURA = 210 - MARGEM * 2;
const FIM = 297 - 20;
const data = (d: string) => d.split("-").reverse().join("/");
/** A fonte do PDF só tem caracteres latinos: troca os tipográficos comuns e retira os demais (ex.: emoji). */
const limpa = (s: string) => s.replace(/[“”]/g, '"').replace(/[‘’]/g, "'").replace(/[–—]/g, "-").replace(/…/g, "...").replace(/•/g, "-").replace(/\t/g, " ").replace(/\r/g, "").replace(/[^\n\x20-\x7e\xa0-\xff]/g, "");

/** Monta o PDF do comunicado em A4. `logo` é a imagem em data URL (opcional). */
export function montarPdf(c: Comunicado, logo?: string) {
  const doc = new jsPDF({ unit: "mm", format: "a4" });
  doc.setProperties({ title: `Comunicado de sinistro ${numeroDe(c)}` });
  let y = MARGEM;

  const espaco = (altura: number) => {
    if (y + altura <= FIM) return;
    doc.addPage();
    y = MARGEM;
  };

  if (logo) {
    const { width, height } = doc.getImageProperties(logo);
    doc.addImage(logo, "PNG", MARGEM, y, (13 * width) / height, 13);
  }
  doc.setFont("helvetica", "bold").setFontSize(16).setTextColor(29, 26, 31);
  doc.text("Comunicado de Sinistro", 210 - MARGEM, y + 5.5, { align: "right" });
  doc.setFont("helvetica", "normal").setFontSize(10).setTextColor(100, 94, 106);
  doc.text(`Nº ${numeroDe(c)}  ·  enviado em ${fmtEnvio(c.criado_em)}`, 210 - MARGEM, y + 11.5, { align: "right" });
  y += 18;
  doc.setDrawColor(140, 28, 61).setLineWidth(0.7).line(MARGEM, y, 210 - MARGEM, y);
  y += 4;

  const secao = (titulo: string) => {
    espaco(20);
    y += 6;
    doc.setFont("helvetica", "bold").setFontSize(11.5).setTextColor(140, 28, 61);
    doc.text(titulo, MARGEM, y);
    y += 3;
  };

  const linha = (rotulo: string, valor: string) => {
    doc.setFont("helvetica", "normal").setFontSize(10);
    const partes = doc.splitTextToSize(limpa(valor) || "-", LARGURA - 58) as string[];
    const altura = partes.length * 4.8 + 3.4;
    espaco(altura);
    doc.setTextColor(100, 94, 106).text(rotulo, MARGEM, y + 4.6);
    doc.setTextColor(29, 26, 31).text(partes, MARGEM + 58, y + 4.6, { lineHeightFactor: 1.36 });
    y += altura;
    doc.setDrawColor(228, 223, 232).setLineWidth(0.2).line(MARGEM, y, 210 - MARGEM, y);
  };

  secao("Responsável pela comunicação");
  linha("Nome", c.responsavel_nome);
  linha("Cargo", c.responsavel_cargo);

  secao("Ocorrência");
  linha("Empresa", c.empresa);
  linha("Tipo", c.tipo);
  linha("Gravidade", c.gravidade);
  linha("Local", c.local);
  linha("Data", data(c.data));
  linha("Hora", c.hora);

  secao("Colaborador");
  linha("Nome do colaborador", c.colaborador_nome);
  linha("Setor", c.setor);
  linha("Equipe", c.equipe);
  linha("Tipo de atividade", c.atividade);
  linha("Tipo e local da lesão", c.lesao);
  linha("Houve afastamento?", c.afastamento ? "Sim" : "Não");

  secao("Descrição do acidente");
  y += 3;
  doc.setFont("helvetica", "normal").setFontSize(10).setTextColor(29, 26, 31);
  for (const l of doc.splitTextToSize(limpa(c.descricao), LARGURA) as string[]) {
    espaco(5.2);
    doc.text(l, MARGEM, y + 2);
    y += 5.2;
  }

  const paginas = doc.getNumberOfPages();
  for (let p = 1; p <= paginas; p++) {
    doc.setPage(p).setFont("helvetica", "normal").setFontSize(8.5).setTextColor(100, 94, 106);
    doc.text(`CGB  ·  Comunicado nº ${numeroDe(c)}`, MARGEM, 287);
    doc.text(`Página ${p} de ${paginas}`, 210 - MARGEM, 287, { align: "right" });
  }
  return doc;
}

async function lerLogo(): Promise<string | undefined> {
  try {
    const r = await fetch("/logo-cgb-claro.png");
    if (!r.ok) return undefined;
    const b = await r.blob();
    return await new Promise((ok, falha) => {
      const f = new FileReader();
      f.onload = () => ok(f.result as string);
      f.onerror = () => falha(f.error);
      f.readAsDataURL(b);
    });
  } catch {
    return undefined; // sem o logo, o documento continua válido
  }
}

export async function baixarPdf(c: Comunicado) {
  montarPdf(c, await lerLogo()).save(`comunicado-${numeroDe(c).replace("/", "-")}.pdf`);
}
