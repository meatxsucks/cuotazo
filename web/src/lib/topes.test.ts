import { describe, expect, test } from 'vitest';
import type { Aviso, EstadoTopeGasto, GastoDiario } from './datos/tipos';
import {
	accionAviso,
	equivalenteDiario,
	montoMensual,
	ordenarAvisos,
	periodoEnCurso,
	ritmoMes,
	semaforoHoy,
	textoPeriodo,
	textoRestante,
	topeRelevante
} from './topes';

describe('semaforoHoy', () => {
	test('sin referencia no hay semáforo', () => {
		expect(semaforoHoy(0, 0)).toBe('sin_topes');
	});
	test('verde con un cuarto o más disponible, amarillo bajo eso y rojo pasado', () => {
		expect(semaforoHoy(10_000, 40_000)).toBe('verde');
		expect(semaforoHoy(9_999, 40_000)).toBe('amarillo');
		expect(semaforoHoy(0, 40_000)).toBe('amarillo');
		expect(semaforoHoy(-1, 40_000)).toBe('rojo');
	});
});

describe('períodos', () => {
	test('texto del período en curso', () => {
		expect(textoPeriodo('dia')).toBe('hoy');
		expect(textoPeriodo('semana')).toBe('esta semana');
		expect(textoPeriodo('mes')).toBe('este mes');
		expect(textoPeriodo('anio')).toBe('este año');
	});
	test('semana de lunes a domingo, mes y año calendario', () => {
		expect(periodoEnCurso('semana', '2026-12-22')).toEqual({ inicio: '2026-12-21', fin: '2026-12-27' });
		expect(periodoEnCurso('semana', '2026-12-27')).toEqual({ inicio: '2026-12-21', fin: '2026-12-27' });
		expect(periodoEnCurso('mes', '2026-02-10')).toEqual({ inicio: '2026-02-01', fin: '2026-02-28' });
		expect(periodoEnCurso('anio', '2026-12-22')).toEqual({ inicio: '2026-01-01', fin: '2026-12-31' });
		expect(periodoEnCurso('dia', '2026-12-22')).toEqual({ inicio: '2026-12-22', fin: '2026-12-22' });
	});
	test('restante en palabras', () => {
		expect(textoRestante({ restante: 7_000, periodo: 'semana' })).toBe('te quedan $7.000 esta semana');
		expect(textoRestante({ restante: 0, periodo: 'mes' })).toBe('llegaste al tope este mes');
		expect(textoRestante({ restante: -1_500, periodo: 'dia' })).toBe('te pasaste por $1.500 hoy');
		expect(textoRestante({ restante: null, periodo: 'mes' })).toBe('');
	});
});

describe('conversiones', () => {
	test('equivalente diario igual que la vista', () => {
		expect(equivalenteDiario(30_000, 'mes')).toBe(1_000);
		expect(equivalenteDiario(70_000, 'semana')).toBe(10_000);
		expect(equivalenteDiario(365_000, 'anio')).toBe(1_000);
		expect(equivalenteDiario(5_000, 'dia')).toBe(5_000);
	});
	test('llevado a mes igual que plan_deuda_resumen', () => {
		expect(montoMensual(12_000, 'mes')).toBe(12_000);
		expect(montoMensual(120_000, 'anio')).toBe(10_000);
		expect(Math.round(montoMensual(12_000, 'semana'))).toBe(52_000);
		expect(Math.round(montoMensual(1_200, 'dia'))).toBe(36_500);
	});
});

describe('ritmoMes', () => {
	const gasto: GastoDiario[] = [
		{ fecha: '2026-11-30', categoria: 'supermercado', monto_gasto: 99_000, cantidad: 1 },
		{ fecha: '2026-12-05', categoria: 'supermercado', monto_gasto: 20_000, cantidad: 1 },
		{ fecha: '2026-12-08', categoria: 'transporte', monto_gasto: 5_000, cantidad: 1 },
		{ fecha: '2026-12-09', categoria: 'vestuario', monto_gasto: 50_000, cantidad: 1 }
	];
	test('sin topes activos no hay plan', () => {
		expect(ritmoMes([], gasto, '2026-12-10')).toBeNull();
	});
	test('compara el gasto del mes en las categorías con tope contra el plan prorrateado', () => {
		const topes = [
			{ monto: 62_000, periodo: 'mes' as const, categorias: ['supermercado', 'transporte'], activo: true },
			{ monto: 1_000_000, periodo: 'mes' as const, categorias: ['vestuario'], activo: false }
		];
		// 10 de 31 días: plan 20.000; gastado 25.000
		expect(ritmoMes(topes, gasto, '2026-12-10')).toBe(5_000);
	});
	test('una categoría en dos topes se cuenta una vez', () => {
		const topes = [
			{ monto: 31_000, periodo: 'mes' as const, categorias: ['supermercado'], activo: true },
			{ monto: 31_000, periodo: 'mes' as const, categorias: ['supermercado'], activo: true }
		];
		expect(ritmoMes(topes, gasto, '2026-12-10')).toBe(0);
	});
});

describe('topes y avisos', () => {
	const tope = (x: Partial<EstadoTopeGasto>): EstadoTopeGasto =>
		({ tope_id: 'a', periodo: 'mes', estado: 'ok', porcentaje: 10, ...x }) as EstadoTopeGasto;

	test('relevante si se excedió, va sobre ritmo o pasa el 80%', () => {
		expect(topeRelevante(tope({ estado: 'excedido' }))).toBe(true);
		expect(topeRelevante(tope({ estado: 'sobre_ritmo' }))).toBe(true);
		expect(topeRelevante(tope({ porcentaje: 80 }))).toBe(true);
		expect(topeRelevante(tope({ porcentaje: 79.9 }))).toBe(false);
		expect(topeRelevante(tope({ tope_id: null, estado: 'sin_categoria' }))).toBe(false);
	});

	const aviso = (x: Partial<Aviso>): Aviso => ({ tipo: 'sin_categoria', prioridad: 3, clave: 'x', nombre: null, monto: null, cantidad: null, fecha: null, ...x });

	test('ordena por prioridad y fecha y saca los descartados', () => {
		const lista = [
			aviso({ clave: 'c', prioridad: 3 }),
			aviso({ clave: 'b', prioridad: 1, fecha: '2026-12-20' }),
			aviso({ clave: 'a', prioridad: 1, fecha: '2026-12-10' })
		];
		expect(ordenarAvisos(lista).map((a) => a.clave)).toEqual(['a', 'b', 'c']);
		expect(ordenarAvisos(lista, new Set(['a'])).map((a) => a.clave)).toEqual(['b', 'c']);
	});

	test('cada aviso tiene su acción', () => {
		expect(accionAviso(aviso({ tipo: 'sin_categoria', cantidad: 3 })).href).toBe('/categorizar');
		expect(accionAviso(aviso({ tipo: 'cuotas_por_declarar', cantidad: 1 })).titulo).toBe('1 compra en cuotas sin número de cuotas');
		expect(accionAviso(aviso({ tipo: 'tope_excedido', nombre: 'Súper' })).href).toBe('/ajustes#topes');
		expect(accionAviso(aviso({ tipo: 'pago_minimo', nombre: 'Tarjeta Demo' })).titulo).toBe('Tarjeta Demo: pagaste solo el mínimo');
		expect(accionAviso(aviso({ tipo: 'pago_con_linea' })).href).toBe('/mes');
	});
});
