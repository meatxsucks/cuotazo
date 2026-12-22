import { hoyChile, mesDe, sumarMeses } from '$lib/fechas';
import { resumenDeberes } from '$lib/pagos';
import { promedioGasto } from '$lib/promedio';
import { ritmoMes } from '$lib/topes';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ locals }) => {
	const hoy = hoyChile();
	const d = locals.datos;
	const sinVista = () => null;
	const [hoyTope, estados, topes, gasto, plan, pagos, proximo, detalleProximo, avisos, pendiente] = await Promise.all([
		d.topeGastoHoy().catch(sinVista),
		d.estadoTopes().catch(sinVista),
		d.topesGasto().catch(sinVista),
		d.gastoDiario(sumarMeses(mesDe(hoy), -1), hoy),
		d.planDeudaResumen().catch(sinVista),
		d.pagosCiclo().catch(sinVista),
		d.comprometidoProximoResumen().catch(sinVista),
		d.comprometidoProximo().catch(sinVista),
		d.avisos().catch(sinVista),
		d.categorizacionPendiente().catch(sinVista)
	]);

	const enCurso = (pagos ?? []).filter((p) => p.en_curso);
	const promedio = promedioGasto(gasto, hoy, 1);

	return {
		hoy,
		// null = la migración de topes y plan aún no está aplicada
		disponible: estados !== null,
		hoyTope,
		ritmoMes: topes ? ritmoMes(topes, gasto, hoy) : null,
		topes: (estados ?? []).filter((t) => t.tope_id != null),
		sinCategoria: estados?.find((t) => t.tope_id == null) ?? null,
		porCategorizar: pendiente?.find((p) => p.mes === mesDe(hoy))?.cantidad ?? 0,
		plan,
		deberes: pagos ? resumenDeberes(enCurso, hoy) : null,
		promedio: { actual: promedio.actual.conDatos ? promedio.actual.promedio : null, anterior: promedio.anterior?.promedio ?? null },
		proximo,
		detalleProximo: detalleProximo ?? [],
		avisos: avisos ?? []
	};
};
