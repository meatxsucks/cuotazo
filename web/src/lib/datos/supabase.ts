import type { PostgrestClient } from '@supabase/postgrest-js';
import { unirDeudas } from '$lib/caja';
import { frecuentes } from '$lib/mes';
import { ErrorDuplicado, ErrorNoDisponible } from './index';
import type {
	Anotacion,
	CajaCiclo,
	CajaResumen,
	Actualizacion,
	Compra,
	Conciliacion,
	DeudaManual,
	DeudaProducto,
	DeudaTodas,
	FilaLibro,
	FiltroMovimientos,
	FuenteDatos,
	Hogar,
	LoQueViene,
	Aviso,
	CompraEnCuotas,
	ComprometidoProximo,
	ComprometidoProximoResumen,
	EstadoTopeGasto,
	MovimientoCategorizado,
	PagoCiclo,
	PlanDeudaItem,
	PlanDeudaResumen,
	TopeGasto,
	TopeGastoHoy,
	PagoFijo,
	PartidaBalance,
	Producto,
	ProductoCompartido,
	ResultadoMes,
	TopeCredito,
	UsoCredito,
	Sobre
} from './tipos';

const LOTE = 1000;

const HOGAR_SOLO: Hogar = { rol: 'solo', hogar_id: null, yo: null, titular: null, miembros: [], invitaciones: [] };

type Respuesta<T> = PromiseLike<{ data: T[] | null; error: { message: string; code?: string } | null; count?: number | null }>;

async function todas<T>(consulta: (desde: number, hasta: number) => Respuesta<T>): Promise<T[]> {
	const filas: T[] = [];
	for (let desde = 0; ; desde += LOTE) {
		const { data, error } = await consulta(desde, desde + LOTE - 1);
		if (error) {
			if (falta(error)) throw new ErrorNoDisponible(error.message);
			throw new Error(error.message);
		}
		filas.push(...(data ?? []));
		if (!data || data.length < LOTE) return filas;
	}
}

type ErrorPg = { message: string; code?: string };

const CODIGOS_FALTA = new Set(['PGRST205', 'PGRST204', 'PGRST200', '42P01', '42703']);

// La tabla, vista o columna aún no existe (migración pendiente)
function falta(error: ErrorPg): boolean {
	return CODIGOS_FALTA.has(error.code ?? '') || /does not exist|could not find|schema cache/i.test(error.message);
}

function revisar(error: ErrorPg | null) {
	if (!error) return;
	if (error.code === '23505') throw new ErrorDuplicado(error.message);
	if (falta(error) || error.code === '23514') throw new ErrorNoDisponible(error.message);
	throw new Error(error.message);
}

// Lee todas las filas; null si el objeto no existe todavía
async function opcional<T>(consulta: (desde: number, hasta: number) => Respuesta<T>): Promise<T[] | null> {
	try {
		return await todas(consulta);
	} catch (e) {
		if (e instanceof ErrorNoDisponible) return null;
		throw e;
	}
}

const num = (v: unknown): number | null => (v == null || v === '' ? null : Number(v));
const texto = (v: unknown): string | null => (v == null ? null : String(v));

function limpiarBusqueda(t: string): string {
	return t.replace(/[,()%*\\]/g, ' ').trim();
}

// RLS resuelve el usuario desde auth.uid(); aquí no se filtra por usuario_id
export function crearFuenteSupabase(db: PostgrestClient<any, any, 'finanzas'>): FuenteDatos {
	let usuarioId: string | null = null;

	// Vistas con las correcciones de categoría; sin la migración se lee lo publicado tal cual
	let categorizadas = true;

	async function conCorrecciones<T>(leer: (movimiento: string, gasto: string) => Promise<T>): Promise<T> {
		if (categorizadas) {
			try {
				return await leer('movimiento_categorizado', 'gasto_diario_categorizado');
			} catch (e) {
				if (!(e instanceof ErrorNoDisponible)) throw e;
				categorizadas = false;
			}
		}
		return leer('movimiento', 'gasto_diario');
	}

	function movimientos(f: FiltroMovimientos, conteo: boolean, tabla: string) {
		let q = db.from(tabla).select('*', conteo ? { count: 'exact' } : undefined);
		if (f.desde) q = q.gte('fecha_imputacion', f.desde);
		if (f.hasta) q = q.lte('fecha_imputacion', f.hasta);
		if (f.banco) q = q.eq('banco', f.banco);
		if (f.producto) q = q.eq('producto_nombre', f.producto);
		if (f.categoria) q = q.eq('categoria', f.categoria);
		if (f.tipo_flujo) q = q.eq('tipo_flujo', f.tipo_flujo);
		if (f.estado) q = q.eq('estado', f.estado);
		if (f.cuotas_por_declarar) q = q.eq('cuotas_por_declarar', true);
		const t = f.texto ? limpiarBusqueda(f.texto) : '';
		if (t) q = q.or(`glosa.ilike.*${t}*,comercio.ilike.*${t}*`);
		return q.order('fecha_imputacion', { ascending: false }).order('fecha', { ascending: false }).order('movimiento_id', { ascending: false });
	}

	const fuente: FuenteDatos = {
		// Dueño de los datos del hogar: uno mismo, o el titular si se es miembro
		async usuario() {
			const { data: titular } = await db.rpc('titular_de_mi_hogar');
			const consulta = db.from('usuario').select('usuario_id, nombre_visible');
			const { data, error } = await (titular ? consulta.eq('usuario_id', titular) : consulta.limit(1)).maybeSingle();
			if (error) throw new Error(error.message);
			usuarioId = data?.usuario_id ?? null;
			return data;
		},
		async resumenMensual(desde, hasta) {
			return todas((a, b) => db.from('resumen_mensual').select('*').gte('mes', desde).lte('mes', hasta).order('mes').range(a, b));
		},
		async gastoDiario(desde, hasta) {
			return conCorrecciones((_, gasto) =>
				todas((a, b) => db.from(gasto).select('fecha, categoria, monto_gasto, cantidad').gte('fecha', desde).lte('fecha', hasta).order('fecha').order('categoria').range(a, b))
			);
		},
		async movimientos(f) {
			return conCorrecciones(async (tabla) => {
				if (!f.limite) {
					const filas = await todas<Record<string, unknown>>((a, b) => movimientos(f, false, tabla).range(a, b));
					return { filas: filas.map(normalizarMovimiento), total: filas.length };
				}
				const desde = f.desplazamiento ?? 0;
				const { data, error, count } = await movimientos(f, true, tabla).range(desde, desde + f.limite - 1);
				if (error) {
					if (falta(error)) throw new ErrorNoDisponible(error.message);
					throw new Error(error.message);
				}
				return { filas: (data ?? []).map(normalizarMovimiento), total: count ?? 0 };
			});
		},
		async productos() {
			const filas = await todas<Producto>((a, b) => db.from('movimiento').select('banco, producto_tipo, producto_nombre').range(a, b));
			const vistos = new Map<string, Producto>();
			for (const p of filas) vistos.set(`${p.banco}|${p.producto_nombre}`, p);
			return [...vistos.values()];
		},
		async deudas() {
			return todas((a, b) => db.from('deuda_producto').select('*').order('tipo').range(a, b));
		},
		async cuotasMes(desde, hasta) {
			return todas((a, b) => db.from('deuda_cuota_mes').select('mes, banco, tipo, nombre, monto').gte('mes', desde).lte('mes', hasta).order('mes').range(a, b));
		},
		async saldos() {
			return todas((a, b) => db.from('saldo_cuenta').select('banco, producto_nombre, saldo_disponible, actualizado').range(a, b));
		},
		async publicaciones() {
			return todas((a, b) => db.from('publicacion').select('tabla, publicado_en, filas').range(a, b));
		},
		async presupuestos() {
			return todas((a, b) =>
				db
					.from('presupuesto')
					.select('presupuesto_id, tipo, categoria, mes, monto_limite, porcentaje_limite, umbrales, alerta_pronostico')
					.order('presupuesto_id')
					.range(a, b)
			);
		},
		async guardarPresupuesto(p) {
			const { presupuesto_id, ...campos } = p;
			if (presupuesto_id) {
				const { error } = await db.from('presupuesto').update(campos).eq('presupuesto_id', presupuesto_id);
				return revisar(error);
			}
			const id = usuarioId ?? (await fuente.usuario())?.usuario_id;
			if (!id) throw new Error('Usuario sin datos vinculados');
			const { error } = await db.from('presupuesto').insert({ usuario_id: id, ...campos });
			revisar(error);
		},
		async borrarPresupuesto(presupuestoId) {
			const { error } = await db.from('presupuesto').delete().eq('presupuesto_id', presupuestoId);
			revisar(error);
		},
		async estadoPresupuestos(mes) {
			return todas((a, b) => db.from('estado_presupuesto').select('*').eq('mes', mes).order('presupuesto_id').range(a, b));
		},
		async presupuestosSugeridos() {
			return todas((a, b) =>
				db.from('presupuesto_sugerido').select('tipo, categoria, monto_sugerido, porcentaje_sugerido, meses_base').range(a, b)
			);
		},
		async creditoMes(mes) {
			// En un hogar las vistas traen una fila por persona: se lee la del titular
			const id = await idOpcional();
			if (!id) return null;
			const { data, error } = await db.from('credito_mes').select('*').eq('mes', mes).eq('usuario_id', id).maybeSingle();
			revisar(error);
			return data;
		},
		async perfil() {
			const id = await idOpcional();
			if (!id) return null;
			const { data, error } = await db.from('perfil').select('*').eq('usuario_id', id).maybeSingle();
			revisar(error);
			if (!data) return null;
			return {
				ingreso_mensual_neto: num(data.ingreso_mensual_neto),
				dia_pago: num(data.dia_pago),
				meta_ahorro_mensual: num(data.meta_ahorro_mensual) ?? 0,
				tope_carga_cuotas_pct: num(data.tope_carga_cuotas_pct) ?? 30,
				actualizado: texto(data.actualizado),
				colchon_objetivo: num(data.colchon_objetivo),
				colchon_actual: num(data.colchon_actual) ?? 0
			};
		},
		async guardarPerfil(p) {
			const id = usuarioId ?? (await fuente.usuario())?.usuario_id;
			if (!id) throw new Error('Usuario sin datos vinculados');
			const { error } = await db
				.from('perfil')
				.upsert({ usuario_id: id, ...p, actualizado: new Date().toISOString() }, { onConflict: 'usuario_id' });
			revisar(error);
		},
		async planAjuste() {
			const id = await idOpcional();
			if (!id) return [];
			return todas((a, b) => db.from('plan_ajuste').select('*').eq('usuario_id', id).order('mes').range(a, b));
		},
		async planCategorias() {
			return todas((a, b) => db.from('plan_ajuste_categoria').select('*').order('mes').order('promedio', { ascending: false }).range(a, b));
		},
		async liberacionCuotas() {
			return todas((a, b) => db.from('liberacion_cuotas').select('*').order('mes').range(a, b));
		},
		async cajaResumen() {
			const filas = await opcional<Record<string, unknown>>((a, b) => db.from('caja_resumen').select('*').order('ciclo', { ascending: false }).range(a, b));
			return filas?.map(normalizarCaja) ?? null;
		},
		async cajaCiclo(desde) {
			return opcional<CajaCiclo>((a, b) => db.from('caja_ciclo').select('*').gte('ciclo', desde).order('ciclo').range(a, b));
		},
		async loQueViene() {
			const filas = await opcional<Record<string, unknown>>((a, b) => db.from('lo_que_viene').select('*').range(a, b));
			return filas?.map(normalizarCompromiso) ?? null;
		},
		async deudasTodas() {
			const filas = await opcional<Record<string, unknown>>((a, b) => db.from('deudas_todas').select('*').range(a, b));
			if (filas) return filas.map(normalizarDeuda).filter((d) => d.saldo_clp > 0);
			const [deudas, manuales] = await Promise.all([fuente.deudas(), fuente.deudasManuales()]);
			return unirDeudas(deudas as DeudaProducto[], manuales ?? []);
		},
		async pagosFijos() {
			const filas = await opcional<Record<string, unknown>>((a, b) => db.from('pago_fijo').select('*').order('dia_vencimiento').range(a, b));
			return filas?.map(normalizarPagoFijo) ?? null;
		},
		async guardarPagoFijo(p) {
			const { pago_fijo_id, ...campos } = p;
			return guardar('pago_fijo', 'pago_fijo_id', pago_fijo_id, campos);
		},
		async borrarPagoFijo(id) {
			const { error } = await db.from('pago_fijo').delete().eq('pago_fijo_id', id);
			revisar(error);
		},
		async deudasManuales() {
			const filas = await opcional<Record<string, unknown>>((a, b) => db.from('deuda_manual').select('*').order('nombre').range(a, b));
			return filas?.map(normalizarDeudaManual) ?? null;
		},
		async guardarDeudaManual(d) {
			const { deuda_manual_id, ...campos } = d;
			return guardar('deuda_manual', 'deuda_manual_id', deuda_manual_id, campos);
		},
		async borrarDeudaManual(id) {
			const { error } = await db.from('deuda_manual').delete().eq('deuda_manual_id', id);
			revisar(error);
		},
		async sobres() {
			const filas = await opcional<Record<string, unknown>>((a, b) => db.from('sobre').select('*').order('orden').range(a, b));
			return filas?.map(normalizarSobre) ?? null;
		},
		async guardarSobre(x) {
			const { sobre_id, ...campos } = x;
			return guardar('sobre', 'sobre_id', sobre_id, campos);
		},
		async borrarSobre(id) {
			const { error } = await db.from('sobre').delete().eq('sobre_id', id);
			revisar(error);
		},
		async anotaciones(desde, hasta) {
			const filas = await opcional<Record<string, unknown>>((a, b) =>
				db.from('anotacion').select('*').gte('fecha', desde).lte('fecha', hasta).order('fecha', { ascending: false }).range(a, b)
			);
			return filas?.map(normalizarAnotacion) ?? null;
		},
		async guardarAnotacion(x) {
			const id = usuarioId ?? (await fuente.usuario())?.usuario_id;
			if (!id) throw new Error('Usuario sin datos vinculados');
			const { data, error } = await db.from('anotacion').insert({ usuario_id: id, ...x }).select('anotacion_id').single();
			revisar(error);
			return String((data as { anotacion_id: string }).anotacion_id);
		},
		async borrarAnotacion(id) {
			const { error } = await db.from('anotacion').delete().eq('anotacion_id', id);
			revisar(error);
		},
		async estadoSobres() {
			return opcional((a, b) => db.from('estado_sobre').select('*').range(a, b));
		},
		async pagosCiclo() {
			const filas = await opcional<Record<string, unknown>>((a, b) =>
				db.from('pagos_ciclo').select('*').order('ciclo').order('fecha', { nullsFirst: false }).order('nombre').range(a, b)
			);
			return filas?.map(normalizarPagoCiclo) ?? null;
		},
		async marcarPago(ciclo, clave, pagado) {
			const { error } =
				pagado == null
					? await db.from('pago_marcado').delete().eq('ciclo', ciclo).eq('clave', clave)
					: await db
							.from('pago_marcado')
							.upsert({ usuario_id: await miId(), ciclo, clave, pagado, actualizado: new Date().toISOString() }, { onConflict: 'usuario_id,ciclo,clave' });
			revisar(error);
		},
		async compras(desde) {
			const filas = await opcional<Record<string, unknown>>((a, b) =>
				db.from('compra').select('*, compra_item(*)').or(`abierta.eq.true,creada.gte.${desde}`).order('creada', { ascending: false }).range(a, b)
			);
			return filas?.map(normalizarCompra) ?? null;
		},
		async crearCompra(sobreId, lugar) {
			const { data, error } = await db.from('compra').insert({ usuario_id: await miId(), sobre_id: sobreId, lugar }).select('compra_id').single();
			revisar(error);
			return String((data as { compra_id: string }).compra_id);
		},
		async agregarItem(compraId, item) {
			const { error } = await db.from('compra_item').insert({ usuario_id: await miId(), compra_id: compraId, ...item });
			revisar(error);
		},
		async borrarItem(itemId) {
			const { error } = await db.from('compra_item').delete().eq('item_id', itemId);
			revisar(error);
		},
		async cerrarCompra(compraId, medio) {
			const { error } = await db.rpc('cerrar_compra', { p_compra: compraId, p_medio: medio });
			revisar(error);
		},
		async descartarCompra(compraId) {
			const { error } = await db.from('compra').delete().eq('compra_id', compraId).eq('abierta', true);
			revisar(error);
		},
		async miHogar() {
			const { data, error } = await db.rpc('mi_hogar');
			if (error) {
				if (falta(error)) return { ...HOGAR_SOLO };
				throw new Error(error.message);
			}
			const h = data as Partial<Hogar> | null;
			return { ...HOGAR_SOLO, ...h, miembros: h?.miembros ?? [], invitaciones: h?.invitaciones ?? [] };
		},
		async aceptarInvitacion() {
			const { data, error } = await db.rpc('aceptar_invitacion');
			if (error) return false;
			usuarioId = null;
			return data === true;
		},
		async invitar(email) {
			const { error } = await db.rpc('invitar_hogar', { p_email: email });
			revisar(error);
		},
		async cancelarInvitacion(email) {
			const { error } = await db.rpc('cancelar_invitacion', { p_email: email });
			revisar(error);
		},
		async quitarMiembro(id) {
			const { error } = await db.rpc('quitar_miembro', { p_usuario: id });
			revisar(error);
		},
		async compartidos() {
			return opcional<ProductoCompartido>((a, b) => db.from('producto_compartido').select('banco, producto_nombre').range(a, b));
		},
		async guardarCompartidos(lista) {
			const { error } = await db.from('producto_compartido').delete().not('banco', 'is', null);
			revisar(error);
			if (!lista.length) return;
			const { error: e2 } = await db.from('producto_compartido').insert(lista);
			revisar(e2);
		},
		async ultimaActualizacion() {
			const filas = await opcional<Record<string, unknown>>((a, b) =>
				db.from('solicitud_actualizacion').select('*').order('creada', { ascending: false }).range(a, Math.min(b, a))
			);
			const r = filas?.[0];
			return r ? ({ ...(r as unknown as Actualizacion), pasos: (r.pasos as Record<string, string>) ?? {} } as Actualizacion) : null;
		},
		async pedirActualizacion() {
			const { error } = await db.rpc('pedir_actualizacion');
			if (error && /hace menos de 10 minutos/.test(error.message)) throw new ErrorDuplicado(error.message);
			revisar(error);
		},
		async balanceActual() {
			const filas = await opcional<Record<string, unknown>>((a, b) => db.from('balance_actual').select('lado, tipo, entidad, nombre, monto').range(a, b));
			return filas?.map((r) => ({ ...(r as unknown as PartidaBalance), monto: num(r.monto) ?? 0 })) ?? null;
		},
		async fotosBalance() {
			const filas = await opcional<Record<string, unknown>>((a, b) => db.from('foto_balance').select('fecha, activos, pasivos').order('fecha').range(a, b));
			return filas?.map((r) => ({ fecha: String(r.fecha), activos: num(r.activos) ?? 0, pasivos: num(r.pasivos) ?? 0 })) ?? null;
		},
		async resultadoMensual(desde) {
			const filas = await opcional<Record<string, unknown>>((a, b) => db.from('resultado_mensual').select('mes, tipo_flujo, categoria, monto, cantidad').gte('mes', desde).range(a, b));
			return filas?.map((r) => ({ ...(r as unknown as ResultadoMes), monto: num(r.monto) ?? 0, cantidad: num(r.cantidad) ?? 0 })) ?? null;
		},
		async libro(banco, producto, limite) {
			const { data, error } = await db
				.from('libro')
				.select('movimiento_id, fecha, glosa, comercio, categoria, estado, abono, cargo, saldo')
				.eq('banco', banco)
				.eq('producto_nombre', producto)
				.order('fecha', { ascending: false })
				.order('movimiento_id', { ascending: false })
				.limit(limite);
			if (error) {
				if (falta(error)) return null;
				throw new Error(error.message);
			}
			return (data ?? []).map((r) => ({ ...(r as unknown as FilaLibro), abono: num(r.abono) ?? 0, cargo: num(r.cargo) ?? 0, saldo: num(r.saldo) }));
		},
		async conciliacion() {
			const [banco, saldos] = await Promise.all([
				opcional<Conciliacion>((a, b) => db.from('conciliacion').select('ambito, sujeto, detalle, cuadra, revisado').range(a, b)),
				opcional<Record<string, unknown>>((a, b) => db.from('conciliacion_saldos').select('*').order('hasta', { ascending: false }).range(a, b))
			]);
			if (!banco) return null;
			const vistos = new Set<string>();
			const deSaldos: Conciliacion[] = (saldos ?? [])
				.filter((r) => !vistos.has(`${r.banco}|${r.nombre}`) && vistos.add(`${r.banco}|${r.nombre}`))
				.map((r) => {
					const diferencia = num(r.diferencia) ?? 0;
					return {
						ambito: 'saldo',
						sujeto: `${r.nombre} · ${r.banco}`,
						detalle: `Saldo del ${r.desde} + movimientos hasta el ${r.hasta} ${diferencia === 0 ? '= saldo del banco' : `difiere en ${diferencia} del saldo del banco`}`,
						cuadra: diferencia === 0,
						revisado: String(r.hasta)
					};
				});
			return [...banco, ...deSaldos];
		},
		async usoCredito() {
			const filas = await opcional<Record<string, unknown>>((a, b) => db.from('uso_credito').select('*').order('ciclo', { ascending: false }).range(a, b));
			return (
				filas?.map((r) => ({
					...(r as unknown as UsoCredito),
					compras_tarjeta: num(r.compras_tarjeta) ?? 0,
					giros_linea: num(r.giros_linea) ?? 0,
					n_compras: num(r.n_compras) ?? 0,
					n_giros: num(r.n_giros) ?? 0
				})) ?? null
			);
		},
		async topesCredito() {
			const filas = await opcional<Record<string, unknown>>((a, b) => db.from('tope_credito').select('tipo, inicial, meta, bajada_pct, desde_ciclo').range(a, b));
			return filas?.map((r) => ({ ...(r as unknown as TopeCredito), inicial: num(r.inicial) ?? 0, meta: num(r.meta) ?? 0, bajada_pct: num(r.bajada_pct) ?? 0 })) ?? null;
		},
		async guardarTopeCredito(t) {
			const { error } = await db.from('tope_credito').upsert({ usuario_id: await miId(), ...t, actualizado: new Date().toISOString() }, { onConflict: 'usuario_id,tipo' });
			revisar(error);
		},
		async categoriasSugeridas() {
			const filas = await opcional<Record<string, unknown>>((a, b) =>
				db.from('categoria_sugerida').select('movimiento_id, comercio_clave, categoria, fuente, veces').range(a, b)
			);
			return filas?.map((r) => ({ ...(r as unknown as { movimiento_id: string; comercio_clave: string; categoria: string; fuente: 'movimiento' | 'frecuente' }), veces: num(r.veces) ?? 0 })) ?? null;
		},
		async categorizacionPendiente() {
			const id = await idOpcional();
			const filas = await opcional<Record<string, unknown>>((a, b) => delTitular(db.from('categorizacion_pendiente').select('*'), id).order('mes', { ascending: false }).range(a, b));
			return (
				filas?.map((r) => ({
					mes: String(r.mes),
					cantidad: num(r.cantidad) ?? 0,
					monto: num(r.monto) ?? 0,
					con_sugerencia: num(r.con_sugerencia) ?? 0,
					cuotas_por_declarar: num(r.cuotas_por_declarar) ?? 0,
					monto_cuotas_por_declarar: num(r.monto_cuotas_por_declarar) ?? 0
				})) ?? null
			);
		},
		async reglasComercio() {
			return opcional((a, b) => db.from('categoria_comercio').select('comercio_clave, categoria').order('comercio_clave').range(a, b));
		},
		async categorizarMovimiento(movimientoId, categoria) {
			const { error } = await db.rpc('categorizar_movimiento', { p_movimiento_id: movimientoId, p_categoria: categoria });
			revisar(error);
		},
		async categorizarComercio(comercioClave, categoria) {
			const { data, error } = await db.rpc('categorizar_comercio', { p_comercio_clave: comercioClave, p_categoria: categoria });
			revisar(error);
			return num(data) ?? 0;
		},
		async declararCuotas(movimientoId, cuotas) {
			const { error } = await db.rpc('declarar_cuotas', { p_movimiento_id: movimientoId, p_cuotas: cuotas });
			revisar(error);
		},
		async comprasEnCuotas() {
			const filas = await opcional<Record<string, unknown>>((a, b) => db.from('compra_en_cuotas').select('*').order('fecha_hasta', { ascending: false }).range(a, b));
			return filas?.map(normalizarCompraCuotas) ?? null;
		},
		async topesGasto() {
			const filas = await opcional<Record<string, unknown>>((a, b) => db.from('tope_gasto').select('*').order('orden').order('creado').range(a, b));
			return filas?.map(normalizarTope) ?? null;
		},
		async guardarTopeGasto(t) {
			const { tope_id, ...campos } = t;
			return guardar('tope_gasto', 'tope_id', tope_id, campos);
		},
		async borrarTopeGasto(id) {
			const { error } = await db.from('tope_gasto').delete().eq('tope_id', id);
			revisar(error);
		},
		async ordenarTopesGasto(ids) {
			for (const [i, id] of ids.entries()) {
				const { error } = await db.from('tope_gasto').update({ orden: i + 1 }).eq('tope_id', id);
				revisar(error);
			}
		},
		async estadoTopes() {
			const id = await idOpcional();
			const filas = await opcional<Record<string, unknown>>((a, b) => delTitular(db.from('estado_tope_gasto').select('*'), id).order('orden').order('nombre').range(a, b));
			return filas?.map(normalizarEstadoTope) ?? null;
		},
		async topeGastoHoy() {
			const id = await idOpcional();
			const filas = await opcional<Record<string, unknown>>((a, b) => delTitular(db.from('tope_gasto_hoy').select('*'), id).range(a, b));
			const r = filas?.[0];
			if (!r) return null;
			return {
				hoy: String(r.hoy),
				referencia_diaria: num(r.referencia_diaria) ?? 0,
				gasto_hoy: num(r.gasto_hoy) ?? 0,
				restante_hoy: num(r.restante_hoy) ?? 0,
				gasto_total_hoy: num(r.gasto_total_hoy) ?? 0,
				sin_categoria_hoy: num(r.sin_categoria_hoy) ?? 0,
				topes: num(r.topes) ?? 0
			} satisfies TopeGastoHoy;
		},
		async comprometidoProximo() {
			const id = await idOpcional();
			const filas = await opcional<Record<string, unknown>>((a, b) =>
				delTitular(db.from('comprometido_proximo').select('*'), id).order('fecha', { nullsFirst: false }).order('nombre').range(a, b)
			);
			return filas?.map(normalizarComprometido) ?? null;
		},
		async comprometidoProximoResumen() {
			const id = await idOpcional();
			const filas = await opcional<Record<string, unknown>>((a, b) => delTitular(db.from('comprometido_proximo_resumen').select('*'), id).range(a, b));
			const r = filas?.[0];
			return r ? normalizarComprometidoResumen(r) : null;
		},
		async planDeuda() {
			const id = await idOpcional();
			const filas = await opcional<Record<string, unknown>>((a, b) => delTitular(db.from('plan_deuda_estado').select('*'), id).order('posicion').range(a, b));
			return filas?.map(normalizarPlanItem) ?? null;
		},
		async planDeudaResumen() {
			const id = await idOpcional();
			const filas = await opcional<Record<string, unknown>>((a, b) => delTitular(db.from('plan_deuda_resumen').select('*'), id).range(a, b));
			const r = filas?.[0];
			return r ? normalizarPlanResumen(r) : null;
		},
		async agregarDeudaPlan(origen, referencia, nombre) {
			const { data, error } = await db.rpc('agregar_deuda_plan', { p_origen: origen, p_referencia: referencia, p_nombre: nombre ?? null });
			if (error && /ya está en el plan/.test(error.message)) throw new ErrorDuplicado(error.message);
			revisar(error);
			return String(data);
		},
		async ordenarPlanDeuda(ids) {
			const { error } = await db.rpc('ordenar_plan_deuda', { p_ids: ids });
			revisar(error);
		},
		async quitarDeudaPlan(id) {
			const { error } = await db.from('plan_deuda').delete().eq('plan_deuda_id', id);
			revisar(error);
		},
		async guardarColchon(objetivo, actual) {
			const { error } = await db
				.from('perfil')
				.upsert({ usuario_id: await miId(), colchon_objetivo: objetivo, colchon_actual: actual, actualizado: new Date().toISOString() }, { onConflict: 'usuario_id' });
			revisar(error);
		},
		async avisos() {
			const id = await idOpcional();
			const filas = await opcional<Record<string, unknown>>((a, b) => delTitular(db.from('aviso').select('*'), id).order('prioridad').range(a, b));
			return (
				filas?.map((r) => ({
					tipo: r.tipo as Aviso['tipo'],
					prioridad: num(r.prioridad) ?? 3,
					clave: String(r.clave),
					nombre: texto(r.nombre),
					monto: num(r.monto),
					cantidad: num(r.cantidad),
					fecha: texto(r.fecha)
				})) ?? null
			);
		},
		async itemsFrecuentes() {
			const filas =
				(await opcional<Record<string, unknown>>((a, b) =>
					db.from('compra_item').select('nombre, precio, creado').order('creado', { ascending: false }).range(a, Math.min(b, a + 499))
				)) ?? [];
			return frecuentes(filas.map((r) => ({ nombre: String(r.nombre), precio: num(r.precio) ?? 0 })));
		}
	};

	// En un hogar las vistas traen una fila por persona: se leen las del titular
	function delTitular<Q>(q: Q, id: string | null): Q {
		return id ? (q as unknown as { eq(columna: string, valor: string): Q }).eq('usuario_id', id) : q;
	}

	async function idOpcional(): Promise<string | null> {
		return usuarioId ?? (await fuente.usuario())?.usuario_id ?? null;
	}

	async function miId(): Promise<string> {
		const id = usuarioId ?? (await fuente.usuario())?.usuario_id;
		if (!id) throw new Error('Usuario sin datos vinculados');
		return id;
	}

	async function guardar(tabla: string, clave: string, id: string | null, campos: Record<string, unknown>) {
		if (id) {
			const { error } = await db.from(tabla).update(campos).eq(clave, id);
			return revisar(error);
		}
		const usuario = usuarioId ?? (await fuente.usuario())?.usuario_id;
		if (!usuario) throw new Error('Usuario sin datos vinculados');
		const { error } = await db.from(tabla).insert({ usuario_id: usuario, ...campos });
		revisar(error);
	}
	return fuente;
}

function normalizarMovimiento(r: Record<string, unknown>): MovimientoCategorizado {
	const monto = num(r.monto) ?? 0;
	return {
		...(r as unknown as MovimientoCategorizado),
		monto,
		monto_total_compra: num(r.monto_total_compra),
		cuota_actual: num(r.cuota_actual),
		cuotas_total: num(r.cuotas_total),
		comercio_clave: texto(r.comercio_clave),
		categoria_banco: String(r.categoria_banco ?? r.categoria),
		tipo_flujo_banco: (r.tipo_flujo_banco ?? r.tipo_flujo) as MovimientoCategorizado['tipo_flujo'],
		origen_categoria: (r.origen_categoria as MovimientoCategorizado['origen_categoria']) ?? 'banco',
		monto_banco: num(r.monto_banco) ?? monto,
		cuotas_declaradas: num(r.cuotas_declaradas),
		cuotas_por_declarar: r.cuotas_por_declarar === true
	};
}

function normalizarTope(r: Record<string, unknown>): TopeGasto {
	return {
		tope_id: String(r.tope_id),
		nombre: String(r.nombre ?? ''),
		periodo: (r.periodo as TopeGasto['periodo']) ?? 'mes',
		monto: num(r.monto) ?? 0,
		categorias: Array.isArray(r.categorias) ? r.categorias.map(String) : [],
		orden: num(r.orden) ?? 0,
		activo: r.activo !== false
	};
}

function normalizarEstadoTope(r: Record<string, unknown>): EstadoTopeGasto {
	return {
		tope_id: texto(r.tope_id),
		nombre: String(r.nombre ?? ''),
		periodo: (r.periodo as EstadoTopeGasto['periodo']) ?? 'mes',
		categorias: Array.isArray(r.categorias) ? r.categorias.map(String) : [],
		monto: num(r.monto),
		inicio: String(r.inicio),
		fin: String(r.fin),
		dias_periodo: num(r.dias_periodo) ?? 1,
		dias_transcurridos: num(r.dias_transcurridos) ?? 1,
		gastado: num(r.gastado) ?? 0,
		cantidad: num(r.cantidad) ?? 0,
		restante: num(r.restante),
		porcentaje: num(r.porcentaje),
		proporcional: num(r.proporcional),
		ritmo: num(r.ritmo),
		equivalente_diario: num(r.equivalente_diario),
		estado: (r.estado as EstadoTopeGasto['estado']) ?? 'ok',
		orden: num(r.orden) ?? 0
	};
}

function normalizarCompraCuotas(r: Record<string, unknown>): CompraEnCuotas {
	return {
		...(r as unknown as CompraEnCuotas),
		monto_compra: num(r.monto_compra) ?? 0,
		cuota: num(r.cuota) ?? 0,
		cuota_actual: num(r.cuota_actual),
		cuotas_total: num(r.cuotas_total) ?? 1,
		cuotas_restantes: num(r.cuotas_restantes) ?? 0,
		saldo: num(r.saldo) ?? 0,
		declarada: r.declarada === true,
		instancia: num(r.instancia) ?? 1,
		movimientos: Array.isArray(r.movimientos) ? r.movimientos.map(String) : [String(r.movimiento_id)]
	};
}

function normalizarComprometido(r: Record<string, unknown>): ComprometidoProximo {
	return {
		...(r as unknown as ComprometidoProximo),
		monto: num(r.monto) ?? 0,
		por_pagar: num(r.por_pagar) ?? 0,
		estimado: r.estimado === true,
		contado_sin_facturar: num(r.contado_sin_facturar),
		cuotas_nuevas: num(r.cuotas_nuevas),
		cuotas_tarjeta: num(r.cuotas_tarjeta),
		saldo_vencido: num(r.saldo_vencido)
	};
}

const MONTOS_COMPROMETIDO = [
	'total', 'tarjetas_facturadas', 'tarjetas_estimadas', 'contado_sin_facturar', 'cuotas_tarjeta', 'cuotas_nuevas',
	'saldo_vencido', 'creditos', 'dividendo', 'pagos_fijos', 'deudas_manuales', 'por_pagar'
] as const;

function normalizarComprometidoResumen(r: Record<string, unknown>): ComprometidoProximoResumen {
	const montos = Object.fromEntries(MONTOS_COMPROMETIDO.map((k) => [k, num(r[k]) ?? 0])) as Record<(typeof MONTOS_COMPROMETIDO)[number], number>;
	return {
		ciclo: String(r.ciclo),
		ciclo_inicio: String(r.ciclo_inicio),
		ciclo_fin: String(r.ciclo_fin),
		...montos,
		ingreso_referencia: num(r.ingreso_referencia),
		margen: num(r.margen)
	};
}

function normalizarPlanItem(r: Record<string, unknown>): PlanDeudaItem {
	return {
		...(r as unknown as PlanDeudaItem),
		posicion: num(r.posicion) ?? 0,
		orden: num(r.orden) ?? 0,
		monto_compra: num(r.monto_compra),
		saldo_inicial: num(r.saldo_inicial) ?? 0,
		saldo: num(r.saldo),
		pagado: num(r.pagado),
		avance_porcentaje: num(r.avance_porcentaje),
		cuota_mensual: num(r.cuota_mensual),
		cuotas_restantes: num(r.cuotas_restantes),
		tasa_mensual: num(r.tasa_mensual),
		cuotas_total: num(r.cuotas_total),
		instancia: num(r.instancia)
	};
}

function normalizarPlanResumen(r: Record<string, unknown>): PlanDeudaResumen {
	const n = (k: string) => num(r[k]);
	return {
		meta_id: texto(r.meta_id),
		meta_nombre: texto(r.meta_nombre),
		meta_origen: (r.meta_origen as PlanDeudaResumen['meta_origen']) ?? null,
		meta_saldo: n('meta_saldo'),
		meta_saldo_inicial: n('meta_saldo_inicial'),
		meta_pagado: n('meta_pagado'),
		meta_avance_porcentaje: n('meta_avance_porcentaje'),
		meta_cuota_mensual: n('meta_cuota_mensual'),
		deudas: n('deudas') ?? 0,
		deudas_saldadas: n('deudas_saldadas') ?? 0,
		saldo_plan: n('saldo_plan') ?? 0,
		saldo_inicial_plan: n('saldo_inicial_plan') ?? 0,
		avance_plan_porcentaje: n('avance_plan_porcentaje'),
		ingreso_referencia: n('ingreso_referencia'),
		pagos_ciclo: n('pagos_ciclo') ?? 0,
		topes_mes: n('topes_mes') ?? 0,
		sobrante: n('sobrante'),
		sobrante_sugerido: n('sobrante_sugerido'),
		abono_sugerido: n('abono_sugerido'),
		colchon_objetivo: n('colchon_objetivo'),
		colchon_actual: n('colchon_actual') ?? 0,
		colchon_falta: n('colchon_falta'),
		colchon_porcentaje: n('colchon_porcentaje')
	};
}

function normalizarCaja(r: Record<string, unknown>): CajaResumen {
	const linea = r.financiado_con_linea;
	return {
		...(r as unknown as CajaResumen),
		datos_completos: r.datos_completos !== false,
		alerta_tarjeta_con_linea: r.alerta_tarjeta_con_linea === true || linea === true || (typeof linea === 'number' && linea > 0),
		monto_tarjeta_con_linea: num(r.monto_tarjeta_con_linea) ?? (typeof linea === 'number' ? linea : null)
	};
}

function normalizarPagoCiclo(r: Record<string, unknown>): PagoCiclo {
	return {
		...(r as unknown as PagoCiclo),
		monto: num(r.monto) ?? 0,
		monto_minimo: num(r.monto_minimo),
		pagado_banco: num(r.pagado_banco) ?? 0,
		por_pagar: num(r.por_pagar) ?? 0,
		por_pagar_minimo: num(r.por_pagar_minimo) ?? 0,
		comprometido: num(r.comprometido) ?? 0,
		marcado: r.marcado == null ? null : r.marcado === true
	};
}

function normalizarCompra(r: Record<string, unknown>): Compra {
	const items = (r.compra_item as Record<string, unknown>[] | null) ?? [];
	return {
		compra_id: String(r.compra_id),
		sobre_id: String(r.sobre_id),
		lugar: String(r.lugar),
		abierta: r.abierta === true,
		creada: String(r.creada),
		cerrada: texto(r.cerrada),
		creado_por: texto(r.creado_por),
		items: items
			.map((i) => ({ item_id: String(i.item_id), nombre: String(i.nombre), cantidad: num(i.cantidad) ?? 1, precio: num(i.precio) ?? 0, creado: String(i.creado) }))
			.sort((a, b) => a.creado.localeCompare(b.creado))
			.map(({ creado: _, ...i }) => i)
	};
}

function normalizarCompromiso(r: Record<string, unknown>): LoQueViene {
	return {
		fecha: texto(r.fecha ?? r.fecha_pago ?? r.vencimiento),
		origen: String(r.origen ?? 'otro'),
		nombre: String(r.nombre ?? r.detalle ?? ''),
		detalle: texto(r.detalle ?? r.concepto),
		monto: Math.abs(num(r.monto) ?? 0),
		monto_minimo: num(r.monto_minimo ?? r.pago_minimo),
		disponible_para_vivir_ajustado: num(r.disponible_para_vivir_ajustado)
	};
}

function normalizarDeuda(r: Record<string, unknown>): DeudaTodas {
	const origen = r.origen === 'manual' ? 'manual' : 'banco';
	const manualId = texto(r.deuda_manual_id ?? (origen === 'manual' ? r.id : null));
	return {
		clave: origen === 'manual' ? `manual|${manualId}` : `banco|${r.banco ?? r.acreedor}|${r.tipo}|${r.nombre}`,
		origen,
		deuda_manual_id: manualId,
		nombre: String(r.nombre ?? ''),
		acreedor: String(r.acreedor ?? r.banco ?? ''),
		tipo: String(r.tipo ?? 'otro'),
		saldo_clp: Math.round(num(r.saldo_clp) ?? 0),
		tasa_mensual: num(r.tasa_mensual),
		cuota_minima: num(r.cuota_minima),
		// Sin cuota_fija en la vista, los créditos en cuotas usan su cuota mínima como cuota fija
		cuota_fija: num(r.cuota_fija) ?? (['consumo', 'hipotecario', 'automotriz', 'educacion'].includes(String(r.tipo)) ? num(r.cuota_minima) : null),
		cuotas_restantes: num(r.cuotas_restantes),
		proximo_pago: texto(r.proximo_pago)
	};
}

function normalizarPagoFijo(r: Record<string, unknown>): PagoFijo {
	return {
		pago_fijo_id: String(r.pago_fijo_id ?? r.id),
		nombre: String(r.nombre ?? ''),
		categoria: String(r.categoria ?? 'sin_categoria'),
		monto: num(r.monto) ?? 0,
		dia_vencimiento: num(r.dia_vencimiento) ?? 1,
		desde: String(r.desde ?? '2000-01-01'),
		hasta: texto(r.hasta),
		meses_pausa: Array.isArray(r.meses_pausa) ? r.meses_pausa.map(Number) : [],
		activo: r.activo !== false
	};
}

function normalizarDeudaManual(r: Record<string, unknown>): DeudaManual {
	return {
		deuda_manual_id: String(r.deuda_manual_id ?? r.id),
		nombre: String(r.nombre ?? ''),
		acreedor: texto(r.acreedor),
		tipo: (r.tipo as DeudaManual['tipo']) ?? 'otro',
		saldo: num(r.saldo) ?? 0,
		tasa_mensual: num(r.tasa_mensual),
		cuota_minima: num(r.cuota_minima),
		// Sin cuota_fija en la vista, los créditos en cuotas usan su cuota mínima como cuota fija
		cuota_fija: num(r.cuota_fija) ?? (['consumo', 'hipotecario', 'automotriz', 'educacion'].includes(String(r.tipo)) ? num(r.cuota_minima) : null),
		cuotas_restantes: num(r.cuotas_restantes),
		dia_pago: num(r.dia_pago),
		proximo_pago: texto(r.proximo_pago),
		activo: r.activo !== false
	};
}

function normalizarSobre(r: Record<string, unknown>): Sobre {
	return {
		sobre_id: String(r.sobre_id ?? r.id),
		nombre: String(r.nombre ?? ''),
		categoria: String(r.categoria ?? 'sin_categoria'),
		monto: num(r.monto) ?? 0,
		periodo: r.periodo === 'mes' ? 'mes' : 'semana',
		esencial: r.esencial === true,
		orden: num(r.orden) ?? 0,
		activo: r.activo !== false
	};
}

function normalizarAnotacion(r: Record<string, unknown>): Anotacion {
	return {
		anotacion_id: String(r.anotacion_id ?? r.id),
		sobre_id: String(r.sobre_id),
		fecha: String(r.fecha).slice(0, 10),
		monto: num(r.monto) ?? 0,
		nota: texto(r.nota),
		medio: (r.medio as Anotacion['medio']) ?? 'debito',
		movimiento_id: texto(r.movimiento_id),
		creado: texto(r.creado ?? r.creado_en)
	};
}
