// Réplica en TypeScript de las vistas de 0015–0017 (topes, comprometido, plan de deudas y avisos) para el modo demo
import type {
	Aviso,
	CajaResumen,
	CategorizacionPendiente,
	CompraEnCuotas,
	ComprometidoProximo,
	ComprometidoProximoResumen,
	DeudaCuotaMes,
	DeudaManual,
	DeudaProducto,
	EstadoTopeGasto,
	GastoDiario,
	MovimientoCategorizado,
	OrigenPlanDeuda,
	PagoCiclo,
	PagoFijo,
	PlanDeudaItem,
	PlanDeudaResumen,
	TopeGasto,
	TopeGastoHoy
} from '$lib/datos/tipos';
import { diasEntre, mesDe, sumarMeses } from '$lib/fechas';
import { equivalenteDiario, montoMensual, periodoEnCurso } from '$lib/topes';

export interface PlanDemo {
	plan_deuda_id: string;
	orden: number;
	origen: OrigenPlanDeuda;
	nombre: string | null;
	banco: string | null;
	producto_tipo: string | null;
	producto_nombre: string | null;
	comercio_clave: string | null;
	monto_compra: number | null;
	cuotas_total: number | null;
	instancia: number | null;
	fecha: string | null;
	deuda_manual_id: string | null;
	saldo_inicial: number;
	agregado: string;
}

const suma = (xs: number[]) => xs.reduce((s, x) => s + x, 0);

export function estadoTopes(topes: TopeGasto[], gasto: GastoDiario[], hoy: string): EstadoTopeGasto[] {
	const filas: EstadoTopeGasto[] = topes
		.filter((t) => t.activo)
		.map((t) => {
			const { inicio, fin } = periodoEnCurso(t.periodo, hoy);
			const del = gasto.filter((g) => g.fecha >= inicio && g.fecha <= hoy && t.categorias.includes(g.categoria));
			const gastado = suma(del.map((g) => g.monto_gasto));
			const diasPeriodo = diasEntre(inicio, fin) + 1;
			const transcurridos = diasEntre(inicio, hoy) + 1;
			const proporcional = Math.round((t.monto * transcurridos) / diasPeriodo);
			return {
				tope_id: t.tope_id,
				nombre: t.nombre,
				periodo: t.periodo,
				categorias: [...t.categorias],
				monto: t.monto,
				inicio,
				fin,
				dias_periodo: diasPeriodo,
				dias_transcurridos: transcurridos,
				gastado,
				cantidad: suma(del.map((g) => g.cantidad)),
				restante: t.monto - gastado,
				porcentaje: Math.round((1000 * gastado) / t.monto) / 10,
				proporcional,
				ritmo: gastado - proporcional,
				equivalente_diario: equivalenteDiario(t.monto, t.periodo),
				estado: (gastado > t.monto ? 'excedido' : t.periodo !== 'dia' && gastado > proporcional ? 'sobre_ritmo' : 'ok') as EstadoTopeGasto['estado'],
				orden: t.orden
			};
		})
		.sort((a, b) => a.orden - b.orden);
	const mes = periodoEnCurso('mes', hoy);
	const sin = gasto.filter((g) => g.fecha >= mes.inicio && g.fecha <= hoy && g.categoria === 'sin_categoria');
	filas.push({
		tope_id: null,
		nombre: 'Sin categoría',
		periodo: 'mes',
		categorias: ['sin_categoria'],
		monto: null,
		inicio: mes.inicio,
		fin: mes.fin,
		dias_periodo: diasEntre(mes.inicio, mes.fin) + 1,
		dias_transcurridos: diasEntre(mes.inicio, hoy) + 1,
		gastado: suma(sin.map((g) => g.monto_gasto)),
		cantidad: suma(sin.map((g) => g.cantidad)),
		restante: null,
		porcentaje: null,
		proporcional: null,
		ritmo: null,
		equivalente_diario: null,
		estado: 'sin_categoria',
		orden: 2147483647
	});
	return filas;
}

/** Gasto variable de hoy: sin cuotas de compras anteriores, fijos ni intereses (vista gasto_dia) */
export function topeHoy(topes: TopeGasto[], movs: MovimientoCategorizado[], pagosFijos: PagoFijo[], hoy: string): TopeGastoHoy {
	const activos = topes.filter((t) => t.activo);
	const referencia = Math.round(suma(activos.map((t) => t.monto / { dia: 1, semana: 7, mes: 30, anio: 365 }[t.periodo])));
	const deHoy = movs.filter((m) => m.fecha_imputacion === hoy && (m.tipo_flujo === 'gasto' || m.tipo_flujo === 'interes_comision'));
	const fijo = (m: MovimientoCategorizado) =>
		(m.categoria === 'vivienda_servicios' && /HIPOTEC|DIVIDENDO/i.test(m.glosa)) ||
		pagosFijos.some((f) => f.activo && f.categoria === m.categoria && f.monto === Math.abs(m.monto));
	const variable = deHoy.filter((m) => m.tipo_flujo === 'gasto' && (m.cuota_actual ?? 1) <= 1 && !fijo(m));
	const gastoHoy = -suma(variable.map((m) => m.monto));
	return {
		hoy,
		referencia_diaria: referencia,
		gasto_hoy: gastoHoy,
		restante_hoy: referencia - gastoHoy,
		gasto_total_hoy: -suma(deHoy.map((m) => m.monto)),
		sin_categoria_hoy: -suma(deHoy.filter((m) => m.categoria === 'sin_categoria').map((m) => m.monto)),
		topes: activos.length
	};
}

export interface Estimacion {
	contado_sin_facturar: number;
	cuotas_nuevas: number;
	cuotas_tarjeta: number;
	saldo_vencido: number;
	estimado: number;
}

/** Estimación del próximo estado de cada tarjeta (vista estimacion_tarjeta), por clave de pagos_ciclo */
export function estimacionTarjetas(deudas: DeudaProducto[], movs: MovimientoCategorizado[], cuotas: DeudaCuotaMes[], hoy: string): Map<string, Estimacion> {
	const r = new Map<string, Estimacion>();
	for (const d of deudas) {
		if (d.tipo !== 'tarjeta' || !d.proximo_vencimiento || !d.monto_facturado || !d.fecha_facturacion) continue;
		const cargos = movs.filter(
			(m) => m.producto_tipo === 'tarjeta' && m.banco === d.banco && m.producto_nombre === d.nombre && m.monto < 0 && m.fecha > d.fecha_facturacion!
		);
		const contado = -suma(cargos.filter((m) => (m.cuotas_total ?? 1) <= 1).map((m) => m.monto));
		const nuevas = -suma(cargos.filter((m) => (m.cuotas_declaradas ?? 0) > 1).map((m) => m.monto));
		const mesCuotas = sumarMeses(mesDe(d.proximo_vencimiento), 1);
		const cuotasMes = suma(cuotas.filter((c) => c.tipo === 'tarjeta' && c.banco === d.banco && c.nombre === d.nombre && c.mes === mesCuotas).map((c) => c.monto));
		const vencido = d.proximo_vencimiento <= hoy ? Math.max(d.monto_facturado - (d.monto_pagado ?? 0), 0) : 0;
		r.set(`tarjeta:${d.banco}:${d.nombre}`, {
			contado_sin_facturar: contado,
			cuotas_nuevas: nuevas,
			cuotas_tarjeta: cuotasMes,
			saldo_vencido: vencido,
			estimado: Math.round(contado + nuevas + cuotasMes + vencido)
		});
	}
	return r;
}

export function comprometidoProximo(pagos: PagoCiclo[], estimaciones: Map<string, Estimacion>): ComprometidoProximo[] {
	return pagos
		.filter((p) => !p.en_curso)
		.map((p) => {
			const e = p.origen === 'tarjeta' && p.estimado ? estimaciones.get(p.clave) : undefined;
			return {
				ciclo: p.ciclo,
				ciclo_inicio: p.ciclo_inicio,
				ciclo_fin: p.ciclo_fin,
				clave: p.clave,
				origen: p.origen,
				nombre: p.nombre,
				acreedor: p.acreedor,
				fecha: p.fecha,
				monto: p.monto,
				por_pagar: p.por_pagar,
				estimado: p.estimado,
				contado_sin_facturar: e?.contado_sin_facturar ?? null,
				cuotas_nuevas: e?.cuotas_nuevas ?? null,
				cuotas_tarjeta: e?.cuotas_tarjeta ?? null,
				saldo_vencido: e?.saldo_vencido ?? null
			};
		});
}

export function comprometidoResumen(items: ComprometidoProximo[], ingreso: number | null): ComprometidoProximoResumen | null {
	if (!items.length) return null;
	const total = suma(items.map((i) => i.monto));
	const de = (origen: string, estimado?: boolean) =>
		suma(items.filter((i) => i.origen === origen && (estimado == null || i.estimado === estimado)).map((i) => i.monto));
	return {
		ciclo: items[0].ciclo,
		ciclo_inicio: items[0].ciclo_inicio,
		ciclo_fin: items[0].ciclo_fin,
		total,
		tarjetas_facturadas: de('tarjeta', false),
		tarjetas_estimadas: de('tarjeta', true),
		contado_sin_facturar: suma(items.map((i) => i.contado_sin_facturar ?? 0)),
		cuotas_tarjeta: suma(items.map((i) => i.cuotas_tarjeta ?? 0)),
		cuotas_nuevas: suma(items.map((i) => i.cuotas_nuevas ?? 0)),
		saldo_vencido: suma(items.map((i) => i.saldo_vencido ?? 0)),
		creditos: de('credito'),
		dividendo: de('dividendo'),
		pagos_fijos: de('pago_fijo'),
		deudas_manuales: de('deuda_manual'),
		por_pagar: suma(items.map((i) => i.por_pagar)),
		ingreso_referencia: ingreso,
		margen: ingreso == null ? null : ingreso - total
	};
}

export function planDeudaEstado(plan: PlanDemo[], deudas: DeudaProducto[], compras: CompraEnCuotas[], manuales: DeudaManual[]): PlanDeudaItem[] {
	const ordenados = [...plan].sort((a, b) => a.orden - b.orden || a.agregado.localeCompare(b.agregado));
	const items = ordenados.map((p, i) => {
		let fuente: { nombre: string; saldo: number | null; cuota: number | null; restantes: number | null; tasa: number | null } | null = null;
		if (p.origen === 'producto') {
			const d = deudas.find((x) => x.banco === p.banco && x.tipo === p.producto_tipo && x.nombre === p.producto_nombre);
			if (d)
				fuente = {
					nombre: d.nombre,
					saldo: d.saldo_deuda_clp,
					cuota: d.tipo === 'tarjeta' ? d.pago_minimo : d.moneda === 'CLP' ? d.valor_cuota : null,
					restantes: d.cuotas_total != null ? Math.max(d.cuotas_total - (d.cuotas_pagadas ?? 0), 0) : null,
					tasa: d.tasa_mensual
				};
		} else if (p.origen === 'compra') {
			const c = compras
				.filter((x) => x.banco === p.banco && x.producto_nombre === p.producto_nombre && x.comercio_clave === p.comercio_clave && x.monto_compra === p.monto_compra)
				.filter((x) => diasEntre(x.fecha_desde, p.fecha!) >= -3 && diasEntre(p.fecha!, x.fecha_hasta) >= -3)
				.sort(
					(a, b) =>
						Number(b.cuotas_total === p.cuotas_total) - Number(a.cuotas_total === p.cuotas_total) ||
						Number(b.instancia === p.instancia) - Number(a.instancia === p.instancia) ||
						Math.abs(diasEntre(p.fecha!, a.fecha_hasta)) - Math.abs(diasEntre(p.fecha!, b.fecha_hasta)) ||
						a.movimiento_id.localeCompare(b.movimiento_id)
				)[0];
			if (c) fuente = { nombre: c.comercio ?? c.comercio_clave, saldo: c.saldo, cuota: c.cuota, restantes: c.cuotas_restantes, tasa: null };
		} else {
			const m = manuales.find((x) => x.deuda_manual_id === p.deuda_manual_id);
			if (m) fuente = { nombre: m.nombre, saldo: m.saldo, cuota: m.cuota_fija ?? m.cuota_minima, restantes: m.cuotas_restantes, tasa: m.tasa_mensual };
		}
		const saldo = fuente?.saldo ?? null;
		const avance =
			saldo == null
				? null
				: p.saldo_inicial === 0
					? saldo === 0
						? 100
						: 0
					: Math.min(Math.max(Math.round((1000 * (p.saldo_inicial - saldo)) / p.saldo_inicial) / 10, 0), 100);
		return {
			plan_deuda_id: p.plan_deuda_id,
			posicion: i + 1,
			orden: p.orden,
			origen: p.origen,
			nombre: p.nombre ?? fuente?.nombre ?? p.producto_nombre ?? '',
			banco: p.banco,
			producto_tipo: p.producto_tipo,
			producto_nombre: p.producto_nombre,
			comercio_clave: p.comercio_clave,
			monto_compra: p.monto_compra,
			fecha: p.fecha,
			deuda_manual_id: p.deuda_manual_id,
			saldo_inicial: p.saldo_inicial,
			saldo: saldo == null ? null : Math.round(saldo),
			pagado: saldo == null ? null : Math.max(p.saldo_inicial - Math.round(saldo), 0),
			avance_porcentaje: avance,
			cuota_mensual: fuente?.cuota == null ? null : Math.round(fuente.cuota),
			cuotas_restantes: fuente?.restantes ?? null,
			tasa_mensual: fuente?.tasa ?? null,
			estado: 'en_cola' as PlanDeudaItem['estado'],
			cuotas_total: p.cuotas_total,
			instancia: p.instancia
		};
	});
	const meta = items.find((i) => (i.saldo ?? 0) > 0);
	for (const i of items) i.estado = i.saldo == null ? 'no_encontrada' : i === meta ? 'meta' : i.saldo <= 0 ? 'saldada' : 'en_cola';
	return items;
}

export function planDeudaResumen(
	items: PlanDeudaItem[],
	ingreso: number | null,
	pagosEnCurso: PagoCiclo[],
	topes: TopeGasto[],
	colchon: { objetivo: number | null; actual: number }
): PlanDeudaResumen {
	const meta = items.find((i) => i.estado === 'meta') ?? null;
	const vigentes = items.filter((i) => i.saldo != null);
	const saldo = suma(vigentes.map((i) => i.saldo!));
	const inicial = suma(vigentes.map((i) => i.saldo_inicial));
	const pagos = suma(pagosEnCurso.map((p) => p.comprometido));
	const topesMes = Math.round(suma(topes.filter((t) => t.activo).map((t) => montoMensual(t.monto, t.periodo))));
	const sobrante = ingreso == null ? null : ingreso - pagos - topesMes;
	const sugerido = sobrante == null ? null : Math.max(sobrante, 0);
	return {
		meta_id: meta?.plan_deuda_id ?? null,
		meta_nombre: meta?.nombre ?? null,
		meta_origen: meta?.origen ?? null,
		meta_saldo: meta?.saldo ?? null,
		meta_saldo_inicial: meta?.saldo_inicial ?? null,
		meta_pagado: meta?.pagado ?? null,
		meta_avance_porcentaje: meta?.avance_porcentaje ?? null,
		meta_cuota_mensual: meta?.cuota_mensual ?? null,
		deudas: items.length,
		deudas_saldadas: items.filter((i) => i.estado === 'saldada').length,
		saldo_plan: saldo,
		saldo_inicial_plan: inicial,
		avance_plan_porcentaje: inicial > 0 ? Math.min(Math.max(Math.round((1000 * (inicial - saldo)) / inicial) / 10, 0), 100) : null,
		ingreso_referencia: ingreso,
		pagos_ciclo: pagos,
		topes_mes: topesMes,
		sobrante,
		sobrante_sugerido: sugerido,
		abono_sugerido: meta?.saldo != null && sugerido != null ? Math.min(sugerido, meta.saldo) : null,
		colchon_objetivo: colchon.objetivo,
		colchon_actual: colchon.actual,
		colchon_falta: colchon.objetivo != null ? Math.max(colchon.objetivo - colchon.actual, 0) : null,
		colchon_porcentaje: colchon.objetivo ? Math.min(Math.round((1000 * colchon.actual) / colchon.objetivo) / 10, 100) : null
	};
}

export function avisos(e: {
	caja: CajaResumen | null;
	pagos: PagoCiclo[];
	topes: EstadoTopeGasto[];
	movs: MovimientoCategorizado[];
	pendiente: CategorizacionPendiente[];
	hoy: string;
}): Aviso[] {
	const r: Aviso[] = [];
	if (e.caja?.alerta_tarjeta_con_linea)
		r.push({ tipo: 'pago_con_linea', prioridad: 1, clave: `pago_con_linea:${e.caja.ciclo}`, nombre: null, monto: e.caja.monto_tarjeta_con_linea ?? null, cantidad: null, fecha: e.caja.ciclo_fin });
	for (const p of e.pagos)
		if (p.origen === 'tarjeta' && !p.estimado && p.estado === 'minimo')
			r.push({ tipo: 'pago_minimo', prioridad: 1, clave: `pago_minimo:${p.clave}:${p.ciclo}`, nombre: p.nombre, monto: Math.max(p.monto - p.pagado_banco, 0), cantidad: null, fecha: p.fecha });
	for (const t of e.topes)
		if (t.estado === 'excedido' && t.monto != null)
			r.push({ tipo: 'tope_excedido', prioridad: 2, clave: `tope_excedido:${t.tope_id}:${t.inicio}`, nombre: t.nombre, monto: t.gastado - t.monto, cantidad: t.cantidad, fecha: t.fin });
	const porDeclarar = e.movs.filter((m) => m.cuotas_por_declarar);
	if (porDeclarar.length)
		r.push({
			tipo: 'cuotas_por_declarar',
			prioridad: 2,
			clave: 'cuotas_por_declarar',
			nombre: null,
			monto: -suma(porDeclarar.map((m) => m.monto)),
			cantidad: porDeclarar.length,
			fecha: porDeclarar.map((m) => m.fecha).sort().at(-1) ?? null
		});
	const mes = e.pendiente.find((p) => p.mes === mesDe(e.hoy));
	if (mes && mes.cantidad > 0)
		r.push({ tipo: 'sin_categoria', prioridad: 3, clave: `sin_categoria:${mes.mes}`, nombre: null, monto: mes.monto, cantidad: mes.cantidad, fecha: mes.mes });
	return r;
}
