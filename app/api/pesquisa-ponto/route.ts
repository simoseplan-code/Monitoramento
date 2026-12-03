import { NextResponse, type NextRequest } from "next/server";
import type { SupabaseClient } from "@supabase/supabase-js";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { wktParaLinhasLonLat } from "@/lib/kml/base";
import { amostrarLinha } from "@/lib/tracadosAcoes";
import { distanciaAte, RAIO_MAXIMO_M, type Coord, type Geometrias } from "@/lib/pesquisaPonto";

export const runtime = "nodejs";
export const maxDuration = 60;

// Pesquisa ponto: todas as obras com traçado (linha, ponto ou polígono) a até X metros de um ponto.
// Linhas: traçado do mapa de obras (obras_tracado) e KML guardado (kml_arquivos), buscados pela caixa de coordenadas.
// Pontos e polígonos do mapa (obras_geom_extra) não têm caixa guardada: são lidos todos e ficam em memória por 10 min.

type Extra = { id_acao: string; pontos: Coord[] | null; poligonos: Coord[][] | null };
let cacheExtra: { em: number; linhas: Extra[] } | null = null;

async function lerExtras(admin: SupabaseClient): Promise<Extra[]> {
  if (cacheExtra && Date.now() - cacheExtra.em < 10 * 60_000) return cacheExtra.linhas;
  const linhas: Extra[] = [];
  for (let de = 0; ; de += 1000) {
    const { data, error } = await admin.from("obras_geom_extra").select("id_acao, pontos, poligonos").order("id_acao").range(de, de + 999);
    if (error) throw new Error(error.message);
    linhas.push(...((data ?? []) as Extra[]));
    if (!data || data.length < 1000) break;
  }
  cacheExtra = { em: Date.now(), linhas };
  return linhas;
}

async function lerNaCaixa(admin: SupabaseClient, tabela: "obras_tracado" | "kml_arquivos", c: { oeste: number; leste: number; sul: number; norte: number }) {
  const saida: { id_acao: string; wkt: string }[] = [];
  for (let de = 0; ; de += 500) {
    let q = admin.from(tabela).select("id_acao, wkt").not("wkt", "is", null).lte("min_lon", c.leste).gte("max_lon", c.oeste).lte("min_lat", c.norte).gte("max_lat", c.sul);
    if (tabela === "kml_arquivos") q = q.eq("situacao", "baixado");
    const { data, error } = await q.order("id_acao").range(de, de + 499);
    if (error) throw new Error(error.message);
    saida.push(...((data ?? []) as { id_acao: string; wkt: string }[]));
    if (!data || data.length < 500) break;
  }
  return saida;
}

const dentroDaCaixa = (p: Coord, c: { oeste: number; leste: number; sul: number; norte: number }) => p[0] >= c.oeste && p[0] <= c.leste && p[1] >= c.sul && p[1] <= c.norte;

export async function POST(request: NextRequest) {
  try {
    const supabase = await createClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();
    if (!user) return NextResponse.json({ error: "Não autenticado." }, { status: 401 });
    const { data: perfil } = await supabase.from("profiles").select("is_admin, status").eq("id", user.id).single();
    if (!perfil?.is_admin || perfil.status !== "aprovado") return NextResponse.json({ error: "Sem permissão." }, { status: 403 });

    const corpo = (await request.json().catch(() => null)) as { lat?: unknown; lon?: unknown; raio?: unknown } | null;
    const lat = Number(corpo?.lat);
    const lon = Number(corpo?.lon);
    const raio = Math.round(Number(corpo?.raio));
    if (!Number.isFinite(lat) || !Number.isFinite(lon) || Math.abs(lat) > 90 || Math.abs(lon) > 180) return NextResponse.json({ error: "Ponto inválido." }, { status: 400 });
    if (!Number.isFinite(raio) || raio < 1 || raio > RAIO_MAXIMO_M) return NextResponse.json({ error: `O raio vai de 1 a ${RAIO_MAXIMO_M.toLocaleString("pt-BR")} metros.` }, { status: 400 });

    // Caixa do círculo, com uma pequena folga.
    const dLat = (raio * 1.05) / 110_540;
    const dLon = (raio * 1.05) / (111_320 * Math.cos((lat * Math.PI) / 180));
    const caixa = { oeste: lon - dLon, leste: lon + dLon, sul: lat - dLat, norte: lat + dLat };

    const admin = createAdminClient();
    const [doMapa, doKml, extras] = await Promise.all([lerNaCaixa(admin, "obras_tracado", caixa), lerNaCaixa(admin, "kml_arquivos", caixa), lerExtras(admin)]);

    // Junta tudo o que cada ação tem de geometria perto do ponto.
    type Acum = Geometrias & { origens: Set<string> };
    const porAcao = new Map<string, Acum>();
    const pegar = (id: string) => {
      let a = porAcao.get(id);
      if (!a) porAcao.set(id, (a = { linhas: [], pontos: [], poligonos: [], origens: new Set() }));
      return a;
    };
    for (const r of doMapa) {
      const a = pegar(r.id_acao);
      a.linhas.push(...wktParaLinhasLonLat(r.wkt));
      a.origens.add("Mapa de obras");
    }
    for (const r of doKml) {
      const a = pegar(r.id_acao);
      a.linhas.push(...wktParaLinhasLonLat(r.wkt));
      a.origens.add("KML do SIMO");
    }
    for (const e of extras) {
      const pts = (e.pontos ?? []).filter((p) => dentroDaCaixa(p, caixa));
      const pols = (e.poligonos ?? []).filter((pol) => {
        const xs = pol.map((p) => p[0]);
        const ys = pol.map((p) => p[1]);
        return Math.min(...xs) <= caixa.leste && Math.max(...xs) >= caixa.oeste && Math.min(...ys) <= caixa.norte && Math.max(...ys) >= caixa.sul;
      });
      if (pts.length === 0 && pols.length === 0) continue;
      const a = pegar(e.id_acao);
      a.pontos.push(...pts);
      a.poligonos.push(...pols);
      a.origens.add("Mapa de obras");
    }

    const achados: { id: string; distancia: number; origens: string[]; geo: Geometrias }[] = [];
    for (const [id, g] of porAcao) {
      const d = distanciaAte(lat, lon, g);
      if (d <= raio) {
        // Para o mapa da tela: linhas reduzidas (no máximo 400 pontos cada), sem perder a forma.
        achados.push({ id, distancia: Math.round(d * 10) / 10, origens: Array.from(g.origens), geo: { linhas: g.linhas.slice(0, 50).map((l) => amostrarLinha(l, 400)), pontos: g.pontos.slice(0, 50), poligonos: g.poligonos.slice(0, 20) } });
      }
    }
    achados.sort((a, b) => a.distancia - b.distancia);
    // A resposta tem limite de tamanho: o desenho vai só para as 300 obras mais próximas (a lista mostra todas).
    for (const a of achados.slice(300)) a.geo = { linhas: [], pontos: [], poligonos: [] };

    // Dados da ação (base sincronizada com o SIMO).
    const infos = new Map<string, Record<string, unknown>>();
    const ids = achados.map((a) => a.id);
    for (let i = 0; i < ids.length; i += 200) {
      const { data } = await admin.from("obras").select("id_acao, nome_acao, orgao, status, estagio_atual, tipologia, percentual_execucao").in("id_acao", ids.slice(i, i + 200));
      for (const o of data ?? []) infos.set(o.id_acao as string, o);
    }

    const obras = achados.map((a) => {
      const o = infos.get(a.id);
      return {
        ...a,
        nome: (o?.nome_acao as string | null) ?? null,
        orgao: (o?.orgao as string | null) ?? null,
        status: (o?.status as string | null) ?? null,
        estagio: (o?.estagio_atual as string | null) ?? null,
        tipologia: (o?.tipologia as string | null) ?? null,
        percentual: o?.percentual_execucao == null ? null : Number(o.percentual_execucao),
        noSimo: !!o,
      };
    });
    return NextResponse.json({ obras }, { headers: { "Cache-Control": "no-store" } });
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    console.error("pesquisa-ponto:", msg);
    return NextResponse.json({ error: `Não consegui pesquisar: ${msg}` }, { status: 500 });
  }
}
