// Mis pagos del ciclo: orden por fecha, estado visible, totales y agrupación por tipo
import type { DeudaProducto, PagoCiclo } from './datos/tipos';
import { conDia, diasEntre, mesDe, sumarMeses } from './fechas';

export type EstadoDeber = 'pagado' | 'minimo' | 'vencido' | 'pendiente';
export type TipoDeber = 'fijos' | 'creditos' | 'tarjetas';

export const TIPOS_DEBER: { tipo: TipoDeber; nombre: string }[] = [
	{ tipo: 'fijos', nombre: 'Fijos' },
	{ tipo: 'creditos', nombre: 'Créditos' },
	{ tipo: 'tarjetas', nombre: 'Tarjetas' }
];

export function tipoDeber(origen: string): TipoDeber {
	if (origen === 'tarjeta' || origen === 'linea') return 'tarjetas';
	if (origen === 'pago_fijo') return 'fijos';
	return 'creditos';
}

/** Vencido = queda algo por pagar y la fecha ya pasó; el mínimo vencido no cuenta porque el resto pasa al próximo estado */
export function estadoDeber(p: PagoCiclo, hoy: string): EstadoDeber {
	if (p.estado === 'pagado') return 'pagado';
	if (p.por_pagar > 0 && p.fecha != null && p.fecha < hoy) return 'vencido';
	return p.estado === 'minimo' ? 'minimo' : 'pendiente';
}

/** Lo que se ve como monto: lo que falta si queda algo, si no lo que salió de la caja */
export function montoDeber(p: PagoCiclo): number {
	return p.por_pagar > 0 ? p.por_pagar : p.comprometido;
}

/** Por fecha de vencimiento; sin fecha al final; a igual fecha por nombre */
export function ordenarDeberes<T extends Pick<PagoCiclo, 'fecha' | 'nombre'>>(pagos: T[]): T[] {
	return [...pagos].sort((a, b) => (a.fecha ?? '9').localeCompare(b.fecha ?? '9') || a.nombre.localeCompare(b.nombre));
}

export interface TotalesDeberes {
	total: number;
	pagado: number;
	falta: number;
}

export function totalesDeberes(pagos: Pick<PagoCiclo, 'comprometido' | 'por_pagar'>[]): TotalesDeberes {
	const total = pagos.reduce((t, p) => t + p.comprometido, 0);
	const falta = pagos.reduce((t, p) => t + p.por_pagar, 0);
	return { total, pagado: Math.max(total - falta, 0), falta };
}

export interface GrupoDeberes extends TotalesDeberes {
	tipo: TipoDeber;
	nombre: string;
	filas: PagoCiclo[];
}

export function agruparDeberes(pagos: PagoCiclo[]): GrupoDeberes[] {
	return TIPOS_DEBER.map(({ tipo, nombre }) => {
		const filas = ordenarDeberes(pagos.filter((p) => tipoDeber(p.origen) === tipo));
		return { tipo, nombre, filas, ...totalesDeberes(filas) };
	}).filter((g) => g.filas.length);
}

export interface ResumenDeberes extends TotalesDeberes {
	vencidos: PagoCiclo[];
	proximos: PagoCiclo[];
	cantidad: number;
}

/** Para el Resumen: lo vencido primero y luego los próximos vencimientos que faltan pagar */
export function resumenDeberes(pagos: PagoCiclo[], hoy: string, cuantos = 3): ResumenDeberes {
	const orden = ordenarDeberes(pagos);
	const vencidos = orden.filter((p) => estadoDeber(p, hoy) === 'vencido');
	const proximos = orden.filter((p) => p.por_pagar > 0 && estadoDeber(p, hoy) !== 'vencido').slice(0, cuantos);
	return { ...totalesDeberes(pagos), vencidos, proximos, cantidad: pagos.length };
}

/** Texto corto del vencimiento relativo a hoy */
export function textoVence(fecha: string | null, hoy: string): string {
	if (!fecha) return 'Sin fecha';
	const n = diasEntre(hoy, fecha);
	if (n < -1) return `Venció hace ${-n} días`;
	if (n === -1) return 'Venció ayer';
	if (n === 0) return 'Vence hoy';
	if (n === 1) return 'Vence mañana';
	return `Vence en ${n} días`;
}

/**
 * Fecha en que se factura cada tarjeta, por clave de pagos_ciclo: la próxima facturación informada o la última más un mes.
 * Si esa fecha ya pasó no se sabe cuándo se confirma y no se incluye.
 */
export function proximaFacturacion(deudas: DeudaProducto[], hoy: string): Record<string, string> {
	const fechas: Record<string, string> = {};
	for (const d of deudas) {
		if (d.tipo !== 'tarjeta') continue;
		const ultima = d.fecha_facturacion;
		const f = d.fecha_proxima_facturacion ?? (ultima ? conDia(sumarMeses(mesDe(ultima), 1), Number(ultima.slice(8))) : null);
		if (f && f >= hoy) fechas[`tarjeta:${d.banco}:${d.nombre}`] = f;
	}
	return fechas;
}
