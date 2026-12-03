"use client";

import "leaflet/dist/leaflet.css";
import { useEffect, useRef, useState } from "react";
import { Download, Loader2, MapPin, Search } from "lucide-react";
import type { Circle, FeatureGroup, Map as MapaLeaflet, Marker } from "leaflet";
import { IdAcaoLink } from "@/components/IdAcaoLink";
import { lerCoordenadas, RAIO_MAXIMO_M, RAIO_PADRAO_M, type Geometrias } from "@/lib/pesquisaPonto";

type Lugar = { lat: number; lon: number; nome: string };
type Obra = {
  id: string;
  distancia: number;
  origens: string[];
  geo: Geometrias;
  nome: string | null;
  orgao: string | null;
  status: string | null;
  estagio: string | null;
  tipologia: string | null;
  percentual: number | null;
  noSimo: boolean;
};

const CENTRO_PIAUI: [number, number] = [-5.09, -42.8]; // Teresina
const COR = "#2563eb";
const COR_DESTAQUE = "#dc2626";
const fmtM = (m: number) => (m < 1 ? "dentro / encostado" : `${m.toLocaleString("pt-BR", { maximumFractionDigits: m < 10 ? 1 : 0 })} m`);

export function PesquisaPonto() {
  const [texto, setTexto] = useState("");
  const [raioTxt, setRaioTxt] = useState(String(RAIO_PADRAO_M));
  const [lugares, setLugares] = useState<Lugar[]>([]);
  const [ponto, setPonto] = useState<Lugar | null>(null);
  const [obras, setObras] = useState<Obra[] | null>(null);
  const [buscandoEndereco, setBuscandoEndereco] = useState(false);
  const [pesquisando, setPesquisando] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const [destaque, setDestaque] = useState<string | null>(null);

  const divRef = useRef<HTMLDivElement>(null);
  const mapaRef = useRef<MapaLeaflet | null>(null);
  const LRef = useRef<typeof import("leaflet") | null>(null);
  const marcadorRef = useRef<Marker | null>(null);
  const circuloRef = useRef<Circle | null>(null);
  const camadaRef = useRef<FeatureGroup | null>(null);
  const camadasObra = useRef(new Map<string, FeatureGroup>());
  // O clique no mapa usa sempre o raio atual (sem recriar o mapa).
  const pesquisarRef = useRef<(p: Lugar) => void>(() => undefined);

  const raio = Math.round(Number(raioTxt.replace(",", ".")));
  const raioValido = Number.isFinite(raio) && raio >= 1 && raio <= RAIO_MAXIMO_M;

  // Mapa (uma vez).
  useEffect(() => {
    let cancelado = false;
    (async () => {
      const L = await import("leaflet");
      if (cancelado || !divRef.current || mapaRef.current) return;
      LRef.current = L;
      const mapa = L.map(divRef.current, { zoomControl: true }).setView(CENTRO_PIAUI, 12);
      L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", { maxZoom: 19, attribution: "&copy; OpenStreetMap" }).addTo(mapa);
      camadaRef.current = L.featureGroup().addTo(mapa);
      mapa.on("click", (e) => pesquisarRef.current({ lat: e.latlng.lat, lon: e.latlng.lng, nome: "Ponto clicado no mapa" }));
      mapaRef.current = mapa;
    })();
    return () => {
      cancelado = true;
      mapaRef.current?.remove();
      mapaRef.current = null;
    };
  }, []);

  async function pesquisar(p: Lugar) {
    if (!raioValido) {
      setErro(`O raio vai de 1 a ${RAIO_MAXIMO_M.toLocaleString("pt-BR")} metros.`);
      return;
    }
    setPonto(p);
    setLugares([]);
    setErro(null);
    setPesquisando(true);
    desenharPonto(p, raio);
    try {
      const resp = await fetch("/api/pesquisa-ponto", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ lat: p.lat, lon: p.lon, raio }) });
      const dados = (await resp.json().catch(() => ({}))) as { obras?: Obra[]; error?: string };
      if (!resp.ok || !dados.obras) throw new Error(dados.error ?? "Falha na pesquisa.");
      setObras(dados.obras);
      desenharObras(dados.obras, p, raio);
    } catch (e) {
      setErro(e instanceof Error ? e.message : "Falha na pesquisa.");
      setObras(null);
    } finally {
      setPesquisando(false);
    }
  }
  pesquisarRef.current = pesquisar;

  function desenharPonto(p: Lugar, r: number) {
    const L = LRef.current;
    const mapa = mapaRef.current;
    if (!L || !mapa) return;
    marcadorRef.current?.remove();
    circuloRef.current?.remove();
    const marcador = L.circleMarker([p.lat, p.lon], { radius: 7, color: "#111827", weight: 2, fillColor: "#facc15", fillOpacity: 1 }).bindTooltip(p.nome);
    marcadorRef.current = marcador as unknown as Marker;
    marcador.addTo(mapa);
    circuloRef.current = L.circle([p.lat, p.lon], { radius: r, color: "#111827", weight: 1.5, dashArray: "5 5", fillOpacity: 0.06 }).addTo(mapa);
    mapa.fitBounds(circuloRef.current.getBounds(), { padding: [30, 30], maxZoom: 19 });
  }

  function desenharObras(lista: Obra[], p: Lugar, r: number) {
    const L = LRef.current;
    const mapa = mapaRef.current;
    const grupo = camadaRef.current;
    if (!L || !mapa || !grupo) return;
    grupo.clearLayers();
    camadasObra.current.clear();
    for (const o of lista) {
      const camada = L.featureGroup();
      const estilo = { color: COR, weight: 4, opacity: 0.8 };
      const rotulo = `ID ${o.id} · ${fmtM(o.distancia)}${o.nome ? ` · ${o.nome.slice(0, 80)}` : ""}`;
      for (const l of o.geo.linhas) L.polyline(l.map(([x, y]) => [y, x] as [number, number]), estilo).addTo(camada);
      for (const pol of o.geo.poligonos) L.polygon(pol.map(([x, y]) => [y, x] as [number, number]), { ...estilo, weight: 2, fillOpacity: 0.15 }).addTo(camada);
      for (const pt of o.geo.pontos) L.circleMarker([pt[1], pt[0]], { radius: 6, color: COR, weight: 2, fillOpacity: 0.6 }).addTo(camada);
      camada.bindTooltip(rotulo, { sticky: true });
      camada.on("mouseover", () => setDestaque(o.id));
      camada.on("mouseout", () => setDestaque(null));
      camada.addTo(grupo);
      camadasObra.current.set(o.id, camada);
    }
    // O ponto fica por cima dos traçados.
    (marcadorRef.current as unknown as { bringToFront?: () => void } | null)?.bringToFront?.();
    void p;
    void r;
  }

  // Destaque na tabela -> mapa.
  useEffect(() => {
    for (const [id, camada] of camadasObra.current) {
      const ativo = id === destaque;
      camada.setStyle({ color: ativo ? COR_DESTAQUE : COR, weight: ativo ? 6 : 4 } as never);
      if (ativo) camada.bringToFront();
    }
  }, [destaque]);

  async function buscarEndereco() {
    const t = texto.trim();
    if (!t) return;
    const coord = lerCoordenadas(t);
    if (coord) {
      pesquisar({ ...coord, nome: `Coordenada ${coord.lat}, ${coord.lon}` });
      return;
    }
    setErro(null);
    setLugares([]);
    setBuscandoEndereco(true);
    try {
      const resp = await fetch(`/api/pesquisa-ponto/endereco?q=${encodeURIComponent(t)}`);
      const dados = (await resp.json().catch(() => ({}))) as { lugares?: Lugar[]; error?: string };
      if (!resp.ok || !dados.lugares) throw new Error(dados.error ?? "Falha ao procurar o endereço.");
      if (dados.lugares.length === 0) setErro("Endereço não encontrado. Tente com cidade (ex.: Rua X, 100, Bairro, Teresina) ou clique no mapa.");
      else if (dados.lugares.length === 1) pesquisar(dados.lugares[0]);
      else setLugares(dados.lugares);
    } catch (e) {
      setErro(e instanceof Error ? e.message : "Falha ao procurar o endereço.");
    } finally {
      setBuscandoEndereco(false);
    }
  }

  function baixarLista() {
    if (!obras || !ponto) return;
    const esc = (v: unknown) => `"${String(v ?? "").replace(/"/g, '""')}"`;
    const linhas = [
      [`Ponto: ${ponto.nome} (${ponto.lat.toFixed(6)}, ${ponto.lon.toFixed(6)}) · raio ${raio} m`],
      ["ID", "Nome da ação", "Órgão", "Status", "Estágio", "Tipologia", "% execução", "Distância (m)", "Origem do traçado"],
      ...obras.map((o) => [o.id, o.nome, o.orgao, o.status, o.estagio, o.tipologia, o.percentual == null ? "" : `${Math.round(o.percentual * 100)}%`, String(o.distancia).replace(".", ","), o.origens.join(" + ")]),
    ];
    const csv = "﻿" + linhas.map((l) => l.map(esc).join(";")).join("\r\n");
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
    a.download = `obras-no-raio-${raio}m-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(a.href);
  }

  return (
    <div className="space-y-4">
      <div className="rounded-xl border border-black/5 bg-surface p-4 shadow-card">
        <div className="flex flex-wrap items-end gap-3">
          <label className="min-w-[260px] flex-1 text-xs text-ink-muted">
            Endereço, coordenada (lat, lon) ou link do Google Maps
            <input
              value={texto}
              onChange={(e) => setTexto(e.target.value)}
              onKeyDown={(e) => e.key === "Enter" && buscarEndereco()}
              placeholder="Ex.: Av. Frei Serafim, 2000, Teresina  ·  -5.0892, -42.8016  ·  https://maps.app.goo.gl/..."
              className="mt-1 w-full rounded-lg border border-black/10 bg-plane px-3 py-2 text-sm text-ink-primary outline-none focus:border-series-1"
            />
          </label>
          <label className="w-32 text-xs text-ink-muted">
            Raio (metros)
            <input
              value={raioTxt}
              onChange={(e) => setRaioTxt(e.target.value.replace(/[^\d]/g, ""))}
              onKeyDown={(e) => e.key === "Enter" && (ponto ? pesquisar(ponto) : buscarEndereco())}
              inputMode="numeric"
              className={`mt-1 w-full rounded-lg border bg-plane px-3 py-2 text-sm text-ink-primary outline-none focus:border-series-1 ${raioValido ? "border-black/10" : "border-status-critical"}`}
            />
          </label>
          <button onClick={buscarEndereco} disabled={buscandoEndereco || pesquisando || !texto.trim()} className="inline-flex items-center gap-1.5 rounded-full bg-series-1 px-4 py-2 text-xs font-medium text-white disabled:opacity-40">
            {buscandoEndereco ? <Loader2 size={14} className="animate-spin" /> : <Search size={14} />} Buscar
          </button>
          {ponto && (
            <button onClick={() => pesquisar(ponto)} disabled={pesquisando || !raioValido} className="rounded-full border border-black/10 px-3 py-2 text-xs font-medium text-ink-secondary hover:bg-plane disabled:opacity-40">
              Refazer com {raioValido ? `${raio} m` : "o raio"}
            </button>
          )}
        </div>
        <p className="mt-2 text-[11px] text-ink-muted">Dica: clique em qualquer lugar do mapa para pesquisar aquele ponto. Raio de 1 a {RAIO_MAXIMO_M.toLocaleString("pt-BR")} m.</p>

        {lugares.length > 0 && (
          <div className="mt-3 rounded-lg border border-black/10">
            <p className="border-b border-black/5 px-3 py-2 text-xs font-medium text-ink-secondary">Encontrei mais de um lugar. Escolha:</p>
            {lugares.map((l, i) => (
              <button key={i} onClick={() => pesquisar(l)} className="flex w-full items-start gap-2 px-3 py-2 text-left text-xs text-ink-primary hover:bg-plane">
                <MapPin size={13} className="mt-px shrink-0 text-series-1" /> {l.nome}
              </button>
            ))}
          </div>
        )}
        {erro && <p className="mt-3 rounded-lg bg-status-critical/10 px-3 py-2 text-xs text-status-critical">{erro}</p>}
      </div>

      <div className="overflow-hidden rounded-xl border border-black/5 bg-surface shadow-card">
        <div ref={divRef} className="h-[460px] w-full" />
      </div>

      {ponto && (
        <div className="rounded-xl border border-black/5 bg-surface shadow-card">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-black/5 px-4 py-3">
            <div>
              <p className="text-sm font-semibold text-ink-primary">
                {pesquisando ? "Pesquisando..." : `${(obras?.length ?? 0).toLocaleString("pt-BR")} obra(s) a até ${raio} m`}
              </p>
              <p className="text-[11px] text-ink-muted">
                {ponto.nome} · {ponto.lat.toFixed(6)}, {ponto.lon.toFixed(6)}
              </p>
            </div>
            {obras && obras.length > 0 && (
              <button onClick={baixarLista} className="inline-flex items-center gap-1.5 rounded-full border border-black/10 px-3 py-2 text-xs font-medium text-ink-secondary hover:bg-plane">
                <Download size={13} /> Baixar lista (Excel)
              </button>
            )}
          </div>
          {obras && obras.length > 0 ? (
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead className="text-left text-ink-muted">
                  <tr>
                    <th className="px-3 py-2.5">ID</th>
                    <th className="px-3 py-2.5">Nome da ação</th>
                    <th className="px-3 py-2.5">Órgão</th>
                    <th className="px-3 py-2.5">Status</th>
                    <th className="px-3 py-2.5">Tipologia</th>
                    <th className="whitespace-nowrap px-3 py-2.5 text-right">Distância</th>
                    <th className="px-3 py-2.5">Traçado</th>
                  </tr>
                </thead>
                <tbody>
                  {obras.map((o) => (
                    <tr
                      key={o.id}
                      onMouseEnter={() => setDestaque(o.id)}
                      onMouseLeave={() => setDestaque(null)}
                      onClick={() => {
                        const c = camadasObra.current.get(o.id);
                        if (c && mapaRef.current && c.getLayers().length) mapaRef.current.fitBounds(c.getBounds(), { padding: [40, 40], maxZoom: 19 });
                      }}
                      className={`cursor-pointer border-t border-black/5 ${destaque === o.id ? "bg-status-critical/5" : ""}`}
                    >
                      <td className="whitespace-nowrap px-3 py-2.5">
                        <IdAcaoLink id={o.id} />
                      </td>
                      <td className="px-3 py-2.5 text-ink-primary">{o.nome ?? <span className="text-ink-muted">(não está no relatório do SIMO)</span>}</td>
                      <td className="px-3 py-2.5 text-ink-secondary">{o.orgao ?? "-"}</td>
                      <td className="px-3 py-2.5 text-ink-secondary">
                        {o.status ?? "-"}
                        {o.percentual != null && <span className="text-ink-muted"> ({Math.round(o.percentual * 100)}%)</span>}
                      </td>
                      <td className="px-3 py-2.5 text-ink-secondary">{o.tipologia ?? "-"}</td>
                      <td className="tabular whitespace-nowrap px-3 py-2.5 text-right font-medium text-ink-primary">{fmtM(o.distancia)}</td>
                      <td className="px-3 py-2.5 text-ink-muted">{o.origens.join(" + ")}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            !pesquisando && <p className="px-4 py-8 text-center text-xs text-ink-muted">Nenhuma obra com traçado a até {raio} m deste ponto. Aumente o raio e clique em &quot;Refazer&quot;.</p>
          )}
        </div>
      )}
    </div>
  );
}
