import { NextResponse, type NextRequest } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { coordsDoLinkGoogle, ehLinkGoogleMaps, hostGoogleMapsPermitido } from "@/lib/pesquisaPonto";

export const runtime = "nodejs";
export const maxDuration = 30;

// Endereço -> coordenadas, pelo OpenStreetMap (Nominatim). Prioriza o Piauí, mas aceita qualquer lugar do Brasil.
// O serviço é gratuito e pede no máximo 1 consulta por segundo: a tela só consulta quando a pessoa clica em Buscar.
const NOMINATIM = "https://nominatim.openstreetmap.org/search";
const CAIXA_PIAUI = "-46.0,-2.7,-40.3,-11.0"; // oeste, norte, leste, sul

type Resultado = { lat: string; lon: string; display_name: string; type?: string; class?: string };

export async function GET(request: NextRequest) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "Não autenticado." }, { status: 401 });
  const { data: perfil } = await supabase.from("profiles").select("is_admin, status").eq("id", user.id).single();
  if (!perfil?.is_admin || perfil.status !== "aprovado") return NextResponse.json({ error: "Sem permissão." }, { status: 403 });

  const bruto = (request.nextUrl.searchParams.get("q") ?? "").trim();

  // Link do Google Maps (curto ou longo): segue os redirecionamentos, só dentro do Google, e lê a coordenada do endereço final.
  if (ehLinkGoogleMaps(bruto)) {
    try {
      const lugar = await lugarDoLinkGoogle(bruto.slice(0, 2000));
      if (!lugar) return NextResponse.json({ error: "Não achei a coordenada nesse link do Google Maps. No Maps, toque no lugar, use Compartilhar > Copiar link, ou copie a coordenada." }, { status: 422 });
      return NextResponse.json({ lugares: [lugar] }, { headers: { "Cache-Control": "no-store" } });
    } catch {
      return NextResponse.json({ error: "Não consegui abrir esse link do Google Maps. Tente de novo ou copie a coordenada." }, { status: 502 });
    }
  }

  const q = bruto.slice(0, 200);
  if (q.length < 3) return NextResponse.json({ error: "Digite um endereço." }, { status: 400 });

  const url = new URL(NOMINATIM);
  url.searchParams.set("q", q);
  url.searchParams.set("format", "jsonv2");
  url.searchParams.set("countrycodes", "br");
  url.searchParams.set("viewbox", CAIXA_PIAUI);
  url.searchParams.set("limit", "6");
  url.searchParams.set("accept-language", "pt-BR");

  try {
    const resp = await fetch(url, {
      headers: { "User-Agent": "MonitoramentoObras/1.0 (pesquisa de obras por endereco)" },
      signal: AbortSignal.timeout(15_000),
      cache: "no-store",
    });
    if (!resp.ok) return NextResponse.json({ error: `O serviço de endereços respondeu ${resp.status}. Tente de novo em alguns segundos.` }, { status: 502 });
    const dados = (await resp.json()) as Resultado[];
    const lugares = dados
      .map((r) => ({ lat: Number(r.lat), lon: Number(r.lon), nome: r.display_name }))
      .filter((r) => Number.isFinite(r.lat) && Number.isFinite(r.lon));
    return NextResponse.json({ lugares }, { headers: { "Cache-Control": "no-store" } });
  } catch {
    return NextResponse.json({ error: "O serviço de endereços não respondeu. Tente de novo." }, { status: 502 });
  }
}

async function lugarDoLinkGoogle(link: string): Promise<{ lat: number; lon: number; nome: string } | null> {
  let atual = link;
  for (let salto = 0; salto < 6; salto++) {
    const direto = coordsDoLinkGoogle(atual);
    if (direto) return { lat: direto.lat, lon: direto.lon, nome: direto.nome ? `Google Maps: ${direto.nome}` : "Ponto do link do Google Maps" };
    const u = new URL(atual);
    if (!hostGoogleMapsPermitido(u.hostname)) return null;
    const resp = await fetch(u, { redirect: "manual", headers: { "User-Agent": "Mozilla/5.0 (MonitoramentoObras)" }, signal: AbortSignal.timeout(10_000), cache: "no-store" });
    const destino = resp.headers.get("location");
    if (resp.status >= 300 && resp.status < 400 && destino) {
      atual = new URL(destino, u).toString();
      continue;
    }
    // Sem redirecionamento: às vezes a coordenada só aparece no corpo da página.
    const corpo = (await resp.text()).slice(0, 500_000);
    const c = coordsDoLinkGoogle(corpo);
    return c ? { lat: c.lat, lon: c.lon, nome: c.nome ? `Google Maps: ${c.nome}` : "Ponto do link do Google Maps" } : null;
  }
  return null;
}
