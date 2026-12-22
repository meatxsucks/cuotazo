// Lógica pura de la pantalla Categorizar y del editor de categoría de un movimiento
import { CATEGORIAS } from '$lib/categorias';
import type { CategoriaSugerida, CategorizacionPendiente, MovimientoCategorizado, OrigenCategoria } from '$lib/datos/tipos';

export const NOMBRES_ORIGEN: Record<OrigenCategoria, string> = {
	banco: 'Del banco',
	movimiento: 'Corregida',
	comercio: 'Regla del comercio'
};

const INGRESOS = new Set(['ingresos_sueldo', 'ingresos_otros']);
const IDS = new Set(CATEGORIAS.map((c) => c.id));

export const MAX_CUOTAS = 60;
/** Botones rápidos del selector de cuotas; el resto va en la lista */
export const CUOTAS_RAPIDAS = [1, 3, 6, 12];

/** Categorías que se pueden elegir para un movimiento: sin "Sin categoría" y sin ingresos en un cargo */
export function categoriasPara(monto: number) {
	return CATEGORIAS.filter((c) => c.id !== 'sin_categoria' && !(monto < 0 && INGRESOS.has(c.id)));
}

/** Categoría válida para guardar; null si no es del catálogo o es "Sin categoría" */
export function categoriaValida(v: unknown): string | null {
	const t = String(v ?? '');
	return IDS.has(t) && t !== 'sin_categoria' ? t : null;
}

/** Número de cuotas declarable (1 a 60); null si no es válido */
export function leerCuotas(v: unknown): number | null {
	const t = String(v ?? '').trim();
	if (!/^\d{1,2}$/.test(t)) return null;
	const n = Number(t);
	return n >= 1 && n <= MAX_CUOTAS ? n : null;
}

/** Cuota mensual de una compra de `total` en `n` cuotas */
export function cuotaMensual(total: number, n: number): number {
	return Math.round(Math.abs(total) / Math.max(1, n));
}

/** Una regla de comercio solo aplica a gastos del banco con comercio reconocible */
export function admiteRegla(m: Pick<MovimientoCategorizado, 'comercio_clave' | 'tipo_flujo_banco'>): boolean {
	return !!m.comercio_clave && m.tipo_flujo_banco === 'gasto';
}

export interface Pendiente {
	m: MovimientoCategorizado;
	sugerida: CategoriaSugerida | null;
	/** movimientos pendientes del mismo comercio en la lista, incluido este */
	delComercio: number;
}

/** Une los pendientes con su sugerencia y los ordena: primero los comercios con más pendientes, luego por fecha */
export function armarPendientes(movs: MovimientoCategorizado[], sugeridas: CategoriaSugerida[]): Pendiente[] {
	const porId = new Map(sugeridas.map((s) => [s.movimiento_id, s]));
	const cuenta = new Map<string, number>();
	for (const m of movs) if (m.comercio_clave) cuenta.set(m.comercio_clave, (cuenta.get(m.comercio_clave) ?? 0) + 1);
	return movs
		.map((m) => ({ m, sugerida: porId.get(m.movimiento_id) ?? null, delComercio: m.comercio_clave ? (cuenta.get(m.comercio_clave) ?? 1) : 1 }))
		.sort(
			(a, b) =>
				b.delComercio - a.delComercio ||
				(a.m.comercio_clave ?? '').localeCompare(b.m.comercio_clave ?? '') ||
				b.m.fecha_imputacion.localeCompare(a.m.fecha_imputacion) ||
				a.m.movimiento_id.localeCompare(b.m.movimiento_id)
		);
}

export interface ResumenPendiente {
	/** sin categoría del mes elegido */
	mes: number;
	/** compras en cuotas sin número de cuotas, de cualquier mes */
	cuotas: number;
	/** otros meses con gastos sin categoría, del más reciente al más antiguo */
	otrosMeses: { mes: string; cantidad: number }[];
}

export function resumenPendiente(pendiente: CategorizacionPendiente[] | null, mes: string): ResumenPendiente {
	const filas = pendiente ?? [];
	return {
		mes: filas.find((p) => p.mes === mes)?.cantidad ?? 0,
		cuotas: filas.reduce((s, p) => s + p.cuotas_por_declarar, 0),
		otrosMeses: filas
			.filter((p) => p.mes !== mes && p.cantidad > 0)
			.map((p) => ({ mes: p.mes, cantidad: p.cantidad }))
			.sort((a, b) => b.mes.localeCompare(a.mes))
	};
}

/** Contador del menú: sin categoría del mes en curso + cuotas por declarar */
export function contadorMenu(pendiente: CategorizacionPendiente[] | null, mesHoy: string): number {
	const r = resumenPendiente(pendiente, mesHoy);
	return r.mes + r.cuotas;
}

// Operaciones para deshacer el último cambio; viajan en un campo oculto del formulario
export type OperacionDeshacer =
	| { t: 'mov'; id: string; cat: string | null }
	| { t: 'com'; clave: string; cat: string | null }
	| { t: 'cuotas'; id: string; n: number | null };

/** Lee y valida las operaciones de deshacer; [] si algo no calza */
export function leerOperaciones(json: unknown): OperacionDeshacer[] {
	let lista: unknown;
	try {
		lista = JSON.parse(String(json ?? ''));
	} catch {
		return [];
	}
	if (!Array.isArray(lista) || !lista.length || lista.length > 3) return [];
	const ops: OperacionDeshacer[] = [];
	for (const o of lista as Record<string, unknown>[]) {
		const cat = o?.cat == null ? null : categoriaValida(o.cat);
		if (o?.cat != null && cat == null) return [];
		if (o?.t === 'mov' && typeof o.id === 'string' && o.id) ops.push({ t: 'mov', id: o.id, cat });
		else if (o?.t === 'com' && typeof o.clave === 'string' && o.clave) ops.push({ t: 'com', clave: o.clave.slice(0, 200), cat });
		else if (o?.t === 'cuotas' && typeof o.id === 'string' && o.id && (o.n == null || leerCuotas(o.n) != null))
			ops.push({ t: 'cuotas', id: o.id, n: o.n == null ? null : Number(o.n) });
		else return [];
	}
	return ops;
}

export interface CambioCategoria {
	movimientoId: string;
	categoria: string;
	/** aplicar a todos los movimientos del comercio (regla) */
	todos: boolean;
	comercioClave: string | null;
	/** corrección propia que tenía el movimiento, si tenía */
	corregidaAntes: string | null;
	/** regla que tenía el comercio, si tenía */
	reglaAntes: string | null;
}

/** Qué escrituras hace un cambio de categoría y cuáles lo deshacen */
export function planCambio(c: CambioCategoria): { hacer: OperacionDeshacer[]; deshacer: OperacionDeshacer[] } {
	if (c.todos && c.comercioClave) {
		const hacer: OperacionDeshacer[] = [{ t: 'com', clave: c.comercioClave, cat: c.categoria }];
		const deshacer: OperacionDeshacer[] = [{ t: 'com', clave: c.comercioClave, cat: c.reglaAntes }];
		// La corrección propia manda sobre la regla: se quita para que este también tome la regla
		if (c.corregidaAntes) {
			hacer.push({ t: 'mov', id: c.movimientoId, cat: null });
			deshacer.push({ t: 'mov', id: c.movimientoId, cat: c.corregidaAntes });
		}
		return { hacer, deshacer };
	}
	return {
		hacer: [{ t: 'mov', id: c.movimientoId, cat: c.categoria }],
		deshacer: [{ t: 'mov', id: c.movimientoId, cat: c.corregidaAntes }]
	};
}
