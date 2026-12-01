import { NextResponse, type NextRequest } from "next/server";
import { gunzipSync, gzipSync } from "node:zlib";
import { createClient } from "@/lib/supabase/server";
import { acessoDoUsuario, idsHidricos } from "@/lib/acesso";
import { createAdminClient } from "@/lib/supabase/admin";
import { carregarTracadosBrutos, type Coord, type TracadoBruto } from "@/lib/tracadosAcoes";

export const runtime = "nodejs";
export const maxDuration = 60;

// Um KML por ação, para o ZIP "KMLs individuais" (a tela monta o ZIP no navegador, em lotes).
// Vale o arquivo ORIGINAL do SIMO (KML ou KMZ, como foi baixado); quem não tem, mas está no mapa de obras,
// ganha um KML gerado a partir do traçado do mapa (linhas completas, sem simplificar).
const LOTE = 80;
// A resposta da hospedagem tem limite (uns 4 MB): o que passar fica para a próxima chamada.
const TETO_RESPOSTA = 3_200_000;

const xml = (s: string) => s.replace(/[<>&"']/g, (c) => ({ "<": "&lt;", ">": "&gt;", "&": "&amp;", '"': "&quot;", "'": "&apos;" })[c] as string).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, "");
const coords = (pts: Coord[]) => pts.map((p) => `${p[0]},${p[1]},0`).join(" ");

type Obra = { id_acao: string; nome_acao: string | null; orgao: string | null; status: string | null; tipologia: string | null };

function kmlDoMapa(id: string, t: TracadoBruto, o: Obra | undefined): string | null {
  const geoms: string[] = [];
  for (const l of t.linhas) if (l.length >= 2) geoms.push(`<LineString><tessellate>1</tessellate><coordinates>${coords(l)}</coordinates></LineString>`);
  for (const p of t.poligonos) {
    if (p.length < 3) continue;
    const fechado = p[0][0] === p[p.length - 1][0] && p[0][1] === p[p.length - 1][1] ? p : [...p, p[0]];
    geoms.push(`<Polygon><tessellate>1</tessellate><outerBoundaryIs><LinearRing><coordinates>${coords(fechado)}</coordinates></LinearRing></outerBoundaryIs></Polygon>`);
  }
  for (const p of t.pontos) geoms.push(`<Point><coordinates>${p[0]},${p[1]},0</coordinates></Point>`);
  if (geoms.length === 0) return null;
  const nome = `${id} - ${o?.nome_acao ?? ""}`.trim();
  const descricao = [
    ["ID da ação", id],
    ["Órgão", o?.orgao],
    ["Status", o?.status],
    ["Tipologia", o?.tipologia],
    ["Origem do traçado", "Mapa de obras (a ação não tem KML do SIMO guardado)"],
  ]
    .filter(([, v]) => v)
    .map(([k, v]) => `<b>${xml(String(k))}:</b> ${xml(String(v))}`)
    .join("<br/>");
  return (
    `<?xml version="1.0" encoding="UTF-8"?><kml xmlns="http://www.opengis.net/kml/2.2"><Document><name>${xml(nome)}</name>` +
    `<Style id="a"><LineStyle><color>ff0000ff</color><width>3</width></LineStyle><PolyStyle><color>550000ff</color></PolyStyle></Style>` +
    `<Placemark><name>${xml(nome)}</name><description><![CDATA[${descricao.replace(/]]>/g, "")}]]></description><styleUrl>#a</styleUrl>` +
    `${geoms.length > 1 ? `<MultiGeometry>${geoms.join("")}</MultiGeometry>` : geoms[0]}</Placemark></Document></kml>`
  );
}

export async function POST(request: NextRequest) {
  try {
    const supabase = await createClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();
    if (!user) return NextResponse.json({ error: "Não autenticado." }, { status: 401 });
    const acesso = await acessoDoUsuario(supabase, user.id);
    if (!acesso.liberado) return NextResponse.json({ error: "Sem permissão." }, { status: 403 });

    const corpo = (await request.json().catch(() => null)) as { ids?: unknown } | null;
    let ids = Array.isArray(corpo?.ids) ? Array.from(new Set(corpo.ids.map(String).filter((s) => /^\d{1,12}$/.test(s)))) : [];
    if (ids.length === 0) return NextResponse.json({ error: "Nenhuma ação pedida." }, { status: 400 });
    if (ids.length > LOTE) return NextResponse.json({ error: `Peça no máximo ${LOTE} ações por vez.` }, { status: 413 });
    const admin = createAdminClient();
    if (!acesso.supervisor) ids = await idsHidricos(admin, ids);
    if (ids.length === 0) return NextResponse.json({ arquivos: [], sem: [], restantes: [] });

    const [{ data: guardados, error: erroKml }, { data: obras, error: erroObras }] = await Promise.all([
      admin.from("kml_arquivos").select("id_acao, kml_gzip_b64").eq("situacao", "baixado").in("id_acao", ids),
      admin.from("obras").select("id_acao, nome_acao, orgao, status, tipologia").in("id_acao", ids),
    ]);
    if (erroKml) throw new Error(erroKml.message);
    if (erroObras) throw new Error(erroObras.message);
    const original = new Map((guardados ?? []).filter((g) => g.kml_gzip_b64).map((g) => [g.id_acao as string, g.kml_gzip_b64 as string]));
    const obraDe = new Map(((obras ?? []) as Obra[]).map((o) => [o.id_acao, o]));
    const semOriginal = ids.filter((id) => !original.has(id));
    const doMapa = semOriginal.length ? await carregarTracadosBrutos(admin, semOriginal) : new Map<string, TracadoBruto>();

    type Arquivo = { id: string; nome: string; ext: "kml" | "kmz"; origem: "simo" | "mapa"; gz: string };
    const arquivos: Arquivo[] = [];
    const sem: string[] = [];
    const restantes: string[] = [];
    let tamanho = 0;
    for (const id of ids) {
      const nome = obraDe.get(id)?.nome_acao ?? "";
      let a: Arquivo | null = null;
      const gz = original.get(id);
      if (gz) {
        // O arquivo guardado já está comprimido: vai como está (a tela descomprime). Só olha o começo para saber se é KMZ.
        const bruto = gunzipSync(Buffer.from(gz, "base64"));
        const ehKmz = bruto.length > 3 && bruto[0] === 0x50 && bruto[1] === 0x4b;
        a = { id, nome, ext: ehKmz ? "kmz" : "kml", origem: "simo", gz };
      } else {
        const t = doMapa.get(id);
        const texto = t ? kmlDoMapa(id, t, obraDe.get(id)) : null;
        if (texto) a = { id, nome, ext: "kml", origem: "mapa", gz: gzipSync(Buffer.from(texto, "utf8")).toString("base64") };
      }
      if (!a) {
        sem.push(id);
        continue;
      }
      if (arquivos.length > 0 && tamanho + a.gz.length > TETO_RESPOSTA) {
        restantes.push(id);
        continue;
      }
      tamanho += a.gz.length;
      arquivos.push(a);
    }
    return NextResponse.json({ arquivos, sem, restantes }, { headers: { "Cache-Control": "no-store" } });
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    console.error("territorios kml-individual:", msg);
    return NextResponse.json({ error: `Não foi possível gerar os KML: ${msg}` }, { status: 500 });
  }
}
