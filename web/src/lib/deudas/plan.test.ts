import { describe, expect, test } from 'vitest';
import type { CompraEnCuotas, Movimiento } from '$lib/datos/tipos';
import { categorizar, comprasEnCuotas } from '$lib/demo/categorizacion';
import { planDeudaEstado, type PlanDemo } from '$lib/demo/plan';
import { esLaCompra } from './plan';

const mov = (x: Partial<Movimiento>): Movimiento => ({
	usuario_id: 'u',
	movimiento_id: 'm1',
	fecha: '2026-10-10',
	fecha_imputacion: '2026-10-25',
	banco: 'banco_demo',
	producto_tipo: 'tarjeta',
	producto_nombre: 'Tarjeta Uno',
	glosa: 'COMPRA DEMO',
	comercio: 'Comercio Demo',
	categoria: 'hogar',
	tipo_flujo: 'gasto',
	monto: -10_000,
	monto_total_compra: 60_000,
	cuota_actual: 1,
	cuotas_total: 6,
	estado: 'facturado',
	...x
});

const alPlan = (c: CompraEnCuotas, id: string): PlanDemo => ({
	plan_deuda_id: id,
	orden: 1,
	origen: 'compra',
	nombre: null,
	banco: c.banco,
	producto_tipo: null,
	producto_nombre: c.producto_nombre,
	comercio_clave: c.comercio_clave,
	monto_compra: c.monto_compra,
	cuotas_total: c.cuotas_total,
	instancia: c.instancia,
	fecha: c.fecha_hasta,
	deuda_manual_id: null,
	saldo_inicial: c.saldo,
	agregado: '2026-12-01T00:00:00Z'
});

describe('compras iguales en el plan de deudas', () => {
	// Dos compras iguales el mismo día en la misma tarjeta (a y b) y otra igual en otra tarjeta (c)
	const compras = comprasEnCuotas(
		categorizar(
			[
				mov({ movimiento_id: 'a1' }),
				mov({ movimiento_id: 'a2', cuota_actual: 2, fecha_imputacion: '2026-11-25' }),
				mov({ movimiento_id: 'b1' }),
				mov({ movimiento_id: 'c1', producto_nombre: 'Tarjeta Dos' })
			],
			{ movimientos: {}, comercios: {}, cuotas: {} }
		)
	);
	const de = (tarjeta: string, instancia: number) => compras.find((c) => c.producto_nombre === tarjeta && c.instancia === instancia)!;
	const primera = de('Tarjeta Uno', 1);
	const segunda = de('Tarjeta Uno', 2);
	const otraTarjeta = de('Tarjeta Dos', 1);

	test('cada compra tiene su instancia y sus filas', () => {
		expect(compras).toHaveLength(3);
		expect(primera.movimientos).toEqual(['a1', 'a2']);
		expect(primera.saldo).toBe(40_000);
		expect(segunda.movimientos).toEqual(['b1']);
		expect(segunda.saldo).toBe(50_000);
		expect(otraTarjeta.movimientos).toEqual(['c1']);
	});

	test('agregar una compra no oculta las otras iguales', () => {
		const plan = [alPlan(segunda, 'p1')];
		expect(esLaCompra(plan[0], segunda)).toBe(true);
		expect(compras.filter((c) => !plan.some((p) => esLaCompra(p, c)))).toEqual([primera, otraTarjeta]);
	});

	test('el estado del plan cruza cada ítem con su propia compra', () => {
		const plan = [alPlan(segunda, 'p1'), { ...alPlan(primera, 'p2'), orden: 2 }, { ...alPlan(otraTarjeta, 'p3'), orden: 3 }];
		const items = planDeudaEstado(plan, [], compras, []);
		expect(items.map((i) => [i.plan_deuda_id, i.saldo, i.instancia, i.cuotas_total])).toEqual([
			['p1', 50_000, 2, 6],
			['p2', 40_000, 1, 6],
			['p3', 50_000, 1, 6]
		]);
	});
});
