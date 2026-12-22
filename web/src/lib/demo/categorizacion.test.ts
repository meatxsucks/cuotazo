import { describe, expect, test } from 'vitest';
import type { Movimiento } from '$lib/datos/tipos';
import { categorizar, categoriasSugeridas, comercioClave, comprasEnCuotas, gastoDiario } from './categorizacion';

const mov = (x: Partial<Movimiento>): Movimiento => ({
	usuario_id: 'u',
	movimiento_id: 'm1',
	fecha: '2026-12-10',
	fecha_imputacion: '2026-12-10',
	banco: 'banco_demo',
	producto_tipo: 'tarjeta',
	producto_nombre: 'Tarjeta Demo',
	glosa: 'COMPRA DEMO',
	comercio: 'Comercio Demo',
	categoria: 'sin_categoria',
	tipo_flujo: 'gasto',
	monto: -10_000,
	monto_total_compra: null,
	cuota_actual: null,
	cuotas_total: null,
	estado: 'no_facturado',
	...x
});

const vacio = { movimientos: {}, comercios: {}, cuotas: {} };

describe('comercioClave', () => {
	test('normaliza como la función de la base', () => {
		expect(comercioClave('Comercio Demo 123', '')).toBe('COMERCIO DEMO');
		expect(comercioClave(null, 'MERPAGO*KIOSCO DEMO')).toBe('KIOSCO DEMO');
		expect(comercioClave(null, 'TIENDA DEMO CUOTA COMERCIO')).toBe('TIENDA DEMO');
		expect(comercioClave(' ', '123')).toBeNull();
	});
});

describe('categorizar', () => {
	test('sin correcciones queda igual que el banco', () => {
		const [m] = categorizar([mov({ categoria: 'hogar' })], vacio);
		expect(m.categoria).toBe('hogar');
		expect(m.origen_categoria).toBe('banco');
		expect(m.monto).toBe(-10_000);
	});

	test('la corrección del movimiento gana a la regla del comercio', () => {
		const c = { movimientos: { m1: 'salud' }, comercios: { 'COMERCIO DEMO': 'hogar' }, cuotas: {} };
		expect(categorizar([mov({})], c)[0].categoria).toBe('salud');
		const [porRegla] = categorizar([mov({})], { ...c, movimientos: {} });
		expect(porRegla.categoria).toBe('hogar');
		expect(porRegla.origen_categoria).toBe('comercio');
	});

	test('una categoría de pago deriva el tipo de flujo', () => {
		const [m] = categorizar([mov({ producto_tipo: 'cuenta' })], { ...vacio, movimientos: { m1: 'pago_credito' } });
		expect(m.tipo_flujo).toBe('pago_deuda');
	});

	test('cuotas declaradas cuentan una cuota y conservan el monto del banco', () => {
		const [m] = categorizar([mov({ monto: -360_000, glosa: 'TIENDA DEMO CUOTA COMERCIO' })], { ...vacio, cuotas: { m1: 36 } });
		expect(m.monto).toBe(-10_000);
		expect(m.monto_total_compra).toBe(360_000);
		expect(m.cuota_actual).toBe(1);
		expect(m.cuotas_total).toBe(36);
		expect(m.monto_banco).toBe(-360_000);
		expect(m.cuotas_por_declarar).toBe(false);
	});

	test('una compra en cuotas sin declarar queda pendiente; facturada ya no aplica', () => {
		expect(categorizar([mov({ glosa: 'TIENDA DEMO CUOTA COMERCIO' })], vacio)[0].cuotas_por_declarar).toBe(true);
		const [facturada] = categorizar([mov({ glosa: 'TIENDA DEMO CUOTA COMERCIO', estado: 'facturado' })], { ...vacio, cuotas: { m1: 6 } });
		expect(facturada.cuotas_declaradas).toBeNull();
		expect(facturada.monto).toBe(-10_000);
	});

	test('gasto diario suma lo categorizado', () => {
		const movs = categorizar([mov({}), mov({ movimiento_id: 'm2', monto: -5_000 })], { ...vacio, movimientos: { m1: 'salud' } });
		expect(gastoDiario(movs)).toEqual([
			{ fecha: '2026-12-10', categoria: 'salud', monto_gasto: 10_000, cantidad: 1 },
			{ fecha: '2026-12-10', categoria: 'sin_categoria', monto_gasto: 5_000, cantidad: 1 }
		]);
	});
});

describe('sugerencias y compras en cuotas', () => {
	test('sugiere la categoría más usada del comercio', () => {
		const movs = categorizar(
			[mov({ movimiento_id: 'a', categoria: 'supermercado' }), mov({ movimiento_id: 'b', categoria: 'supermercado' }), mov({ movimiento_id: 'c' })],
			vacio
		);
		expect(categoriasSugeridas(movs, vacio)).toEqual([{ movimiento_id: 'c', comercio_clave: 'COMERCIO DEMO', categoria: 'supermercado', fuente: 'frecuente', veces: 2 }]);
	});

	test('el saldo de una compra son las cuotas que faltan por facturar', () => {
		const filas = [1, 2, 3].map((k) =>
			mov({ movimiento_id: `c${k}`, monto: -10_000, monto_total_compra: 60_000, cuota_actual: k, cuotas_total: 6, estado: k === 3 ? 'no_facturado' : 'facturado' })
		);
		const [c] = comprasEnCuotas(categorizar(filas, vacio));
		expect(c.cuotas_restantes).toBe(4);
		expect(c.saldo).toBe(40_000);
		expect(c.movimiento_id).toBe('c3');
	});
});
