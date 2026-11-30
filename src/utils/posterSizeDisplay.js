/**
 * Utilidad pura (Capa 1 utils) para extraer y formatear diseños, tamaños,
 * dimensiones y miniaturas de ítems de venta para Seguimiento y vistas POS.
 */

const CANONICAL_SIZE_DISPLAY = {
  mini: { sizeLabel: 'Mini', dimensionsHint: '14×21 cm' },
  pequeno: { sizeLabel: 'Pequeño', dimensionsHint: '21×27 cm' },
  'pequeño': { sizeLabel: 'Pequeño', dimensionsHint: '21×27 cm' },
  portada: { sizeLabel: 'Portada de Álbum', dimensionsHint: '30×30 cm' },
  portada_album: { sizeLabel: 'Portada de Álbum', dimensionsHint: '30×30 cm' },
  'portada album': { sizeLabel: 'Portada de Álbum', dimensionsHint: '30×30 cm' },
  'portada álbum': { sizeLabel: 'Portada de Álbum', dimensionsHint: '30×30 cm' },
  'portada de album': { sizeLabel: 'Portada de Álbum', dimensionsHint: '30×30 cm' },
  'portada de álbum': { sizeLabel: 'Portada de Álbum', dimensionsHint: '30×30 cm' },
  mediano: { sizeLabel: 'Mediano', dimensionsHint: '30×45 cm' },
  grande: { sizeLabel: 'Grande', dimensionsHint: '45×60 cm' },
  gigante: { sizeLabel: 'Gigante', dimensionsHint: '60×100 cm' },
};

const PRICE_TO_SIZE_FALLBACK = {
  25: CANONICAL_SIZE_DISPLAY.mini,
  35: CANONICAL_SIZE_DISPLAY['pequeño'],
  55: CANONICAL_SIZE_DISPLAY['portada de álbum'],
  65: CANONICAL_SIZE_DISPLAY.mediano,
  125: CANONICAL_SIZE_DISPLAY.grande,
  210: CANONICAL_SIZE_DISPLAY.gigante,
};

const MATERIAL_LABELS = {
  MDF_5_5MM: 'MDF 5.5mm',
  PVC_5MM: 'PVC 5mm',
  VINILO_SOLO: 'Vinilo Solo',
};

function sanitizeTitle(text) {
  return String(text || '')
    .replace(/\bundefined\b/gi, '')
    .replace(/\s{2,}/g, ' ')
    .trim();
}

export function formatPosterMaterial(material) {
  const key = String(material || '').trim().toUpperCase();
  if (!key) return null;
  return MATERIAL_LABELS[key] || String(material).trim();
}

export function extractPosterSizeInfo(item = {}) {
  const rawDescription = sanitizeTitle(item?.description || item?.product?.name || '');
  const customDims = String(item?.customDimensions || '').trim();

  const trailingStdRe = /\(\s*(Mini|Peque[ñn]o|Portada(?:\s+de)?\s+[AÁaá]lbum|Portada_Album|Portada|Mediano|Grande|Gigante)\s*\)\s*$/i;
  const trailingMatch = rawDescription.match(trailingStdRe);
  if (trailingMatch) {
    const key = trailingMatch[1].trim().toLowerCase().replace(/\s+/g, ' ');
    const mapped = CANONICAL_SIZE_DISPLAY[key] || { sizeLabel: trailingMatch[1].trim(), dimensionsHint: null };
    const cleanTitle = sanitizeTitle(rawDescription.slice(0, trailingMatch.index)) || rawDescription;
    return { sizeLabel: mapped.sizeLabel, dimensionsHint: mapped.dimensionsHint, displayTitle: cleanTitle };
  }

  const inlineStdRe = /\(\s*(Mini|Peque[ñn]o|Portada(?:\s+de)?\s+[AÁaá]lbum|Portada_Album|Mediano|Grande|Gigante)\s*\)/i;
  const inlineMatch = rawDescription.match(inlineStdRe);
  if (inlineMatch) {
    const key = inlineMatch[1].trim().toLowerCase().replace(/\s+/g, ' ');
    const mapped = CANONICAL_SIZE_DISPLAY[key] || { sizeLabel: inlineMatch[1].trim(), dimensionsHint: null };
    const cleanTitle = sanitizeTitle(rawDescription.replace(inlineMatch[0], '')) || rawDescription;
    return { sizeLabel: mapped.sizeLabel, dimensionsHint: mapped.dimensionsHint, displayTitle: cleanTitle };
  }

  if (customDims) {
    let cleanTitle = rawDescription;
    const escapedDims = customDims.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const wrappedSuffixRe = new RegExp(`\\(\\s*(?:[^()]*,\\s*)?${escapedDims}\\s*\\)\\s*$`, 'i');
    const wrappedMatch = rawDescription.match(wrappedSuffixRe);
    if (wrappedMatch) {
      cleanTitle = sanitizeTitle(rawDescription.slice(0, wrappedMatch.index)) || rawDescription;
    } else {
      const customParenEnd = rawDescription.match(/\([^)]*\)\s*$/);
      if (customParenEnd && customParenEnd[0].toLowerCase().includes(customDims.toLowerCase())) {
        cleanTitle = sanitizeTitle(rawDescription.slice(0, customParenEnd.index)) || rawDescription;
      }
    }
    return { sizeLabel: customDims, dimensionsHint: null, displayTitle: cleanTitle || 'Diseño personalizado' };
  }

  const trailingDimsRe = /\(\s*((?:[^()]|\([^()]*\))*\d+(?:\.\d+)?\s*[x×]\s*\d+(?:\.\d+)?(?:[^()]|\([^()]*\))*)\s*\)\s*$/i;
  const dimsMatch = rawDescription.match(trailingDimsRe);
  if (dimsMatch) {
    const cleanTitle = sanitizeTitle(rawDescription.slice(0, dimsMatch.index)) || rawDescription;
    return { sizeLabel: dimsMatch[1].trim(), dimensionsHint: null, displayTitle: cleanTitle };
  }

  const inlineDimsRe = /\b(\d+(?:\.\d+)?\s*[x×]\s*\d+(?:\.\d+)?\s*cm)\b/i;
  const inlineDimsMatch = rawDescription.match(inlineDimsRe);
  if (inlineDimsMatch) {
    return { sizeLabel: inlineDimsMatch[1].trim(), dimensionsHint: null, displayTitle: rawDescription };
  }

  if (!item?.isCustom) {
    const fallbackByPrice = PRICE_TO_SIZE_FALLBACK[Number(item?.unitPrice)];
    if (fallbackByPrice) {
      return {
        sizeLabel: fallbackByPrice.sizeLabel,
        dimensionsHint: fallbackByPrice.dimensionsHint,
        displayTitle: rawDescription || 'Obra sin título',
      };
    }
  }

  return { sizeLabel: 'Estándar', dimensionsHint: null, displayTitle: rawDescription || 'Obra sin título' };
}

export function resolveOrderItemVisuals(item = {}) {
  const { sizeLabel, dimensionsHint, displayTitle } = extractPosterSizeInfo(item);
  const sizeDisplayText = dimensionsHint ? `${sizeLabel} · ${dimensionsHint}` : sizeLabel;
  return {
    displayTitle,
    sizeLabel,
    dimensionsHint,
    sizeDisplayText,
    materialLabel: formatPosterMaterial(item?.material),
    imageUrl: item?.customImageUrl || item?.product?.imageUrl || item?.imageUrl || null,
    quantity: Number(item?.quantity || 1),
    productionStatus: item?.productionStatus || 'PENDIENTE',
  };
}
