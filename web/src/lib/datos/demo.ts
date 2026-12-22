import { cicloDe, compromisosHastaSueldo, proximoSueldo, unirDeudas } from '$lib/caja';
import { esLaCompra } from '$lib/deudas/plan';
import { estadoSobres } from '$lib/deudas/presupuesto';
import { frecuentes, pagosCicloDemo, totalCompra } from '$lib/mes';
import * as calculo from '$lib/demo/calculos';
import * as cat from '$lib/demo/categorizacion';
import * as plan from '$lib/demo/plan';
import { generarDatosDemo, type DatosDemo } from '$lib/demo/generador';
import { hoyChile, sumarDias } from '$lib/fechas';
import { cumpleFiltro } from './filtro';
import { ErrorDuplicado } from './index';
import type { FuenteDatos, GastoDiario, MovimientoCategorizado, Producto } from './tipos';

let cache: { dia: string; datos: DatosDemo } | null = null;
let categorizado: { datos: DatosDemo; version: number; movimientos: MovimientoCategorizado[]; gastoDiario: GastoDiario[] } | null = null;
let version = 0;

// Regenera una vez al día; presupuestos y perfil editados viven en memoria del servidor
function datos(): DatosDemo {
	const dia = hoyChile();
	if (!cache || cache.dia !== dia) cache = { dia, datos: generarDatosDemo(dia) };
	return cache.datos;
}

// Los datos con las correcciones aplicadas, como las vistas movimiento_categorizado y gasto_diario_categorizado
function vista(): Omit<DatosDemo, 'movimientos'> & { movimientos: MovimientoCategorizado[] } {
	const d = datos();
	if (!categorizado || categorizado.datos !== d || categorizado.version !== version) {
		const movimientos = cat.categorizar(d.movimientos, d.correcciones);
		categorizado = { datos: d, version, movimientos, gastoDiario: cat.gastoDiario(movimientos) };
	}
	return { ...d, movimientos: categorizado.movimientos, gastoDiario: categorizado.gastoDiario };
}

const copia = <T>(x: T): T => structuredClone(x);

function ingresoReferencia(d: DatosDemo, hoy: string): number | null {
	return calculo.planAjuste(d, hoy).find((p) => p.en_curso)?.ingreso_referencia ?? null;
}

// pagos_ciclo con la tarjeta del próximo ciclo estimada como en estimacion_tarjeta
function pagosCiclo() {
	const v = vista();
	const hoy = hoyChile();
	const estimaciones = plan.estimacionTarjetas(v.deudas, v.movimientos, v.cuotas, hoy);
	return pagosCicloDemo(hoy, v).map((p) => {
		const e = p.origen === 'tarjeta' && p.estimado ? estimaciones.get(p.clave) : undefined;
		return e ? { ...p, monto: e.estimado, por_pagar: e.estimado, por_pagar_minimo: e.estimado, comprometido: e.estimado } : p;
	});
}

function planEstado() {
	const v = vista();
	return plan.planDeudaEstado(v.planDeuda, v.deudas, cat.comprasEnCuotas(v.movimientos), v.deudasManuales);
}

function pendiente() {
	const v = vista();
	return cat.categorizacionPendiente(v.movimientos, cat.categoriasSugeridas(v.movimientos, v.correcciones));
}

function existeMovimiento(id: string) {
	const m = datos().movimientos.find((x) => x.movimiento_id === id);
	if (!m) throw new Error('movimiento no encontrado');
	return m;
}

export const fuenteDemo: FuenteDatos = {
	async usuario() {
		return copia(datos().usuario);
	},
	async resumenMensual(desde, hasta) {
		return copia(datos().resumen.filter((r) => r.mes >= desde && r.mes <= hasta));
	},
	async gastoDiario(desde, hasta) {
		return copia(vista().gastoDiario.filter((g) => g.fecha >= desde && g.fecha <= hasta));
	},
	async movimientos(filtro) {
		const todas = vista().movimientos.filter((m) => cumpleFiltro(m, filtro));
		const inicio = filtro.desplazamiento ?? 0;
		const filas = filtro.limite ? todas.slice(inicio, inicio + filtro.limite) : todas.slice(inicio);
		return { filas: copia(filas), total: todas.length };
	},
	async productos() {
		const vistos = new Map<string, Producto>();
		for (const m of vista().movimientos) {
			vistos.set(`${m.banco}|${m.producto_nombre}`, { banco: m.banco, producto_tipo: m.producto_tipo, producto_nombre: m.producto_nombre });
		}
		return [...vistos.values()];
	},
	async deudas() {
		return copia(datos().deudas);
	},
	async cuotasMes(desde, hasta) {
		return copia(datos().cuotas.filter((c) => c.mes >= desde && c.mes <= hasta));
	},
	async saldos() {
		return copia(datos().saldos);
	},
	async publicaciones() {
		return copia(datos().publicaciones);
	},
	async presupuestos() {
		return copia(datos().presupuestos);
	},
	async guardarPresupuesto(p) {
		const lista = datos().presupuestos;
		const choca = lista.some(
			(e) => e.presupuesto_id !== p.presupuesto_id && e.tipo === p.tipo && e.categoria === p.categoria && e.mes === p.mes
		);
		if (choca) throw new ErrorDuplicado('Presupuesto duplicado');
		const existente = p.presupuesto_id ? lista.find((e) => e.presupuesto_id === p.presupuesto_id) : undefined;
		if (existente) Object.assign(existente, copia(p));
		else lista.push({ ...copia(p), presupuesto_id: crypto.randomUUID() });
	},
	async borrarPresupuesto(presupuestoId) {
		const d = datos();
		d.presupuestos = d.presupuestos.filter((p) => p.presupuesto_id !== presupuestoId);
	},
	async estadoPresupuestos(mes) {
		return calculo.estadoPresupuestos(vista(), mes, hoyChile());
	},
	async presupuestosSugeridos() {
		return calculo.presupuestosSugeridos(vista(), hoyChile());
	},
	async creditoMes(mes) {
		return calculo.creditoMes(vista(), mes, hoyChile());
	},
	async perfil() {
		return copia(datos().perfil);
	},
	async guardarPerfil(p) {
		const d = datos();
		d.perfil = { ...d.perfil, ...copia(p), actualizado: new Date().toISOString() };
	},
	async planAjuste() {
		return calculo.planAjuste(vista(), hoyChile());
	},
	async planCategorias() {
		return calculo.planCategorias(vista(), hoyChile());
	},
	async liberacionCuotas() {
		return calculo.liberacionCuotas(vista(), hoyChile());
	},
	async cajaResumen() {
		const d = vista();
		const hoy = hoyChile();
		const sueldo = proximoSueldo(hoy, d.perfil?.dia_pago);
		const antes = compromisosDemo(d, hoy, sueldo).filter((c) => c.origen !== 'pago_fijo' && c.origen !== 'deuda_manual');
		return calculo.cajaResumen(d, hoy, antes.reduce((s, c) => s + c.monto, 0), sueldo);
	},
	async cajaCiclo(desde) {
		return calculo.cajaCiclo(vista(), desde, hoyChile());
	},
	async loQueViene() {
		const d = datos();
		const hoy = hoyChile();
		const filas = compromisosDemo(d, hoy, proximoSueldo(hoy, d.perfil?.dia_pago));
		const saldo = d.saldos.reduce((s, x) => s + x.saldo_disponible, 0);
		const ajustado = saldo - filas.reduce((s, c) => s + c.monto, 0);
		return filas.map((f) => ({ ...f, disponible_para_vivir_ajustado: ajustado }));
	},
	async deudasTodas() {
		const d = datos();
		return unirDeudas(d.deudas, d.deudasManuales);
	},
	async pagosFijos() {
		return copia(datos().pagosFijos);
	},
	async guardarPagoFijo(p) {
		guardarEn(datos().pagosFijos, 'pago_fijo_id', p);
	},
	async borrarPagoFijo(id) {
		const d = datos();
		d.pagosFijos = d.pagosFijos.filter((x) => x.pago_fijo_id !== id);
	},
	async deudasManuales() {
		return copia(datos().deudasManuales);
	},
	async guardarDeudaManual(x) {
		guardarEn(datos().deudasManuales, 'deuda_manual_id', x);
	},
	async borrarDeudaManual(id) {
		const d = datos();
		d.deudasManuales = d.deudasManuales.filter((x) => x.deuda_manual_id !== id);
	},
	async sobres() {
		return copia([...datos().sobres].sort((a, b) => a.orden - b.orden));
	},
	async guardarSobre(x) {
		guardarEn(datos().sobres, 'sobre_id', x);
	},
	async borrarSobre(id) {
		const d = datos();
		d.sobres = d.sobres.filter((x) => x.sobre_id !== id);
		d.anotaciones = d.anotaciones.filter((a) => a.sobre_id !== id);
	},
	async anotaciones(desde, hasta) {
		return copia(
			datos()
				.anotaciones.filter((a) => a.fecha >= desde && a.fecha <= hasta)
				.sort((a, b) => b.fecha.localeCompare(a.fecha) || (b.creado ?? '').localeCompare(a.creado ?? ''))
		);
	},
	async guardarAnotacion(a) {
		const id = crypto.randomUUID();
		datos().anotaciones.push({ ...copia(a), anotacion_id: id, creado: new Date().toISOString() });
		return id;
	},
	async borrarAnotacion(id) {
		const d = datos();
		d.anotaciones = d.anotaciones.filter((a) => a.anotacion_id !== id);
	},
	async estadoSobres() {
		const d = vista();
		return estadoSobres(d.sobres, d.anotaciones, d.movimientos, hoyChile(), d.pagosFijos);
	},
	async pagosCiclo() {
		return pagosCiclo();
	},
	async marcarPago(ciclo, clave, pagado) {
		const marcas = datos().marcas;
		if (pagado == null) delete marcas[`${ciclo}|${clave}`];
		else marcas[`${ciclo}|${clave}`] = pagado;
	},
	async compras(desde) {
		return copia(datos().compras.filter((c) => c.abierta || c.creada >= desde));
	},
	async crearCompra(sobreId, lugar) {
		const id = crypto.randomUUID();
		datos().compras.unshift({ compra_id: id, sobre_id: sobreId, lugar, abierta: true, creada: new Date().toISOString(), cerrada: null, creado_por: null, items: [] });
		return id;
	},
	async agregarItem(compraId, item) {
		compraDemo(compraId).items.push({ ...item, item_id: crypto.randomUUID() });
	},
	async borrarItem(itemId) {
		for (const c of datos().compras) c.items = c.items.filter((i) => i.item_id !== itemId);
	},
	async cerrarCompra(compraId, medio) {
		const c = compraDemo(compraId);
		const monto = totalCompra(c.items);
		if (!c.abierta || monto <= 0) throw new Error('La compra no tiene productos');
		await fuenteDemo.guardarAnotacion({ sobre_id: c.sobre_id, fecha: hoyChile(), monto, nota: c.lugar, medio, movimiento_id: null });
		c.abierta = false;
		c.cerrada = new Date().toISOString();
	},
	async descartarCompra(compraId) {
		const d = datos();
		d.compras = d.compras.filter((c) => !(c.compra_id === compraId && c.abierta));
	},
	async itemsFrecuentes() {
		return frecuentes(datos().compras.flatMap((c) => c.items));
	},
	async miHogar() {
		return copia(datos().hogar);
	},
	async aceptarInvitacion() {
		return false;
	},
	async invitar(email) {
		const h = datos().hogar;
		if (!h.invitaciones.includes(email)) h.invitaciones.push(email);
	},
	async cancelarInvitacion(email) {
		const h = datos().hogar;
		h.invitaciones = h.invitaciones.filter((e) => e !== email);
	},
	async quitarMiembro(id) {
		const h = datos().hogar;
		h.miembros = h.miembros.filter((m) => m.usuario_id !== id);
	},
	async compartidos() {
		return copia(datos().compartidos);
	},
	async guardarCompartidos(lista) {
		datos().compartidos = copia(lista);
	},
	async ultimaActualizacion() {
		return copia(datos().actualizacion);
	},
	// En demo la actualización termina al instante
	async pedirActualizacion() {
		const ahora = new Date().toISOString();
		const pasos = { santander: 'ok', falabella: 'ok', bci: 'ok', carga: 'ok', publicacion: 'ok' };
		datos().actualizacion = { solicitud_id: crypto.randomUUID(), origen: 'app', estado: 'ok', pasos, detalle: null, creada: ahora, iniciada: ahora, terminada: ahora };
	},
	async balanceActual() {
		return balanceDemo(datos());
	},
	async fotosBalance() {
		const d = datos();
		const hoy = hoyChile();
		const base = balanceDemo(d);
		const activos = base.filter((p) => p.lado === 'activo').reduce((t, p) => t + p.monto, 0);
		const pasivos = base.filter((p) => p.lado === 'pasivo').reduce((t, p) => t + p.monto, 0);
		return [6, 5, 4, 3, 2, 1, 0].map((n) => ({ fecha: sumarDias(hoy, -n * 5), activos: Math.round(activos * (1 - n * 0.04)), pasivos: Math.round(pasivos * (1 + n * 0.01)) }));
	},
	async resultadoMensual(desde) {
		const filas = new Map<string, { mes: string; tipo_flujo: 'ingreso' | 'gasto' | 'interes_comision'; categoria: string; monto: number; cantidad: number }>();
		for (const m of vista().movimientos) {
			if (!['ingreso', 'gasto', 'interes_comision'].includes(m.tipo_flujo) || m.fecha_imputacion < desde || m.fecha_imputacion > hoyChile()) continue;
			const mes = m.fecha_imputacion.slice(0, 8) + '01';
			const clave = `${mes}|${m.tipo_flujo}|${m.categoria}`;
			const f = filas.get(clave) ?? { mes, tipo_flujo: m.tipo_flujo as 'ingreso' | 'gasto' | 'interes_comision', categoria: m.categoria, monto: 0, cantidad: 0 };
			f.monto += m.tipo_flujo === 'ingreso' ? m.monto : -m.monto;
			f.cantidad++;
			filas.set(clave, f);
		}
		return [...filas.values()];
	},
	async libro(banco, producto, limite) {
		const d = datos();
		const movs = d.movimientos
			.filter((m) => m.banco === banco && m.producto_nombre === producto)
			.sort((a, b) => b.fecha.localeCompare(a.fecha) || b.movimiento_id.localeCompare(a.movimiento_id));
		let saldo = d.saldos.find((s) => s.banco === banco && s.producto_nombre === producto)?.saldo_disponible ?? null;
		return movs.slice(0, limite).map((m) => {
			const fila = { movimiento_id: m.movimiento_id, fecha: m.fecha, glosa: m.glosa, comercio: m.comercio, categoria: m.categoria, estado: m.estado, abono: Math.max(m.monto, 0), cargo: Math.max(-m.monto, 0), saldo };
			if (saldo != null) saldo -= m.monto;
			return fila;
		});
	},
	async usoCredito() {
		const d = vista();
		const porCiclo = new Map<string, { ciclo: string; ciclo_inicio: string; ciclo_fin: string; compras_tarjeta: number; n_compras: number; giros_linea: number; n_giros: number }>();
		for (const m of d.movimientos) {
			if (m.producto_tipo !== 'tarjeta' || m.tipo_flujo !== 'gasto' || (m.cuota_actual ?? 1) > 1) continue;
			const c = cicloDe(m.fecha);
			const fila = porCiclo.get(c.ciclo) ?? { ciclo: c.ciclo, ciclo_inicio: c.inicio, ciclo_fin: c.fin, compras_tarjeta: 0, n_compras: 0, giros_linea: 0, n_giros: 0 };
			fila.compras_tarjeta += m.monto_total_compra != null ? Math.abs(m.monto_total_compra) : -m.monto;
			fila.n_compras++;
			porCiclo.set(c.ciclo, fila);
		}
		const filas = [...porCiclo.values()].sort((a, b) => b.ciclo.localeCompare(a.ciclo));
		filas.forEach((f, i) => ((f.giros_linea = [62_000, 140_000, 95_000][i] ?? 0), (f.n_giros = f.giros_linea ? 3 : 0)));
		return filas;
	},
	async topesCredito() {
		return copia(datos().topesCredito);
	},
	async guardarTopeCredito(t) {
		const d = datos();
		d.topesCredito = [...d.topesCredito.filter((x) => x.tipo !== t.tipo), copia(t)];
	},
	async categoriasSugeridas() {
		const v = vista();
		return cat.categoriasSugeridas(v.movimientos, v.correcciones);
	},
	async categorizacionPendiente() {
		return pendiente();
	},
	async reglasComercio() {
		return Object.entries(datos().correcciones.comercios).map(([comercio_clave, categoria]) => ({ comercio_clave, categoria }));
	},
	async categorizarMovimiento(id, categoria) {
		const m = existeMovimiento(id);
		if (categoria && ['ingresos_sueldo', 'ingresos_otros'].includes(categoria) && m.monto < 0) throw new Error('una categoría de ingreso solo aplica a abonos');
		const c = datos().correcciones.movimientos;
		if (categoria) c[id] = categoria;
		else delete c[id];
		version++;
	},
	async categorizarComercio(clave, categoria) {
		const c = datos().correcciones.comercios;
		if (categoria) c[clave] = categoria;
		else delete c[clave];
		version++;
		return vista().movimientos.filter((m) => m.comercio_clave === clave && m.origen_categoria === 'comercio').length;
	},
	async declararCuotas(id, cuotas) {
		existeMovimiento(id);
		if (cuotas != null && (cuotas < 1 || cuotas > 60)) throw new Error('las cuotas van de 1 a 60');
		const c = datos().correcciones.cuotas;
		if (cuotas == null) delete c[id];
		else c[id] = cuotas;
		version++;
	},
	async comprasEnCuotas() {
		return cat.comprasEnCuotas(vista().movimientos);
	},
	async topesGasto() {
		return copia([...datos().topesGasto].sort((a, b) => a.orden - b.orden));
	},
	async guardarTopeGasto(t) {
		guardarEn(datos().topesGasto, 'tope_id', t);
	},
	async borrarTopeGasto(id) {
		const d = datos();
		d.topesGasto = d.topesGasto.filter((t) => t.tope_id !== id);
	},
	async ordenarTopesGasto(ids) {
		for (const t of datos().topesGasto) {
			const i = ids.indexOf(t.tope_id);
			if (i >= 0) t.orden = i + 1;
		}
	},
	async estadoTopes() {
		const v = vista();
		return plan.estadoTopes(v.topesGasto, v.gastoDiario, hoyChile());
	},
	async topeGastoHoy() {
		const v = vista();
		return plan.topeHoy(v.topesGasto, v.movimientos, v.pagosFijos, hoyChile());
	},
	async comprometidoProximo() {
		const v = vista();
		return plan.comprometidoProximo(pagosCiclo(), plan.estimacionTarjetas(v.deudas, v.movimientos, v.cuotas, hoyChile()));
	},
	async comprometidoProximoResumen() {
		const items = await fuenteDemo.comprometidoProximo();
		return plan.comprometidoResumen(items ?? [], ingresoReferencia(vista(), hoyChile()));
	},
	async planDeuda() {
		return planEstado();
	},
	async planDeudaResumen() {
		const v = vista();
		const hoy = hoyChile();
		const enCurso = pagosCiclo().filter((p) => p.en_curso);
		return plan.planDeudaResumen(planEstado(), ingresoReferencia(v, hoy), enCurso, v.topesGasto, {
			objetivo: v.perfil?.colchon_objetivo ?? null,
			actual: v.perfil?.colchon_actual ?? 0
		});
	},
	async agregarDeudaPlan(origen, referencia, nombre) {
		const d = vista();
		const base = { nombre: nombre?.trim() || null, banco: null, producto_tipo: null, producto_nombre: null, comercio_clave: null, monto_compra: null, cuotas_total: null, instancia: null, fecha: null, deuda_manual_id: null };
		const orden = Math.max(0, ...d.planDeuda.map((p) => p.orden)) + 1;
		const id = crypto.randomUUID();
		const agregado = new Date().toISOString();
		const duplicada = () => new ErrorDuplicado('esa deuda ya está en el plan');
		if (origen === 'producto') {
			const [banco, tipo, ...resto] = referencia.split(':');
			const nombreProd = resto.join(':');
			const p = d.deudas.find((x) => x.banco === banco && x.tipo === tipo && x.nombre === nombreProd);
			if (!p) throw new Error('deuda no encontrada');
			if (d.planDeuda.some((x) => x.origen === 'producto' && x.banco === banco && x.producto_tipo === tipo && x.producto_nombre === nombreProd)) throw duplicada();
			datos().planDeuda.push({ ...base, plan_deuda_id: id, orden, origen, banco, producto_tipo: tipo, producto_nombre: nombreProd, saldo_inicial: Math.max(Math.round(p.saldo_deuda_clp ?? 0), 0), agregado });
		} else if (origen === 'compra') {
			const c = cat.comprasEnCuotas(d.movimientos).find((x) => x.movimientos.includes(referencia));
			if (!c) throw new Error('compra en cuotas no encontrada');
			if (d.planDeuda.some((x) => esLaCompra(x, c))) throw duplicada();
			datos().planDeuda.push({
				...base,
				plan_deuda_id: id,
				orden,
				origen,
				banco: c.banco,
				producto_nombre: c.producto_nombre,
				comercio_clave: c.comercio_clave,
				monto_compra: c.monto_compra,
				cuotas_total: c.cuotas_total,
				instancia: c.instancia,
				fecha: c.fecha_hasta,
				saldo_inicial: Math.max(c.saldo, 0),
				agregado
			});
		} else {
			const m = d.deudasManuales.find((x) => x.deuda_manual_id === referencia);
			if (!m) throw new Error('deuda no encontrada');
			if (d.planDeuda.some((x) => x.origen === 'manual' && x.deuda_manual_id === referencia)) throw duplicada();
			datos().planDeuda.push({ ...base, plan_deuda_id: id, orden, origen, deuda_manual_id: referencia, saldo_inicial: m.saldo, agregado });
		}
		return id;
	},
	async ordenarPlanDeuda(ids) {
		const lista = datos().planDeuda;
		const ordenada = [...lista].sort((a, b) => {
			const ia = ids.indexOf(a.plan_deuda_id);
			const ib = ids.indexOf(b.plan_deuda_id);
			return (ia < 0 ? Infinity : ia) - (ib < 0 ? Infinity : ib) || a.orden - b.orden;
		});
		ordenada.forEach((p, i) => (p.orden = i + 1));
	},
	async quitarDeudaPlan(id) {
		const d = datos();
		d.planDeuda = d.planDeuda.filter((p) => p.plan_deuda_id !== id);
	},
	async guardarColchon(objetivo, actual) {
		const d = datos();
		if (d.perfil) d.perfil = { ...d.perfil, colchon_objetivo: objetivo, colchon_actual: actual };
	},
	async avisos() {
		const v = vista();
		const hoy = hoyChile();
		const caja = (await fuenteDemo.cajaResumen())?.find((c) => c.ciclo === cicloDe(hoy).ciclo) ?? null;
		return plan.avisos({ caja, pagos: pagosCiclo(), topes: plan.estadoTopes(v.topesGasto, v.gastoDiario, hoy), movs: v.movimientos, pendiente: pendiente(), hoy });
	},
	async conciliacion() {
		const hoy = hoyChile();
		return [
			{ ambito: 'carga', sujeto: 'banco_demo · cuenta', detalle: '48 movimientos del banco, 0 duplicados descartados, 48 en la app', cuadra: true, revisado: hoy },
			{ ambito: 'carga', sujeto: 'banco_demo · tarjeta', detalle: '62 movimientos del banco, 2 duplicados descartados, 60 en la app', cuadra: true, revisado: hoy },
			{ ambito: 'tarjeta', sujeto: 'Visa Oro Banco Demo', detalle: 'Estado del último cierre: saldo anterior menos 31 movimientos da el monto facturado', cuadra: true, revisado: hoy },
			{ ambito: 'tarjeta', sujeto: 'Mastercard Tienda Demo', detalle: 'El banco no informa saldo anterior, no se puede cuadrar', cuadra: null, revisado: hoy },
			{ ambito: 'saldo', sujeto: 'Cuenta Corriente Banco Demo · banco_demo', detalle: 'Saldo anterior + movimientos difiere en 1.200 del saldo del banco', cuadra: false, revisado: hoy }
		];
	}
};

function balanceDemo(d: DatosDemo) {
	const activos = d.saldos.map((s) => ({ lado: 'activo' as const, tipo: 'cuenta', entidad: s.banco, nombre: s.producto_nombre, monto: s.saldo_disponible }));
	const bancos = d.deudas
		.filter((x) => (x.saldo_deuda_clp ?? 0) > 0)
		.map((x) => ({ lado: 'pasivo' as const, tipo: x.tipo, entidad: x.banco, nombre: x.nombre, monto: Math.round(x.saldo_deuda_clp ?? 0) }));
	const manuales = d.deudasManuales
		.filter((x) => x.activo && x.saldo > 0)
		.map((x) => ({ lado: 'pasivo' as const, tipo: x.tipo, entidad: x.acreedor ?? 'anotada', nombre: x.nombre, monto: x.saldo }));
	return [...activos, ...bancos, ...manuales];
}

function compraDemo(id: string) {
	const c = datos().compras.find((x) => x.compra_id === id);
	if (!c) throw new Error('Compra no encontrada');
	return c;
}

function compromisosDemo(d: DatosDemo, hoy: string, sueldo: string) {
	return compromisosHastaSueldo({ hoy, hasta: sumarDias(sueldo, -1), deudas: d.deudas, pagosFijos: d.pagosFijos, deudasManuales: d.deudasManuales });
}

// Crea o reemplaza por id; los ids nuevos se generan aquí
function guardarEn<T extends object, K extends keyof T>(lista: T[], clave: K, entrada: Omit<T, K> & { [P in K]: string | null }) {
	const id = entrada[clave];
	const i = id ? lista.findIndex((x) => x[clave] === id) : -1;
	const fila = { ...copia(entrada), [clave]: id ?? crypto.randomUUID() } as T;
	if (i >= 0) lista[i] = fila;
	else lista.push(fila);
}
