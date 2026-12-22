import { expect, test } from 'vitest';
import type { DeudaProducto, PagoCiclo } from '$lib/datos/tipos';
import { agruparDeberes, estadoDeber, montoDeber, ordenarDeberes, proximaFacturacion, resumenDeberes, textoVence, tipoDeber, totalesDeberes } from './pagos';

const HOY = '2026-10-10';
const pago = (p: Partial<PagoCiclo>): PagoCiclo => ({
	ciclo: '2026-10-01', ciclo_inicio: '2026-09-25', ciclo_fin: '2026-10-24', en_curso: true, clave: p.nombre ?? 'x', origen: 'pago_fijo',
	nombre: 'x', acreedor: null, fecha: '2026-10-15', monto: 0, monto_minimo: null, pagado_banco: 0, automatico: false, estimado: false,
	marcado: null, estado: 'pendiente', por_pagar: 0, por_pagar_minimo: 0, comprometido: 0, ...p
});

const arriendo = pago({ nombre: 'Arriendo', fecha: '2026-10-05', monto: 400_000, por_pagar: 400_000, comprometido: 400_000 });
const luz = pago({ nombre: 'Luz', fecha: '2026-10-02', monto: 50_000, estado: 'pagado', marcado: true, comprometido: 50_000 });
const visa = pago({ nombre: 'Visa', origen: 'tarjeta', fecha: '2026-10-20', monto: 800_000, monto_minimo: 40_000, pagado_banco: 300_000, automatico: true, estado: 'minimo', por_pagar: 500_000, comprometido: 800_000 });
const tienda = pago({ nombre: 'Tienda', origen: 'tarjeta', fecha: '2026-10-08', monto: 900_000, monto_minimo: 90_000, pagado_banco: 90_000, automatico: true, estado: 'minimo', por_pagar: 0, comprometido: 90_000 });
const credito = pago({ nombre: 'Consumo', origen: 'credito', fecha: '2026-10-12', monto: 150_000, automatico: true, por_pagar: 150_000, comprometido: 150_000 });
const auto = pago({ nombre: 'Auto', origen: 'deuda_manual', fecha: null, monto: 200_000, por_pagar: 200_000, comprometido: 200_000 });
const todos = [visa, auto, credito, luz, tienda, arriendo];

test('ordena por fecha de vencimiento y deja al final lo que no tiene fecha', () => {
	expect(ordenarDeberes(todos).map((p) => p.nombre)).toEqual(['Luz', 'Arriendo', 'Tienda', 'Consumo', 'Visa', 'Auto']);
});

test('vencido: queda algo por pagar y la fecha ya pasó; el mínimo vencido no es vencido', () => {
	expect(estadoDeber(arriendo, HOY)).toBe('vencido');
	expect(estadoDeber(luz, HOY)).toBe('pagado');
	expect(estadoDeber(tienda, HOY)).toBe('minimo');
	expect(estadoDeber(visa, HOY)).toBe('minimo');
	expect(estadoDeber(visa, '2026-10-21')).toBe('vencido');
	expect(estadoDeber(credito, HOY)).toBe('pendiente');
	expect(estadoDeber(pago({ fecha: HOY, por_pagar: 10 }), HOY)).toBe('pendiente');
	expect(estadoDeber(auto, HOY)).toBe('pendiente');
});

test('totales: pagado es lo comprometido menos lo que falta', () => {
	expect(totalesDeberes(todos)).toEqual({ total: 1_690_000, pagado: 440_000, falta: 1_250_000 });
	expect(totalesDeberes([])).toEqual({ total: 0, pagado: 0, falta: 0 });
	expect(montoDeber(visa)).toBe(500_000);
	expect(montoDeber(luz)).toBe(50_000);
});

test('agrupa en fijos, créditos y tarjetas, cada grupo por fecha y sin grupos vacíos', () => {
	expect(tipoDeber('linea')).toBe('tarjetas');
	expect(tipoDeber('dividendo')).toBe('creditos');
	const g = agruparDeberes(todos);
	expect(g.map((x) => [x.nombre, x.filas.map((p) => p.nombre), x.total, x.falta])).toEqual([
		['Fijos', ['Luz', 'Arriendo'], 450_000, 400_000],
		['Créditos', ['Consumo', 'Auto'], 350_000, 350_000],
		['Tarjetas', ['Tienda', 'Visa'], 890_000, 500_000]
	]);
	expect(agruparDeberes([luz]).map((x) => x.tipo)).toEqual(['fijos']);
});

test('resumen: lo vencido aparte y los próximos que faltan pagar', () => {
	const r = resumenDeberes(todos, HOY, 2);
	expect(r.vencidos.map((p) => p.nombre)).toEqual(['Arriendo']);
	expect(r.proximos.map((p) => p.nombre)).toEqual(['Consumo', 'Visa']);
	expect(r.cantidad).toBe(6);
	expect(r.falta).toBe(1_250_000);
});

test('texto del vencimiento relativo a hoy', () => {
	expect(textoVence('2026-10-08', HOY)).toBe('Venció hace 2 días');
	expect(textoVence('2026-10-09', HOY)).toBe('Venció ayer');
	expect(textoVence(HOY, HOY)).toBe('Vence hoy');
	expect(textoVence('2026-10-11', HOY)).toBe('Vence mañana');
	expect(textoVence('2026-10-15', HOY)).toBe('Vence en 5 días');
	expect(textoVence(null, HOY)).toBe('Sin fecha');
});

test('próxima facturación: la informada o la última más un mes, solo si no pasó', () => {
	const base = { banco: 'banco_demo', tipo: 'tarjeta', nombre: 'Visa' } as DeudaProducto;
	expect(proximaFacturacion([{ ...base, fecha_proxima_facturacion: '2026-10-28' }], HOY)).toEqual({ 'tarjeta:banco_demo:Visa': '2026-10-28' });
	expect(proximaFacturacion([{ ...base, fecha_facturacion: '2026-09-30' }], HOY)).toEqual({ 'tarjeta:banco_demo:Visa': '2026-10-30' });
	expect(proximaFacturacion([{ ...base, fecha_facturacion: '2026-08-20' }], HOY)).toEqual({});
	expect(proximaFacturacion([{ ...base, tipo: 'consumo', fecha_proxima_facturacion: '2026-10-28' }], HOY)).toEqual({});
});
