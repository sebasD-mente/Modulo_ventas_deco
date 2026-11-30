import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, '../..');

process.env.DATABASE_URL = process.env.DATABASE_URL || 'postgresql://test:test@localhost:5432/test_db';
process.env.JWT_SECRET = process.env.JWT_SECRET || 'super_secure_forensic_auditor_secret_key_2026';
process.env.GOOGLE_CLIENT_ID = process.env.GOOGLE_CLIENT_ID || 'test-client-id.apps.googleusercontent.com';
process.env.SUPER_ADMIN_EMAILS = process.env.SUPER_ADMIN_EMAILS || 'superadmin@dekolabs.org';

import {
  extractPosterSizeInfo,
  formatPosterMaterial,
  resolveOrderItemVisuals,
} from '../../src/utils/posterSizeDisplay.js';
import { prisma } from '../../server/config/prisma.js';
import { queryOrderTrackingList } from '../../server/services/sales/orderTrackingService.js';

describe('📦 Seguimiento de Pedidos: Diseños y Tamaños Visibles en Tarjeta (feat-035)', () => {
  describe('1. Extracción Determinista de Diseños, Tamaños y Miniaturas (posterSizeDisplay.js)', () => {
    it('1.1. Extrae nombre limpio y tamaño con dimensiones para pósters de catálogo estándar', () => {
      const mediano = resolveOrderItemVisuals({
        description: 'Goku Ultra Instinct (Mediano)',
        quantity: 2,
        unitPrice: 65,
        isCustom: false,
        product: { id: 'p-1', name: 'Goku Ultra Instinct', imageUrl: 'https://cdn.test/goku.jpg' },
        productionStatus: 'A_PRODUCCION',
      });
      assert.strictEqual(mediano.displayTitle, 'Goku Ultra Instinct');
      assert.strictEqual(mediano.sizeLabel, 'Mediano');
      assert.strictEqual(mediano.dimensionsHint, '30×45 cm');
      assert.strictEqual(mediano.sizeDisplayText, 'Mediano · 30×45 cm');
      assert.strictEqual(mediano.imageUrl, 'https://cdn.test/goku.jpg');
      assert.strictEqual(mediano.quantity, 2);

      const portada = resolveOrderItemVisuals({
        description: 'Pink Floyd Dark Side (Portada de Álbum)',
        quantity: 1,
        unitPrice: 55,
      });
      assert.strictEqual(portada.displayTitle, 'Pink Floyd Dark Side');
      assert.strictEqual(portada.sizeDisplayText, 'Portada de Álbum · 30×30 cm');
    });

    it('1.2. Extrae medidas personalizadas con decimales, material legible e imagen personalizada prioritaria', () => {
      const custom = resolveOrderItemVisuals({
        description: 'Personalizado: Retrato Mascota (MDF_5_5MM, Especial: 42.2 x 30 cm (Corte Taller))',
        quantity: 1,
        unitPrice: 120,
        isCustom: true,
        material: 'MDF_5_5MM',
        customDimensions: 'Especial: 42.2 x 30 cm (Corte Taller)',
        customImageUrl: 'https://storage.googleapis.com/bucket/mascota.png',
        productionStatus: 'IMPRESO',
      });
      assert.strictEqual(custom.displayTitle, 'Personalizado: Retrato Mascota');
      assert.strictEqual(custom.sizeLabel, 'Especial: 42.2 x 30 cm (Corte Taller)');
      assert.strictEqual(custom.sizeDisplayText, 'Especial: 42.2 x 30 cm (Corte Taller)');
      assert.strictEqual(custom.materialLabel, 'MDF 5.5mm');
      assert.strictEqual(custom.imageUrl, 'https://storage.googleapis.com/bucket/mascota.png');
      assert.strictEqual(formatPosterMaterial('VINILO_SOLO'), 'Vinilo Solo');
    });

    it('1.3. Resuelve tamaño por precio oficial cuando el título no trae sufijo y sanitiza "undefined"', () => {
      const fallback = extractPosterSizeInfo({
        description: 'Batman undefined Gotham',
        unitPrice: 125,
        isCustom: false,
      });
      assert.strictEqual(fallback.displayTitle, 'Batman Gotham');
      assert.strictEqual(fallback.sizeLabel, 'Grande');
      assert.strictEqual(fallback.dimensionsHint, '45×60 cm');
    });
  });

  describe('2. Backend queryOrderTrackingList: Proyección de Catálogo en Ítems', () => {
    it('2.1. Selecciona isCustom y product (id, name, sku, imageUrl) en items sin romper el contrato', async () => {
      const origCount = prisma.sale.count;
      const origFindMany = prisma.sale.findMany;
      const origAggregate = prisma.sale.aggregate;

      let capturedFindManyArgs = null;
      prisma.sale.count = async () => 1;
      prisma.sale.aggregate = async () => ({ _sum: { balanceDue: 65 }, _count: { id: 1 } });
      prisma.sale.findMany = async (args) => {
        capturedFindManyArgs = args;
        return [
          {
            id: 'sale-track-1',
            saleNumber: 'REDE-0500',
            totalAmount: 130,
            depositAmount: 65,
            balanceDue: 65,
            items: [
              {
                id: 'it-1',
                description: 'Spider-Man Retro (Grande)',
                quantity: 1,
                unitPrice: 125,
                subtotal: 125,
                isCustom: false,
                material: null,
                customDimensions: null,
                customImageUrl: null,
                productionStatus: 'A_PRODUCCION',
                product: { id: 'prod-1', name: 'Spider-Man Retro', sku: 'WEB-1', imageUrl: 'https://cdn.test/spidey.jpg' },
              },
            ],
          },
        ];
      };

      try {
        const res = await queryOrderTrackingList({ tenantId: 'tenant-1', paymentStatus: 'ALL', search: '', page: 1, limit: 20 });
        assert.strictEqual(res.orders.length, 1);
        assert.strictEqual(capturedFindManyArgs.include.items.select.isCustom, true);
        assert.deepStrictEqual(capturedFindManyArgs.include.items.select.product, {
          select: { id: true, name: true, sku: true, imageUrl: true },
        });
      } finally {
        prisma.sale.count = origCount;
        prisma.sale.findMany = origFindMany;
        prisma.sale.aggregate = origAggregate;
      }
    });
  });

  describe('3. Contratos UI, Ergonomía Táctil y Techos de Líneas (OrderTrackingCard.jsx)', () => {
    it('3.1. OrderTrackingCard muestra diseños y tamaños directamente sin acordeón cerrado por defecto y conserva min-h-[44px]', () => {
      const cardCode = fs.readFileSync(path.join(ROOT, 'src/components/orders/OrderTrackingCard.jsx'), 'utf8');
      assert.ok(cardCode.includes('resolveOrderItemVisuals'), 'Debe consumir resolveOrderItemVisuals de Capa 1 utils');
      assert.ok(cardCode.includes('data-testid="tracking-order-items"'), 'Debe renderizar el bloque visible de diseños y tamaños');
      assert.ok(cardCode.includes('data-testid="tracking-item-size-badge"'), 'Debe destacar el tamaño de cada diseño');
      assert.ok(cardCode.includes('Diseños y Tamaños'), 'Debe rotular claramente la sección de diseños y tamaños');
      assert.ok(cardCode.includes('min-h-[44px]'), 'Debe preservar área táctil mínima >= 44px');
      assert.ok(!cardCode.includes("{isExpanded && ("), 'No debe esconder todos los diseños detrás de isExpanded cerrado');
    });

    it('3.2. Todos los archivos modificados respetan techos de líneas y 0 CRLF', () => {
      const limits = [
        ['src/utils/posterSizeDisplay.js', 140],
        ['server/services/sales/orderTrackingService.js', 240],
        ['src/components/orders/OrderTrackingCard.jsx', 270],
      ];
      for (const [relPath, maxLines] of limits) {
        const raw = fs.readFileSync(path.join(ROOT, relPath), 'utf8');
        const lineCount = raw.split('\n').length;
        assert.ok(lineCount <= maxLines, `${relPath} (${lineCount}L) excede el techo de ${maxLines} líneas`);
        assert.strictEqual(raw.includes('\r\n'), false, `${relPath} debe tener 0 CRLF`);
      }
    });
  });
});
