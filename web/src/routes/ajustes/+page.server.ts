import { fail } from '@sveltejs/kit';
import { ErrorDuplicado, ErrorNoDisponible } from '$lib/datos';
import type { OrigenPlanDeuda, PeriodoTope, TopeGastoEntrada } from '$lib/datos/tipos';
import { esLaCompra } from '$lib/deudas/plan';
import { entero, texto } from '$lib/formularios';
import { FUERA_DE_TOPES, PERIODOS } from '$lib/topes';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ locals }) => {
	const d = locals.datos;
	const [topes, perfil, plan, deudas, manuales, compras] = await Promise.all([
		d.topesGasto().catch(() => null),
		d.perfil(),
		d.planDeuda().catch(() => null),
		d.deudas(),
		d.deudasManuales(),
		d.comprasEnCuotas().catch(() => null)
	]);
	const items = plan ?? [];
	const enPlan = new Set(
		items.filter((p) => p.origen !== 'compra').map((p) => (p.origen === 'producto' ? `producto|${p.banco}:${p.producto_tipo}:${p.producto_nombre}` : `manual|${p.deuda_manual_id}`))
	);
	// Deudas que se pueden sumar al plan y aún no están
	const candidatas = [
		...deudas
			.filter((x) => x.tipo !== 'hipotecario' && (x.saldo_deuda_clp ?? 0) > 0)
			.map((x) => ({ origen: 'producto' as const, referencia: `${x.banco}:${x.tipo}:${x.nombre}`, nombre: x.nombre, saldo: Math.round(x.saldo_deuda_clp ?? 0) })),
		...(manuales ?? [])
			.filter((x) => x.activo && x.saldo > 0)
			.map((x) => ({ origen: 'manual' as const, referencia: x.deuda_manual_id, nombre: x.nombre, saldo: x.saldo }))
	].filter((c) => !enPlan.has(`${c.origen}|${c.referencia}`));
	const compraCandidatas = (compras ?? [])
		.filter((x) => x.saldo > 0 && !items.some((p) => esLaCompra(p, x)))
		.map((x) => ({ origen: 'compra' as const, referencia: x.movimiento_id, nombre: `${x.comercio ?? x.comercio_clave} · ${x.cuotas_restantes} cuotas`, saldo: x.saldo }));

	return {
		disponible: topes !== null && plan !== null,
		topes: topes ?? [],
		colchon: { objetivo: perfil?.colchon_objetivo ?? null, actual: perfil?.colchon_actual ?? 0 },
		plan: items,
		candidatas: [...candidatas, ...compraCandidatas]
	};
};

const SIN_TABLA = 'Esta pantalla necesita una actualización de la base de datos que aún no está aplicada.';
const PERIODOS_VALIDOS = new Set(PERIODOS.map((p) => p.id));

async function intentar(accion: () => Promise<unknown>, error: string, ok: string) {
	try {
		await accion();
		return { ok };
	} catch (e) {
		if (e instanceof ErrorDuplicado) return fail(409, { error: 'Esa deuda ya está en el plan.' });
		return fail(500, { error: e instanceof ErrorNoDisponible ? SIN_TABLA : error });
	}
}

function leerTope(form: FormData, orden: number): TopeGastoEntrada | string {
	const nombre = texto(form.get('nombre'), 40);
	if (!nombre) return 'Ponle un nombre al tope.';
	const periodo = String(form.get('periodo') ?? '') as PeriodoTope;
	if (!PERIODOS_VALIDOS.has(periodo)) return 'Elige si el tope es por día, semana, mes o año.';
	const monto = entero(form.get('monto'));
	if (!monto || monto > 100_000_000) return 'Escribe un monto mayor a cero.';
	const categorias = [...new Set(form.getAll('categorias').map(String))].filter((c) => !FUERA_DE_TOPES.has(c));
	if (!categorias.length) return 'Elige al menos una categoría.';
	if (categorias.length > 16) return 'Un tope puede tener hasta 16 categorías.';
	return {
		tope_id: String(form.get('tope_id') ?? '') || null,
		nombre,
		periodo,
		monto,
		categorias,
		orden,
		activo: form.get('activo') !== 'no'
	};
}

/** Mueve un id una posición arriba o abajo y devuelve la lista nueva */
function mover(ids: string[], id: string, direccion: string): string[] {
	const i = ids.indexOf(id);
	const j = direccion === 'arriba' ? i - 1 : i + 1;
	if (i < 0 || j < 0 || j >= ids.length) return ids;
	const nueva = [...ids];
	[nueva[i], nueva[j]] = [nueva[j], nueva[i]];
	return nueva;
}

export const actions: Actions = {
	tope: async ({ request, locals }) => {
		const form = await request.formData();
		const actuales = (await locals.datos.topesGasto().catch(() => null)) ?? [];
		const id = String(form.get('tope_id') ?? '');
		const previo = actuales.find((t) => t.tope_id === id);
		const t = leerTope(form, previo?.orden ?? Math.max(0, ...actuales.map((x) => x.orden)) + 1);
		if (typeof t === 'string') return fail(400, { error: t });
		return intentar(() => locals.datos.guardarTopeGasto(t), 'No pudimos guardar el tope.', t.tope_id ? 'Tope actualizado.' : 'Tope creado.');
	},
	activarTope: async ({ request, locals }) => {
		const form = await request.formData();
		const t = ((await locals.datos.topesGasto().catch(() => null)) ?? []).find((x) => x.tope_id === String(form.get('tope_id') ?? ''));
		if (!t) return fail(400, { error: 'Tope no encontrado.' });
		return intentar(() => locals.datos.guardarTopeGasto({ ...t, activo: !t.activo }), 'No pudimos cambiar el tope.', t.activo ? 'Tope pausado.' : 'Tope activado.');
	},
	borrarTope: async ({ request, locals }) => {
		const id = String((await request.formData()).get('tope_id') ?? '');
		if (!id) return fail(400, { error: 'Solicitud inválida.' });
		return intentar(() => locals.datos.borrarTopeGasto(id), 'No pudimos borrar el tope.', 'Tope borrado.');
	},
	moverTope: async ({ request, locals }) => {
		const form = await request.formData();
		const ids = ((await locals.datos.topesGasto().catch(() => null)) ?? []).map((t) => t.tope_id);
		const nueva = mover(ids, String(form.get('tope_id') ?? ''), String(form.get('direccion') ?? ''));
		return intentar(() => locals.datos.ordenarTopesGasto(nueva), 'No pudimos reordenar los topes.', 'Orden guardado.');
	},
	colchon: async ({ request, locals }) => {
		const form = await request.formData();
		const objetivo = entero(form.get('objetivo'));
		const actual = entero(form.get('actual')) ?? 0;
		if ((objetivo ?? 0) > 10_000_000_000 || actual > 10_000_000_000) return fail(400, { error: 'Revisa los montos del colchón.' });
		return intentar(() => locals.datos.guardarColchon(objetivo, actual), 'No pudimos guardar el colchón.', 'Colchón guardado.');
	},
	agregarPlan: async ({ request, locals }) => {
		const valor = String((await request.formData()).get('deuda') ?? '');
		const [origen, ...resto] = valor.split('|');
		const referencia = resto.join('|');
		if (!['producto', 'compra', 'manual'].includes(origen) || !referencia) return fail(400, { error: 'Elige la deuda que quieres sumar.' });
		return intentar(() => locals.datos.agregarDeudaPlan(origen as OrigenPlanDeuda, referencia), 'No pudimos agregar la deuda al plan.', 'Deuda agregada al plan.');
	},
	moverPlan: async ({ request, locals }) => {
		const form = await request.formData();
		const ids = ((await locals.datos.planDeuda().catch(() => null)) ?? []).map((p) => p.plan_deuda_id);
		const nueva = mover(ids, String(form.get('plan_deuda_id') ?? ''), String(form.get('direccion') ?? ''));
		return intentar(() => locals.datos.ordenarPlanDeuda(nueva), 'No pudimos reordenar el plan.', 'Orden guardado.');
	},
	quitarPlan: async ({ request, locals }) => {
		const id = String((await request.formData()).get('plan_deuda_id') ?? '');
		if (!id) return fail(400, { error: 'Solicitud inválida.' });
		return intentar(() => locals.datos.quitarDeudaPlan(id), 'No pudimos quitar la deuda del plan.', 'Deuda quitada del plan.');
	}
};
