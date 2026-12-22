import { fail } from '@sveltejs/kit';
import { cicloDe } from '$lib/caja';
import { topeDelCiclo, topeSugerido } from '$lib/credito';
import { ErrorNoDisponible } from '$lib/datos';
import type { TipoTopeCredito, TopeCredito, UsoCredito } from '$lib/datos/tipos';
import { finDeMes, hoyChile, mesActual, sumarMeses } from '$lib/fechas';
import { entero } from '$lib/formularios';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ locals }) => {
	const actual = mesActual();
	const anterior = sumarMeses(actual, -1);
	const hoy = hoyChile();
	const d = locals.datos;
	const [deudas, cuotas, resumen, facturados, credito, perfil, usoCredito, topesCredito, plan, planResumen] = await Promise.all([
		d.deudas(),
		d.cuotasMes(sumarMeses(actual, 1), sumarMeses(actual, 12)),
		d.resumenMensual(sumarMeses(actual, -5), actual),
		d.movimientos({ estado: 'facturado', desde: anterior, hasta: finDeMes(anterior) }),
		d.creditoMes(actual),
		d.perfil(),
		d.usoCredito().catch(() => null),
		d.topesCredito().catch(() => null),
		d.planDeuda().catch(() => null),
		d.planDeudaResumen().catch(() => null)
	]);

	// Facturado del último período: cargos facturados del mes anterior por tarjeta
	const facturado: Record<string, number> = {};
	for (const m of facturados.filas) {
		if (m.producto_tipo !== 'tarjeta' || m.monto >= 0) continue;
		const k = `${m.banco}|${m.producto_nombre}`;
		facturado[k] = (facturado[k] ?? 0) - m.monto;
	}
	return {
		actual,
		anterior,
		hoy,
		deudas,
		cuotas,
		resumen,
		facturado,
		credito,
		tope: perfil?.tope_carga_cuotas_pct ?? 30,
		ingresoDeclarado: perfil?.ingreso_mensual_neto != null,
		topesCredito: usoCredito && topesCredito ? armarTopes(usoCredito, topesCredito, hoy) : null,
		plan,
		planResumen
	};
};

// Uso del ciclo en curso contra su tope, para tarjetas y para la línea
function armarTopes(uso: UsoCredito[], topes: TopeCredito[], hoy: string) {
	const ciclo = cicloDe(hoy);
	const actual = uso.find((u) => u.ciclo === ciclo.ciclo);
	const anterior = uso.find((u) => u.ciclo === sumarMeses(ciclo.ciclo, -1));
	const fila = (tipo: TipoTopeCredito) => {
		const usado = (tipo === 'tarjetas' ? actual?.compras_tarjeta : actual?.giros_linea) ?? 0;
		const previo = (tipo === 'tarjetas' ? anterior?.compras_tarjeta : anterior?.giros_linea) ?? 0;
		const t = topes.find((x) => x.tipo === tipo) ?? null;
		return {
			tipo,
			usado,
			veces: (tipo === 'tarjetas' ? actual?.n_compras : actual?.n_giros) ?? 0,
			previo,
			config: t,
			tope: t ? topeDelCiclo(t, ciclo.ciclo) : null,
			proximo: t ? topeDelCiclo(t, sumarMeses(ciclo.ciclo, 1)) : null,
			sugerido: topeSugerido(previo || usado)
		};
	};
	return { ciclo, filas: [fila('tarjetas'), fila('linea')] };
}

export const actions: Actions = {
	topeCredito: async ({ request, locals }) => {
		const form = await request.formData();
		const tipo = String(form.get('tipo') ?? '') as TipoTopeCredito;
		const tope = entero(form.get('tope'));
		const meta = entero(form.get('meta')) ?? 0;
		const bajada = Number(String(form.get('bajada') ?? '10').replace(',', '.'));
		if (tipo !== 'tarjetas' && tipo !== 'linea') return fail(400, { error: 'Solicitud inválida.' });
		if (tope == null || tope > 100_000_000) return fail(400, { error: 'Escribe el tope de este ciclo.' });
		if (meta > tope) return fail(400, { error: 'La meta no puede ser mayor que el tope de este ciclo.' });
		if (!Number.isFinite(bajada) || bajada < 0 || bajada > 50) return fail(400, { error: 'La bajada por ciclo va de 0% a 50%.' });
		try {
			await locals.datos.guardarTopeCredito({ tipo, inicial: tope, meta, bajada_pct: bajada, desde_ciclo: cicloDe(hoyChile()).ciclo });
		} catch (e) {
			return fail(500, { error: e instanceof ErrorNoDisponible ? 'Los topes necesitan una actualización de la base de datos.' : 'No pudimos guardar el tope.' });
		}
		return { ok: 'tope' };
	}
};
