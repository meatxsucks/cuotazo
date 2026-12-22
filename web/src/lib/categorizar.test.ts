import { describe, expect, test } from 'vitest';
import {
	admiteRegla,
	armarPendientes,
	categoriaValida,
	categoriasPara,
	contadorMenu,
	cuotaMensual,
	leerCuotas,
	leerOperaciones,
	planCambio,
	resumenPendiente
} from './categorizar';
import type { CategoriaSugerida, CategorizacionPendiente, MovimientoCategorizado } from './datos/tipos';

const mov = (id: string, clave: string | null, fecha = '2026-12-10'): MovimientoCategorizado =>
	({
		movimiento_id: id,
		comercio_clave: clave,
		fecha,
		fecha_imputacion: fecha,
		monto: -10_000,
		monto_banco: -10_000,
		categoria: 'sin_categoria',
		tipo_flujo: 'gasto',
		tipo_flujo_banco: 'gasto',
		origen_categoria: 'banco'
	}) as MovimientoCategorizado;

const pend = (mes: string, cantidad: number, cuotas = 0): CategorizacionPendiente => ({
	mes,
	cantidad,
	monto: cantidad * 1_000,
	con_sugerencia: 0,
	cuotas_por_declarar: cuotas,
	monto_cuotas_por_declarar: cuotas * 100_000
});

describe('categorías elegibles', () => {
	test('un cargo no ofrece ingresos ni "Sin categoría"', () => {
		const ids = categoriasPara(-5_000).map((c) => c.id);
		expect(ids).not.toContain('ingresos_sueldo');
		expect(ids).not.toContain('sin_categoria');
		expect(ids).toContain('supermercado');
	});
	test('un abono sí ofrece ingresos', () => {
		expect(categoriasPara(5_000).map((c) => c.id)).toContain('ingresos_otros');
	});
	test('categoriaValida rechaza lo que no está en el catálogo', () => {
		expect(categoriaValida('supermercado')).toBe('supermercado');
		expect(categoriaValida('sin_categoria')).toBeNull();
		expect(categoriaValida('inventada')).toBeNull();
		expect(categoriaValida(null)).toBeNull();
	});
	test('la regla solo aplica a gastos con comercio', () => {
		expect(admiteRegla({ comercio_clave: 'KIOSCO DEMO', tipo_flujo_banco: 'gasto' })).toBe(true);
		expect(admiteRegla({ comercio_clave: null, tipo_flujo_banco: 'gasto' })).toBe(false);
		expect(admiteRegla({ comercio_clave: 'EMPRESA DEMO', tipo_flujo_banco: 'ingreso' })).toBe(false);
	});
});

describe('cuotas', () => {
	test('leerCuotas acepta de 1 a 60', () => {
		expect(leerCuotas('1')).toBe(1);
		expect(leerCuotas('60')).toBe(60);
		expect(leerCuotas('0')).toBeNull();
		expect(leerCuotas('61')).toBeNull();
		expect(leerCuotas('3.5')).toBeNull();
		expect(leerCuotas('')).toBeNull();
	});
	test('cuota mensual = total / N, redondeada', () => {
		expect(cuotaMensual(360_000, 36)).toBe(10_000);
		expect(cuotaMensual(-100_000, 3)).toBe(33_333);
		expect(cuotaMensual(50_000, 1)).toBe(50_000);
	});
});

describe('armarPendientes', () => {
	test('agrupa por comercio con más pendientes primero y une la sugerencia', () => {
		const sugeridas: CategoriaSugerida[] = [{ movimiento_id: 'b1', comercio_clave: 'B', categoria: 'hogar', fuente: 'frecuente', veces: 4 }];
		const lista = armarPendientes([mov('a1', 'A', '2026-12-12'), mov('b1', 'B', '2026-12-01'), mov('b2', 'B', '2026-12-05'), mov('x', null)], sugeridas);
		expect(lista.map((p) => p.m.movimiento_id)).toEqual(['b2', 'b1', 'x', 'a1']);
		expect(lista.find((p) => p.m.movimiento_id === 'b1')?.sugerida?.categoria).toBe('hogar');
		expect(lista.find((p) => p.m.movimiento_id === 'b2')?.delComercio).toBe(2);
		expect(lista.find((p) => p.m.movimiento_id === 'x')?.delComercio).toBe(1);
	});
});

describe('resumen y contador', () => {
	const filas = [pend('2026-12-01', 3, 1), pend('2026-11-01', 2), pend('2026-10-01', 0, 2)];
	test('separa el mes elegido de los otros meses con pendientes', () => {
		const r = resumenPendiente(filas, '2026-12-01');
		expect(r.mes).toBe(3);
		expect(r.cuotas).toBe(3);
		expect(r.otrosMeses).toEqual([{ mes: '2026-11-01', cantidad: 2 }]);
	});
	test('el contador del menú suma sin categoría del mes y cuotas por declarar', () => {
		expect(contadorMenu(filas, '2026-12-01')).toBe(6);
		expect(contadorMenu(null, '2026-12-01')).toBe(0);
	});
});

describe('planCambio', () => {
	const base = { movimientoId: 'm1', categoria: 'hogar', comercioClave: 'TIENDA DEMO', corregidaAntes: null, reglaAntes: null };
	test('un solo movimiento: corrige y deshacer lo deja sin corrección', () => {
		expect(planCambio({ ...base, todos: false })).toEqual({
			hacer: [{ t: 'mov', id: 'm1', cat: 'hogar' }],
			deshacer: [{ t: 'mov', id: 'm1', cat: null }]
		});
	});
	test('todo el comercio: guarda la regla y deshacer repone la anterior', () => {
		expect(planCambio({ ...base, todos: true, reglaAntes: 'supermercado' })).toEqual({
			hacer: [{ t: 'com', clave: 'TIENDA DEMO', cat: 'hogar' }],
			deshacer: [{ t: 'com', clave: 'TIENDA DEMO', cat: 'supermercado' }]
		});
	});
	test('todo el comercio con corrección propia: la quita para que tome la regla y deshacer la repone', () => {
		const p = planCambio({ ...base, todos: true, corregidaAntes: 'vestuario' });
		expect(p.hacer).toContainEqual({ t: 'mov', id: 'm1', cat: null });
		expect(p.deshacer).toContainEqual({ t: 'mov', id: 'm1', cat: 'vestuario' });
	});
	test('sin comercio no hay regla aunque se pida', () => {
		expect(planCambio({ ...base, comercioClave: null, todos: true }).hacer).toEqual([{ t: 'mov', id: 'm1', cat: 'hogar' }]);
	});
});

describe('leerOperaciones', () => {
	test('acepta lo que produce planCambio', () => {
		const { deshacer } = planCambio({ movimientoId: 'm1', categoria: 'hogar', todos: true, comercioClave: 'X', corregidaAntes: 'salud', reglaAntes: null });
		expect(leerOperaciones(JSON.stringify(deshacer))).toEqual(deshacer);
		expect(leerOperaciones(JSON.stringify([{ t: 'cuotas', id: 'm1', n: null }]))).toEqual([{ t: 'cuotas', id: 'm1', n: null }]);
	});
	test('rechaza JSON roto, categorías inventadas, cuotas fuera de rango y tipos desconocidos', () => {
		expect(leerOperaciones('{')).toEqual([]);
		expect(leerOperaciones('[]')).toEqual([]);
		expect(leerOperaciones(JSON.stringify([{ t: 'mov', id: 'm1', cat: 'inventada' }]))).toEqual([]);
		expect(leerOperaciones(JSON.stringify([{ t: 'cuotas', id: 'm1', n: 99 }]))).toEqual([]);
		expect(leerOperaciones(JSON.stringify([{ t: 'borrar', id: 'm1' }]))).toEqual([]);
	});
});
