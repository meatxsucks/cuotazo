import { fail } from '@sveltejs/kit';
import { ErrorNoDisponible } from '$lib/datos';
import type { FuenteDatos } from '$lib/datos/tipos';
import { armarPendientes, categoriaValida, cuotaMensual, leerCuotas, leerOperaciones, planCambio, resumenPendiente, type OperacionDeshacer } from '$lib/categorizar';
import { nombreCategoria } from '$lib/categorias';
import { finDeMes, mesDeParametro } from '$lib/fechas';
import { clp } from '$lib/formato';
import { entero, texto } from '$lib/formularios';
import type { Actions, PageServerLoad } from './$types';

type Vista = 'pendientes' | 'cuotas' | 'reglas';

export const load: PageServerLoad = async ({ locals, url }) => {
	const d = locals.datos;
	const q = url.searchParams;
	const ver: Vista = q.get('ver') === 'cuotas' ? 'cuotas' : q.get('ver') === 'reglas' ? 'reglas' : 'pendientes';
	const mes = mesDeParametro(q.get('mes'));
	const sinVista = () => null;

	const [pendiente, reglas, sinCategoria, sugeridas, porDeclarar, compras] = await Promise.all([
		d.categorizacionPendiente().catch(sinVista),
		d.reglasComercio().catch(sinVista),
		ver === 'pendientes' ? d.movimientos({ desde: mes, hasta: finDeMes(mes), categoria: 'sin_categoria', tipo_flujo: 'gasto' }).catch(sinVista) : null,
		ver === 'pendientes' ? d.categoriasSugeridas().catch(sinVista) : null,
		ver === 'cuotas' ? d.movimientos({ cuotas_por_declarar: true }).catch(sinVista) : null,
		ver === 'cuotas' ? d.comprasEnCuotas().catch(sinVista) : null
	]);

	return {
		ver,
		mes,
		// null = la migración de categorización aún no está aplicada
		disponible: pendiente !== null,
		resumen: resumenPendiente(pendiente, mes),
		reglas: [...(reglas ?? [])].sort((a, b) => a.comercio_clave.localeCompare(b.comercio_clave)),
		pendientes: sinCategoria ? armarPendientes(sinCategoria.filas, sugeridas ?? []) : [],
		porDeclarar: [...(porDeclarar?.filas ?? [])].sort((a, b) => b.fecha.localeCompare(a.fecha)),
		declaradas: (compras ?? []).filter((c) => c.declarada)
	};
};

const SIN_TABLA = 'Esta pantalla necesita una actualización de la base de datos que aún no está aplicada.';

/** Ejecuta las escrituras en orden; devuelve lo que informó la última regla de comercio */
async function ejecutar(d: FuenteDatos, ops: OperacionDeshacer[]): Promise<number> {
	let quedan = 0;
	for (const o of ops) {
		if (o.t === 'mov') await d.categorizarMovimiento(o.id, o.cat);
		else if (o.t === 'com') quedan = await d.categorizarComercio(o.clave, o.cat);
		else await d.declararCuotas(o.id, o.n);
	}
	return quedan;
}

function error(e: unknown, mensaje: string) {
	return fail(500, { error: e instanceof ErrorNoDisponible ? SIN_TABLA : mensaje });
}

const plural = (n: number, uno: string, varios: string) => `${n} ${n === 1 ? uno : varios}`;

export const actions: Actions = {
	categoria: async ({ request, locals }) => {
		const form = await request.formData();
		const movimientoId = texto(form.get('movimiento_id'), 200);
		const categoria = form.getAll('categoria').map(categoriaValida).find((c) => c !== null) ?? null;
		if (!movimientoId || !categoria) return fail(400, { error: 'Elige una categoría.' });
		const comercioClave = texto(form.get('comercio_clave'), 200) || null;
		const todos = form.get('todos') === 'si' && !!comercioClave;
		const nombre = texto(form.get('nombre'), 80) || 'El movimiento';
		try {
			const reglaAntes = todos ? (((await locals.datos.reglasComercio()) ?? []).find((r) => r.comercio_clave === comercioClave)?.categoria ?? null) : null;
			const plan = planCambio({
				movimientoId,
				categoria,
				todos,
				comercioClave,
				corregidaAntes: categoriaValida(form.get('corregida_antes')),
				reglaAntes
			});
			const quedan = await ejecutar(locals.datos, plan.hacer);
			const cat = nombreCategoria(categoria);
			return {
				ok: todos
					? `Regla guardada: ${plural(quedan, 'movimiento', 'movimientos')} de «${nombre}» ${quedan === 1 ? 'queda' : 'quedan'} en ${cat}.`
					: `«${nombre}» quedó en ${cat}.`,
				deshacer: JSON.stringify(plan.deshacer)
			};
		} catch (e) {
			return error(e, 'No pudimos guardar la categoría.');
		}
	},
	quitar: async ({ request, locals }) => {
		const form = await request.formData();
		const movimientoId = texto(form.get('movimiento_id'), 200);
		const antes = categoriaValida(form.get('corregida_antes'));
		if (!movimientoId) return fail(400, { error: 'Solicitud inválida.' });
		try {
			await locals.datos.categorizarMovimiento(movimientoId, null);
			return { ok: 'Corrección quitada: vuelve a la categoría del banco o de la regla.', deshacer: antes ? JSON.stringify([{ t: 'mov', id: movimientoId, cat: antes }]) : null };
		} catch (e) {
			return error(e, 'No pudimos quitar la corrección.');
		}
	},
	cuotas: async ({ request, locals }) => {
		const form = await request.formData();
		const movimientoId = texto(form.get('movimiento_id'), 200);
		const quitar = form.get('quitar') === 'si';
		const n = quitar ? null : (form.getAll('cuotas').map(leerCuotas).find((x) => x !== null) ?? null);
		if (!movimientoId || (!quitar && n == null)) return fail(400, { error: 'Elige entre 1 y 60 cuotas.' });
		const total = entero(form.get('total')) ?? 0;
		const antes = leerCuotas(form.get('cuotas_antes'));
		try {
			await locals.datos.declararCuotas(movimientoId, n);
			return {
				ok:
					n == null
						? 'Declaración quitada: la compra vuelve a contar completa.'
						: n === 1
							? 'Marcada como compra al contado.'
							: `Declarada en ${n} cuotas de ${clp(cuotaMensual(total, n))}.`,
				deshacer: JSON.stringify([{ t: 'cuotas', id: movimientoId, n: antes }])
			};
		} catch (e) {
			return error(e, 'No pudimos guardar las cuotas.');
		}
	},
	regla: async ({ request, locals }) => {
		const form = await request.formData();
		const clave = texto(form.get('comercio_clave'), 200);
		const quitar = form.get('quitar') === 'si';
		const categoria = quitar ? null : categoriaValida(form.get('categoria'));
		const antes = categoriaValida(form.get('regla_antes'));
		if (!clave || (!quitar && !categoria)) return fail(400, { error: 'Solicitud inválida.' });
		try {
			const quedan = await locals.datos.categorizarComercio(clave, categoria);
			return {
				ok: categoria
					? `Regla de «${clave}» cambiada a ${nombreCategoria(categoria)}: ${plural(quedan, 'movimiento', 'movimientos')} con ella.`
					: `Regla de «${clave}» borrada.`,
				deshacer: JSON.stringify([{ t: 'com', clave, cat: antes }])
			};
		} catch (e) {
			return error(e, 'No pudimos cambiar la regla.');
		}
	},
	deshacer: async ({ request, locals }) => {
		const ops = leerOperaciones((await request.formData()).get('ops'));
		if (!ops.length) return fail(400, { error: 'No hay nada que deshacer.' });
		try {
			await ejecutar(locals.datos, ops);
			return { ok: 'Cambio deshecho.', deshacer: null };
		} catch (e) {
			return error(e, 'No pudimos deshacer el cambio.');
		}
	}
};
