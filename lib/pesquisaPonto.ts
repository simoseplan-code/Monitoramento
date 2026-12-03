// Pesquisa ponto: distância (em metros) de um ponto até o traçado de cada obra.
// Projeção local simples (equirretangular) em volta do ponto pesquisado: para raios de até alguns km o erro é desprezível.

export type Coord = [number, number]; // [lon, lat]

export const RAIO_PADRAO_M = 50;
export const RAIO_MAXIMO_M = 5000;

/** Converte [lon, lat] em metros (x, y) em relação ao ponto de origem. */
export function projetor(lat0: number, lon0: number) {
  const kx = 111_320 * Math.cos((lat0 * Math.PI) / 180);
  const ky = 110_540;
  return (c: Coord): [number, number] => [(c[0] - lon0) * kx, (c[1] - lat0) * ky];
}

/** Distância da origem (0, 0) até o segmento AB, em metros. */
function distSegmento(a: [number, number], b: [number, number]): number {
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const l2 = dx * dx + dy * dy;
  let t = l2 === 0 ? 0 : -(a[0] * dx + a[1] * dy) / l2;
  t = Math.max(0, Math.min(1, t));
  return Math.hypot(a[0] + t * dx, a[1] + t * dy);
}

function dentroDoAnel(anel: [number, number][]): boolean {
  let dentro = false;
  for (let i = 0, j = anel.length - 1; i < anel.length; j = i++) {
    const [xi, yi] = anel[i];
    const [xj, yj] = anel[j];
    if (yi > 0 !== yj > 0 && 0 < ((xj - xi) * (0 - yi)) / (yj - yi) + xi) dentro = !dentro;
  }
  return dentro;
}

export type Geometrias = { linhas: Coord[][]; pontos: Coord[]; poligonos: Coord[][] };

/** Menor distância (m) do ponto até a geometria; 0 se o ponto está dentro de um polígono. */
export function distanciaAte(lat0: number, lon0: number, g: Geometrias): number {
  const p = projetor(lat0, lon0);
  let menor = Infinity;
  for (const linha of g.linhas) {
    const xy = linha.map(p);
    if (xy.length === 1) menor = Math.min(menor, Math.hypot(xy[0][0], xy[0][1]));
    for (let i = 1; i < xy.length; i++) menor = Math.min(menor, distSegmento(xy[i - 1], xy[i]));
  }
  for (const pt of g.pontos) {
    const [x, y] = p(pt);
    menor = Math.min(menor, Math.hypot(x, y));
  }
  for (const pol of g.poligonos) {
    const xy = pol.map(p);
    if (xy.length >= 3 && dentroDoAnel(xy)) return 0;
    for (let i = 1; i < xy.length; i++) menor = Math.min(menor, distSegmento(xy[i - 1], xy[i]));
    if (xy.length >= 3) menor = Math.min(menor, distSegmento(xy[xy.length - 1], xy[0]));
  }
  return menor;
}

/** Lê "lat, lon" (ou "lat lon") digitado; aceita vírgula ou ponto decimal quando separado por espaço/ponto-e-vírgula. */
export function lerCoordenadas(texto: string): { lat: number; lon: number } | null {
  const t = texto.trim();
  let m = t.match(/^(-?\d{1,2}(?:\.\d+)?)\s*[,;\s]\s*(-?\d{1,3}(?:\.\d+)?)$/);
  if (!m) {
    const m2 = t.match(/^(-?\d{1,2}(?:,\d+)?)\s*[;\s]\s*(-?\d{1,3}(?:,\d+)?)$/);
    if (m2) m = [m2[0], m2[1].replace(",", "."), m2[2].replace(",", ".")] as unknown as RegExpMatchArray;
  }
  if (!m) return null;
  const lat = Number(m[1]);
  const lon = Number(m[2]);
  if (!Number.isFinite(lat) || !Number.isFinite(lon) || Math.abs(lat) > 90 || Math.abs(lon) > 180) return null;
  return { lat, lon };
}

/** Endereços de link do Google Maps que o servidor pode abrir (os curtos redirecionam para o longo). */
export function ehLinkGoogleMaps(texto: string): boolean {
  try {
    const u = new URL(texto.trim());
    return /^(https?:)$/.test(u.protocol) && hostGoogleMapsPermitido(u.hostname) && (u.hostname.endsWith("goo.gl") || u.pathname.startsWith("/maps") || u.hostname.startsWith("maps."));
  } catch {
    return false;
  }
}

export function hostGoogleMapsPermitido(host: string): boolean {
  return /^(maps\.app\.goo\.gl|goo\.gl|(www\.|maps\.)?google\.com(\.br)?|consent\.google\.com)$/i.test(host);
}

/**
 * Coordenada de um link longo do Google Maps. Vale, nesta ordem: o alfinete do lugar (!3d LAT !4d LON),
 * "q=" / "query=" / "ll=" com lat,lon, e por último o centro da tela (@LAT,LON).
 */
export function coordsDoLinkGoogle(link: string): { lat: number; lon: number; nome: string | null } | null {
  let t = link;
  try {
    t = decodeURIComponent(link);
  } catch {
    /* fica como veio */
  }
  const ok = (a: string, b: string) => {
    const lat = Number(a);
    const lon = Number(b);
    return Number.isFinite(lat) && Number.isFinite(lon) && Math.abs(lat) <= 90 && Math.abs(lon) <= 180 ? { lat, lon } : null;
  };
  const nomeMatch = t.match(/\/maps\/place\/([^/@?]+)/);
  const nome = nomeMatch ? nomeMatch[1].replace(/\+/g, " ").trim() || null : null;
  const pinos = [...t.matchAll(/!3d(-?\d+(?:\.\d+)?)!4d(-?\d+(?:\.\d+)?)/g)];
  if (pinos.length) {
    const c = ok(pinos[pinos.length - 1][1], pinos[pinos.length - 1][2]);
    if (c) return { ...c, nome };
  }
  const q = t.match(/[?&](?:q|query|ll|destination|center)=(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)/);
  if (q) {
    const c = ok(q[1], q[2]);
    if (c) return { ...c, nome };
  }
  const centro = t.match(/@(-?\d+(?:\.\d+)?),(-?\d+(?:\.\d+)?)/);
  if (centro) {
    const c = ok(centro[1], centro[2]);
    if (c) return { ...c, nome };
  }
  return null;
}
