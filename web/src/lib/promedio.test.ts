import { expect, test } from 'vitest';
import type { GastoDiario } from '$lib/datos/tipos';
import { esGasto, promedioGasto } from './promedio';

const g = (fecha: string, monto_gasto: number, categoria = 'supermercado'): GastoDiario => ({ fecha, categoria, monto_gasto, cantidad: 1 });

test('solo cuentan las categorías de gasto', () => {
	expect(esGasto('supermercado')).toBe(true);
	expect(esGasto('transferencias_personas')).toBe(true);
	for (const c of ['ingresos_sueldo', 'ingresos_otros', 'pago_tarjeta_credito', 'pago_credito', 'transferencia_interna']) expect(esGasto(c)).toBe(false);
});

test('el mes en curso divide por los días transcurridos y el anterior por sus días', () => {
	const filas = [g('2026-12-01', 50_000), g('2026-12-10', 50_000), g('2026-12-10', 999_000, 'pago_tarjeta_credito'), g('2026-11-15', 300_000), g('2026-10-20', 1)];
	const p = promedioGasto(filas, '2026-12-10', 12);
	expect(p.actual).toMatchObject({ mes: '2026-12-01', total: 100_000, dias: 10, promedio: 10_000, enCurso: true });
	expect(p.anterior).toMatchObject({ mes: '2026-11-01', total: 300_000, dias: 30, promedio: 10_000 });
	expect(p.meses).toHaveLength(13);
	expect(p.meses[0].mes).toBe('2025-12-01');
});

test('el promedio anual pondera por días y salta los meses sin datos', () => {
	const filas = [g('2026-10-01', 310_000), g('2026-11-05', 600_000), g('2026-12-02', 1_000)];
	const p = promedioGasto(filas, '2026-12-05', 12);
	expect(p.anual).toBe(Math.round(910_000 / 61));
	expect(p.totalAnual).toBe(910_000);
	expect(p.meses.filter((m) => m.conDatos && !m.enCurso)).toHaveLength(2);
});

test('fuera de la ventana o después de hoy no cuenta; sin historia no hay anual ni anterior', () => {
	const p = promedioGasto([g('2025-11-30', 1_000_000), g('2026-12-20', 5_000), g('2026-12-01', 2_000)], '2026-12-02', 12);
	expect(p.totalAnual).toBe(0);
	expect(p.anual).toBeNull();
	expect(p.anterior).toBeNull();
	expect(p.actual.total).toBe(2_000);
	expect(p.actual.promedio).toBe(1_000);
});

test('el mes en que empieza la historia se divide desde su primer gasto', () => {
	const filas = [g('2026-10-21', 110_000), g('2026-11-10', 300_000), g('2026-12-05', 50_000)];
	const p = promedioGasto(filas, '2026-12-10', 12);
	const octubre = p.meses.find((m) => m.mes === '2026-10-01')!;
	expect(octubre).toMatchObject({ total: 110_000, dias: 11, promedio: 10_000 });
	expect(p.anual).toBe(Math.round(410_000 / 41));
});
