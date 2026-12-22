import { expect, test } from 'vitest';
import { estadoTarjeta } from './caja';
import type { DeudaProducto } from './datos/tipos';

const tarjeta = (monto_facturado: number | null, monto_pagado: number | null, pago_minimo: number | null = 50000) =>
	({ tipo: 'tarjeta', proximo_vencimiento: '2026-12-10', monto_facturado, monto_pagado, pago_minimo }) as DeudaProducto;

test('estadoTarjeta: lo facturado cubierto queda pagado aunque la fecha ya pasó', () => {
	expect(estadoTarjeta(tarjeta(250000, 250000), '2026-12-22')).toBe('pagado');
	expect(estadoTarjeta(tarjeta(1000000, 1050000), '2026-12-22')).toBe('pagado');
});

test('estadoTarjeta: con saldo pendiente solo vence pasada la fecha', () => {
	expect(estadoTarjeta(tarjeta(200000, 0), '2026-12-10')).toBe('pendiente');
	expect(estadoTarjeta(tarjeta(200000, 0), '2026-12-11')).toBe('vencido');
	expect(estadoTarjeta(tarjeta(200000, 10000), '2026-12-11')).toBe('vencido');
});

test('estadoTarjeta: mínimo cubierto y fecha pasada no cuenta como vencido', () => {
	expect(estadoTarjeta(tarjeta(200000, 50000), '2026-12-11')).toBe('minimo');
	expect(estadoTarjeta(tarjeta(200000, 50000), '2026-12-09')).toBe('pendiente');
});
