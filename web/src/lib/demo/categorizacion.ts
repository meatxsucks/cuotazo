// Réplica en TypeScript de las vistas de 0014_categorizacion_y_cuotas.sql para el modo demo
import type {
	CategoriaSugerida,
	CategorizacionPendiente,
	CompraEnCuotas,
	GastoDiario,
	Movimiento,
	MovimientoCategorizado,
	TipoFlujo
} from '$lib/datos/tipos';
import { diasEntre, mesDe } from '$lib/fechas';

export interface Correcciones {
	/** movimiento_id → categoría */
	movimientos: Record<string, string>;
	/** comercio_clave → categoría */
	comercios: Record<string, string>;
	/** movimiento_id → cuotas declaradas */
	cuotas: Record<string, number>;
}

const SUFIJO = / (CUOTA COMERCIO|N CUOTAS PRECIO CONTADO|COMPRAS? (NORMAL|NACIONAL POR INTERNET|INT EN MONEDA NACIONAL|INTERNACIONAL|DE BENCINA|P A T))$/;
const PREFIJO = /^(COMPRA (EN )?CUOTAS( SIN INTERES)?|CUOTAS( SIN INTERES)?|COMPRA|MP|MERPAGO|DLOCAL) /;

/** Igual que finanzas.comercio_clave */
export function comercioClave(comercio: string | null, glosa: string): string | null {
	const base = (comercio?.trim() || glosa).toUpperCase();
	const limpio = base
		.replace(/[^A-Z0-9ÁÉÍÓÚÜÑ]+/g, ' ')
		.replace(/(^| )[0-9]+(?= |$)/g, ' ')
		.replace(/\s+/g, ' ')
		.trim()
		.replace(SUFIJO, '')
		.replace(PREFIJO, '');
	return limpio || null;
}

const INGRESOS = new Set(['ingresos_sueldo', 'ingresos_otros']);

/** Igual que finanzas.flujo_de_categoria */
export function flujoDeCategoria(categoria: string, flujo: TipoFlujo, monto: number, productoTipo: string): TipoFlujo {
	if (categoria === 'transferencia_interna') return 'transferencia_interna';
	if (categoria === 'pago_tarjeta_credito' || categoria === 'pago_credito')
		return monto < 0 && productoTipo !== 'tarjeta' ? 'pago_deuda' : 'transferencia_interna';
	if (INGRESOS.has(categoria)) return 'ingreso';
	if (categoria === 'intereses_comisiones_impuestos' && flujo === 'interes_comision') return 'interes_comision';
	return 'gasto';
}

function declarable(m: Movimiento): boolean {
	return (
		m.producto_tipo === 'tarjeta' &&
		m.tipo_flujo === 'gasto' &&
		m.monto < 0 &&
		(m.cuotas_total ?? 1) <= 1 &&
		(m.estado === 'no_facturado' || m.estado === 'pendiente')
	);
}

/** Corrección del movimiento > regla del comercio (solo gastos) > banco; cuotas declaradas como cuota 1 de N */
export function categorizar(movimientos: Movimiento[], c: Correcciones): MovimientoCategorizado[] {
	return movimientos.map((m) => {
		const clave = comercioClave(m.comercio, m.glosa);
		const propia = c.movimientos[m.movimiento_id];
		const regla = clave && m.tipo_flujo === 'gasto' ? c.comercios[clave] : undefined;
		const reglaValida = regla && !(INGRESOS.has(regla) && m.monto < 0) ? regla : undefined;
		const elegida = propia ?? reglaValida;
		const cuotas = declarable(m) ? (c.cuotas[m.movimiento_id] ?? null) : null;
		const enCuotas = cuotas != null && cuotas > 1;
		return {
			...m,
			categoria: elegida ?? m.categoria,
			tipo_flujo: !elegida || elegida === m.categoria ? m.tipo_flujo : flujoDeCategoria(elegida, m.tipo_flujo, m.monto, m.producto_tipo),
			monto: enCuotas ? Math.round(m.monto / cuotas) : m.monto,
			monto_total_compra: enCuotas ? -m.monto : m.monto_total_compra,
			cuota_actual: enCuotas ? 1 : m.cuota_actual,
			cuotas_total: enCuotas ? cuotas : m.cuotas_total,
			comercio_clave: clave,
			categoria_banco: m.categoria,
			tipo_flujo_banco: m.tipo_flujo,
			origen_categoria: propia ? 'movimiento' : reglaValida ? 'comercio' : 'banco',
			monto_banco: m.monto,
			cuotas_declaradas: cuotas,
			cuotas_por_declarar: cuotas == null && declarable(m) && /\bCUOTAS?\b/i.test(m.glosa)
		};
	});
}

export function gastoDiario(movimientos: Movimiento[]): GastoDiario[] {
	const gd = new Map<string, GastoDiario>();
	for (const m of movimientos) {
		if (m.tipo_flujo !== 'gasto' && m.tipo_flujo !== 'interes_comision') continue;
		const k = `${m.fecha_imputacion}|${m.categoria}`;
		const g = gd.get(k) ?? { fecha: m.fecha_imputacion, categoria: m.categoria, monto_gasto: 0, cantidad: 0 };
		g.monto_gasto -= m.monto;
		g.cantidad += 1;
		gd.set(k, g);
	}
	return [...gd.values()].sort((a, b) => a.fecha.localeCompare(b.fecha));
}

/** Primero la categoría que la persona ya usó en el comercio; si no, la más frecuente */
export function categoriasSugeridas(movs: MovimientoCategorizado[], c: Correcciones): CategoriaSugerida[] {
	const gastos = movs.filter((m) => m.comercio_clave && m.tipo_flujo === 'gasto');
	const manuales = new Map<string, Map<string, number>>();
	for (const m of movs) {
		const cat = c.movimientos[m.movimiento_id];
		if (!cat || cat === 'sin_categoria' || !m.comercio_clave) continue;
		const porCat = manuales.get(m.comercio_clave) ?? new Map<string, number>();
		porCat.set(cat, (porCat.get(cat) ?? 0) + 1);
		manuales.set(m.comercio_clave, porCat);
	}
	const frecuentes = new Map<string, Map<string, number>>();
	for (const m of gastos) {
		if (m.categoria === 'sin_categoria') continue;
		const porCat = frecuentes.get(m.comercio_clave!) ?? new Map<string, number>();
		porCat.set(m.categoria, (porCat.get(m.categoria) ?? 0) + 1);
		frecuentes.set(m.comercio_clave!, porCat);
	}
	const mejor = (x: Map<string, number> | undefined) =>
		x ? [...x.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))[0] : undefined;
	const filas: CategoriaSugerida[] = [];
	for (const m of gastos) {
		if (m.categoria !== 'sin_categoria') continue;
		const manual = mejor(manuales.get(m.comercio_clave!));
		const frecuente = mejor(frecuentes.get(m.comercio_clave!));
		const elegida = manual ?? frecuente;
		if (!elegida) continue;
		filas.push({ movimiento_id: m.movimiento_id, comercio_clave: m.comercio_clave!, categoria: elegida[0], fuente: manual ? 'movimiento' : 'frecuente', veces: elegida[1] });
	}
	return filas;
}

export function categorizacionPendiente(movs: MovimientoCategorizado[], sugeridas: CategoriaSugerida[]): CategorizacionPendiente[] {
	const conSugerencia = new Set(sugeridas.map((s) => s.movimiento_id));
	const porMes = new Map<string, CategorizacionPendiente>();
	for (const m of movs) {
		const sin = m.categoria === 'sin_categoria';
		if (m.tipo_flujo !== 'gasto' || (!sin && !m.cuotas_por_declarar)) continue;
		const mes = mesDe(m.fecha_imputacion);
		const p = porMes.get(mes) ?? { mes, cantidad: 0, monto: 0, con_sugerencia: 0, cuotas_por_declarar: 0, monto_cuotas_por_declarar: 0 };
		if (sin) {
			p.cantidad++;
			p.monto -= m.monto;
			if (conSugerencia.has(m.movimiento_id)) p.con_sugerencia++;
		}
		if (m.cuotas_por_declarar) {
			p.cuotas_por_declarar++;
			p.monto_cuotas_por_declarar -= m.monto;
		}
		porMes.set(mes, p);
	}
	return [...porMes.values()].sort((a, b) => b.mes.localeCompare(a.mes));
}

/** Agrupa las filas de cada compra en cuotas (misma tarjeta, comercio, monto, cuotas e instancia, fechas a ≤ 3 días) y toma la última publicada */
export function comprasEnCuotas(movs: MovimientoCategorizado[]): CompraEnCuotas[] {
	const porId = (a: MovimientoCategorizado, b: MovimientoCategorizado) => a.movimiento_id.localeCompare(b.movimiento_id);
	// Filas idénticas en fecha, cuota e imputación son compras distintas: instancia 1, 2, …
	const vistas = new Map<string, number>();
	const filas = movs
		.filter((m) => m.producto_tipo === 'tarjeta' && m.monto < 0 && (m.cuotas_total ?? 0) > 1 && m.comercio_clave)
		.sort(porId)
		.map((m) => {
			const compra = Math.abs(m.monto_total_compra ?? m.monto * (m.cuotas_total ?? 1));
			const igual = [m.banco, m.producto_nombre, m.comercio_clave, compra, m.cuotas_total, m.fecha, m.cuota_actual, m.fecha_imputacion].join('|');
			const instancia = (vistas.get(igual) ?? 0) + 1;
			vistas.set(igual, instancia);
			return { m, compra, instancia };
		})
		.sort((a, b) => a.m.fecha.localeCompare(b.m.fecha) || (a.m.cuota_actual ?? 0) - (b.m.cuota_actual ?? 0) || porId(a.m, b.m));
	const grupos: { clave: string; hasta: string; desde: string; filas: MovimientoCategorizado[]; compra: number; instancia: number }[] = [];
	for (const { m, compra, instancia } of filas) {
		const clave = `${m.banco}|${m.producto_nombre}|${m.comercio_clave}|${compra}|${m.cuotas_total}|${instancia}`;
		const g = grupos.findLast((x) => x.clave === clave);
		if (g && diasEntre(g.hasta, m.fecha) <= 3) {
			g.filas.push(m);
			g.hasta = m.fecha;
		} else grupos.push({ clave, desde: m.fecha, hasta: m.fecha, filas: [m], compra, instancia });
	}
	return grupos.map((g) => {
		const u = [...g.filas].sort(
			(a, b) =>
				(b.cuota_actual ?? 0) - (a.cuota_actual ?? 0) ||
				Number(b.estado === 'facturado') - Number(a.estado === 'facturado') ||
				b.fecha_imputacion.localeCompare(a.fecha_imputacion) ||
				a.movimiento_id.localeCompare(b.movimiento_id)
		)[0];
		const total = u.cuotas_total ?? 1;
		const restantes = Math.max(total - (u.cuota_actual ?? 0) + (u.estado === 'no_facturado' || u.estado === 'pendiente' ? 1 : 0), 0);
		const cuota = Math.abs(u.monto);
		return {
			banco: u.banco,
			producto_nombre: u.producto_nombre,
			comercio_clave: u.comercio_clave!,
			comercio: u.comercio,
			categoria: u.categoria,
			monto_compra: g.compra,
			fecha_desde: g.desde,
			fecha_hasta: g.hasta,
			movimiento_id: u.movimiento_id,
			estado: u.estado,
			ultima_imputacion: u.fecha_imputacion,
			cuota,
			cuota_actual: u.cuota_actual,
			cuotas_total: total,
			declarada: u.cuotas_declaradas != null,
			cuotas_restantes: restantes,
			saldo: u.cuotas_declaradas != null ? Math.round((g.compra * restantes) / total) : cuota * restantes,
			instancia: g.instancia,
			movimientos: [...g.filas]
				.sort((a, b) => a.fecha_imputacion.localeCompare(b.fecha_imputacion) || a.movimiento_id.localeCompare(b.movimiento_id))
				.map((m) => m.movimiento_id)
		};
	});
}
