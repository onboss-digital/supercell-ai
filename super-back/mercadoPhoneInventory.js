const DEFAULT_BASE_URL = 'https://platform.mercadophone.tech';
const CACHE_TTL_MS = 30 * 1000;

const inventoryCache = new Map();

function getConfig(overrides = {}) {
  const baseUrl = (overrides.baseUrl || process.env.MERCADOPHONE_PLATFORM_URL || DEFAULT_BASE_URL)
    .trim()
    .replace(/\/+$/, '');
  const apiKey = (overrides.apiKey || process.env.MERCADOPHONE_PLATFORM_API_KEY || '').trim();
  const unitId = overrides.unitId || process.env.MERCADOPHONE_UNIT_ID || null;
  return { baseUrl, apiKey, unitId };
}

export function isMercadoPhoneConfigured() {
  const { apiKey } = getConfig();
  return Boolean(apiKey);
}

function buildHeaders(apiKey, unitId) {
  const headers = {
    'X-API-Key': apiKey,
    'Accept': 'application/json'
  };
  if (unitId !== null && unitId !== undefined && String(unitId).trim() !== '') {
    headers['X-Unit-Id'] = String(unitId).trim();
  }
  return headers;
}

export async function listMercadoPhoneStores(overrides = {}) {
  const { baseUrl, apiKey } = getConfig(overrides);
  if (!apiKey) {
    throw new Error('MERCADOPHONE_PLATFORM_API_KEY nao configurada no .env');
  }

  const res = await fetch(`${baseUrl}/api/v1/stores`, {
    headers: buildHeaders(apiKey)
  });

  if (!res.ok) {
    const errText = await res.text().catch(() => '');
    throw new Error(`Erro ao listar lojas Mercado Phone (${res.status}): ${errText || res.statusText}`);
  }

  return res.json();
}

/**
 * Remove campos sensiveis (IMEI, IMEI2, serial, custo, fornecedor, descricao bruta)
 * antes de qualquer dado chegar ao modelo de IA ou ao cliente final.
 */
export function sanitizeInventoryItem(item) {
  const modelo = (item.aparelhoDescricao || item.nome || 'Aparelho').trim();
  const cor = item.corDescricao ? String(item.corDescricao).trim() : null;
  const armazenamento = item.gbDescricao ? String(item.gbDescricao).trim() : null;
  const ram = item.ram ? `${String(item.ram).trim()}GB RAM` : null;
  const estado = item.estadoProdutoDescricao ? String(item.estadoProdutoDescricao).trim() : null;
  const tipo = item.tipoProdutoDescricao ? String(item.tipoProdutoDescricao).trim() : null;

  const tituloParts = [modelo, armazenamento, cor, estado].filter(Boolean);

  return {
    id: item.id,
    titulo: tituloParts.join(' - '),
    modelo,
    cor,
    armazenamento,
    ram,
    estado,
    tipo,
    disponibilidade: item.disponibilidade || 'Disponível para venda',
    quantidade: Number(item.quantidade ?? 0),
    saudeBateria: item.saudeBateria ?? null,
    garantiaDias: item.dataGarantia ?? null,
    valorVenda: item.valorVenda ?? null,
    valorVenda2: item.valorVenda2 ?? null,
    valorVenda3: item.valorVenda3 ?? null,
    valorPrazo: item.valorPrazo ?? null,
    parcelas: item.parcelas ?? null,
    observacaoCatalogo: item.observacaoCatalogo ?? null
  };
}

export async function fetchMercadoPhoneInventory({ unitId, forceRefresh = false, includeFiles = false } = {}) {
  const cfg = getConfig({ unitId });
  if (!cfg.apiKey) {
    throw new Error('MERCADOPHONE_PLATFORM_API_KEY nao configurada no .env');
  }

  const cacheKey = `${cfg.unitId || 'default'}:${includeFiles ? 'files' : 'nofiles'}`;
  const cached = inventoryCache.get(cacheKey);
  if (!forceRefresh && cached && (Date.now() - cached.fetchedAt) < CACHE_TTL_MS) {
    return cached.items;
  }

  const allItems = [];
  let page = 1;
  const limit = 300;
  let totalExpected = Infinity;

  while (allItems.length < totalExpected && page <= 10) {
    const params = new URLSearchParams({
      page: String(page),
      limit: String(limit)
    });
    if (includeFiles) params.set('include_files', 'true');

    const res = await fetch(`${cfg.baseUrl}/api/v1/inventory?${params.toString()}`, {
      headers: buildHeaders(cfg.apiKey, cfg.unitId)
    });

    if (!res.ok) {
      const errText = await res.text().catch(() => '');
      throw new Error(`Erro ao consultar estoque Mercado Phone (${res.status}): ${errText || res.statusText}`);
    }

    const data = await res.json();
    const pageItems = Array.isArray(data.items) ? data.items : [];
    totalExpected = typeof data.total === 'number' ? data.total : pageItems.length;

    for (const item of pageItems) {
      if (item.excluido) continue;
      if (Number(item.quantidade ?? 0) <= 0) continue;
      allItems.push(sanitizeInventoryItem(item));
    }

    if (pageItems.length < limit) break;
    page += 1;
  }

  inventoryCache.set(cacheKey, { fetchedAt: Date.now(), items: allItems });
  return allItems;
}

function normalizeText(value) {
  return String(value || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();
}

export async function searchMercadoPhoneInventory({
  query = '',
  cor = '',
  armazenamento = '',
  estado = '',
  tipo = '',
  maxPrice = null,
  unitId = null,
  limit = 15
} = {}) {
  const items = await fetchMercadoPhoneInventory({ unitId });

  const queryTokens = normalizeText(query)
    .split(/\s+/)
    .filter(t => t.length > 0 && !['gb', 'de', 'com', 'para', 'um', 'uma', 'tem', 'voce', 'voces'].includes(t));

  const corNorm = normalizeText(cor);
  const armNorm = normalizeText(armazenamento).replace(/\s+/g, '');
  const estadoNorm = normalizeText(estado);
  const tipoNorm = normalizeText(tipo);

  const matches = items.filter(item => {
    const searchable = normalizeText(
      `${item.modelo} ${item.cor || ''} ${item.armazenamento || ''} ${item.ram || ''} ${item.estado || ''} ${item.tipo || ''} ${item.observacaoCatalogo || ''}`
    );

    if (queryTokens.length > 0) {
      const allMatch = queryTokens.every(token => searchable.includes(token));
      if (!allMatch) return false;
    }

    if (corNorm && !normalizeText(item.cor).includes(corNorm)) return false;
    if (armNorm && !normalizeText(item.armazenamento).replace(/\s+/g, '').includes(armNorm)) return false;
    if (estadoNorm && !normalizeText(item.estado).includes(estadoNorm)) return false;
    if (tipoNorm && !normalizeText(item.tipo).includes(tipoNorm)) return false;

    if (maxPrice !== null && maxPrice !== undefined && Number(maxPrice) > 0) {
      const price = Number(item.valorVenda || 0);
      if (price > 0 && price > Number(maxPrice)) return false;
    }

    return true;
  });

  // Agrupa modelos disponiveis para ajudar a IA a sugerir alternativas quando nao ha match exato
  const modelMap = new Map();
  for (const item of items) {
    const key = `${item.modelo}|${item.armazenamento || ''}|${item.estado || ''}`;
    const existing = modelMap.get(key) || {
      modelo: item.modelo,
      armazenamento: item.armazenamento,
      estado: item.estado,
      cores: new Set(),
      quantidadeTotal: 0,
      menorPreco: null
    };
    if (item.cor) existing.cores.add(item.cor);
    existing.quantidadeTotal += item.quantidade;
    if (item.valorVenda !== null && (existing.menorPreco === null || item.valorVenda < existing.menorPreco)) {
      existing.menorPreco = item.valorVenda;
    }
    modelMap.set(key, existing);
  }

  const catalogSummary = Array.from(modelMap.values()).map(entry => ({
    modelo: entry.modelo,
    armazenamento: entry.armazenamento,
    estado: entry.estado,
    cores: Array.from(entry.cores),
    quantidadeTotal: entry.quantidadeTotal,
    menorPreco: entry.menorPreco
  }));

  return {
    totalInStock: items.length,
    totalMatches: matches.length,
    items: matches.slice(0, limit),
    catalogSummary: matches.length === 0 ? catalogSummary.slice(0, 20) : undefined
  };
}
