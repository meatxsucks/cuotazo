import { fail } from '@sveltejs/kit';
import { porCategoria } from '$lib/agregados';
import { cicloDe, compromisosHastaSueldo, proximoSueldo } from '$lib/caja';
import { ErrorNoDisponible } from '$lib/datos';
import type { CajaCiclo, FuenteDatos } from '$lib/datos/tipos';
import { finDeMes, hoyChile, mesDe, mesDeParametro, sumarDias, sumarMeses } from '$lib/fechas';
import { entero } from '$lib/formularios';
import { balanceMes, planCiclo, sobresDelMes } from '$lib/mes';
import { proximaFacturacion } from '$lib/pagos';
import { promedioGasto } from '$lib/promedio';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ locals, url }) => {
	const d = locals.datos;
	const hoy = hoyChile();
	const enCurso = url.searchParams.get('ciclo') !== 'proximo';
	const [pagosCiclo, sobres, estados, saldos, perfil, deudas] = await Promise.all([d.pagosCiclo(), d.sobres(), d.estadoSobres(), d.saldos(), d.perfil(), d.deudas()]);
	if (!pagosCiclo) return { disponible: false as const, enCurso, hoy };

	const actual = cicloDe(hoy);
	const pagos = pagosCiclo.filter((p) => p.en_curso === enCurso);
	const ciclo = pagos[0] ? { ciclo: pagos[0].ciclo, inicio: pagos[0].ciclo_inicio, fin: pagos[0].ciclo_fin } : enCurso ? actual : cicloDe(sumarDias(actual.fin, 1));
	const caja = enCurso ? await d.cajaCiclo(sumarMeses(actual.ciclo, -5)) : null;
	const sueldo = caja?.filter((c) => c.ciclo === ciclo.ciclo && c.grupo === 'sueldo').reduce((t, c) => t + c.entradas, 0) ?? 0;
	const ingreso = sueldo || (perfil?.ingreso_mensual_neto ?? 0);
	const saldoHoy = saldos.reduce((t, s) => t + s.saldo_disponible, 0);
	const delMes = sobresDelMes(sobres ?? [], estados ?? [], enCurso);

	return {
		disponible: true as const,
		enCurso,
		hoy,
		ciclo,
		pagos,
		facturacion: proximaFacturacion(deudas, hoy),
		sobres: delMes,
		ingreso,
		ingresoReal: sueldo > 0,
		saldoHoy,
		balance: balanceMes(pagos, delMes, ingreso, enCurso ? saldoHoy : null),
		plan: enCurso ? planCiclo(pagos, delMes, saldoHoy) : [],
		extra: enCurso ? await detalleDelMes(locals.datos, url, hoy, caja) : null
	};
};

// Saldos, lo que vence antes del sueldo, caja por ciclo y consumo del mes calendario
async function detalleDelMes(d: FuenteDatos, url: URL, hoy: string, cajaCiclo: CajaCiclo[] | null) {
	const mes = mesDeParametro(url.searchParams.get('mes'));
	const cicloHoy = cicloDe(hoy).ciclo;
	const [saldos, publicaciones, cajaResumen, loQueViene, pagosFijos, manuales, deudas, perfil, resumen, gasto, historia] = await Promise.all([
		d.saldos(),
		d.publicaciones(),
		d.cajaResumen(),
		d.loQueViene(),
		d.pagosFijos(),
		d.deudasManuales(),
		d.deudas(),
		d.perfil(),
		d.resumenMensual(sumarMeses(mes, -1), mes),
		d.gastoDiario(mes, finDeMes(mes)),
		d.gastoDiario(sumarMeses(mesDe(hoy), -12), hoy)
	]);
	const cicloActual = cajaResumen?.find((c) => c.ciclo === cicloHoy);
	const sueldo = cicloActual?.proximo_sueldo ?? proximoSueldo(hoy, perfil?.dia_pago);
	const hasta = cicloActual?.ciclo_fin ?? sumarDias(sueldo, -1);
	const pedido = url.searchParams.get('caja');
	return {
		mes,
		saldos,
		saldosAl: publicaciones.find((p) => p.tabla === 'saldo_cuenta')?.publicado_en ?? saldos.find((s) => s.actualizado)?.actualizado ?? null,
		sueldo,
		compromisos: loQueViene ?? compromisosHastaSueldo({ hoy, hasta, deudas, pagosFijos: pagosFijos ?? [], deudasManuales: manuales ?? [] }),
		faltanTablas: pagosFijos === null || manuales === null,
		cajaResumen,
		cajaCiclo,
		cicloHoy,
		cicloVer: pedido && /^\d{4}-\d{2}$/.test(pedido) ? `${pedido}-01` : cicloHoy,
		actual: resumen.find((r) => r.mes === mes) ?? null,
		anterior: resumen.find((r) => r.mes === sumarMeses(mes, -1)) ?? null,
		categorias: porCategoria(gasto),
		promedio: promedioGasto(historia, hoy, 12)
	};
}

const SIN_TABLA = 'Esta pantalla necesita una actualización de la base de datos que aún no está aplicada.';

async function intentar(accion: () => Promise<unknown>, error: string, ok: string) {
	try {
		await accion();
		return { ok };
	} catch (e) {
		return fail(500, { error: e instanceof ErrorNoDisponible ? SIN_TABLA : error });
	}
}

export const actions: Actions = {
	marcar: async ({ request, locals }) => {
		const form = await request.formData();
		const ciclo = String(form.get('ciclo') ?? '');
		const clave = String(form.get('clave') ?? '');
		const valor = String(form.get('valor') ?? '');
		if (!/^\d{4}-\d{2}-01$/.test(ciclo) || !clave || !['pagado', 'pendiente', 'auto'].includes(valor)) return fail(400, { error: 'Solicitud inválida.' });
		const pagado = valor === 'auto' ? null : valor === 'pagado';
		return intentar(() => locals.datos.marcarPago(ciclo, clave, pagado), 'No pudimos guardar el pago. Intenta de nuevo.', 'marcado');
	},
	sobre: async ({ request, locals }) => {
		const form = await request.formData();
		const id = String(form.get('sobre_id') ?? '');
		const monto = entero(form.get('monto'));
		if (!monto || monto > 100_000_000) return fail(400, { error: 'Escribe un monto mayor a cero.' });
		const s = ((await locals.datos.sobres()) ?? []).find((x) => x.sobre_id === id);
		if (!s) return fail(400, { error: 'Sobre no encontrado.' });
		return intentar(() => locals.datos.guardarSobre({ ...s, monto }), 'No pudimos guardar el sobre.', 'sobre');
	},
	ingreso: async ({ request, locals }) => {
		const monto = entero((await request.formData()).get('ingreso'));
		if (!monto || monto < 1_000 || monto > 1_000_000_000) return fail(400, { error: 'Revisa el ingreso: escribe tu sueldo líquido mensual.' });
		const p = await locals.datos.perfil();
		return intentar(
			() =>
				locals.datos.guardarPerfil({
					ingreso_mensual_neto: monto,
					dia_pago: p?.dia_pago ?? null,
					meta_ahorro_mensual: p?.meta_ahorro_mensual ?? 0,
					tope_carga_cuotas_pct: p?.tope_carga_cuotas_pct ?? 30
				}),
			'No pudimos guardar el ingreso.',
			'ingreso'
		);
	}
};
