// Lógica de topes de gasto, avisos y semáforos del Resumen (ADR-013)
import type { Aviso, EstadoTopeGasto, GastoDiario, PeriodoTope, TipoAviso, TopeGasto } from '$lib/datos/tipos';
import { diaSemana, diasEnMes, mesDe, sumarDias } from '$lib/fechas';

export const PERIODOS: { id: PeriodoTope; nombre: string }[] = [
	{ id: 'dia', nombre: 'Por día' },
	{ id: 'semana', nombre: 'Por semana' },
	{ id: 'mes', nombre: 'Por mes' },
	{ id: 'anio', nombre: 'Por año' }
];

/** Categorías que no se pueden poner en un tope */
export const FUERA_DE_TOPES = new Set([
	'sin_categoria',
	'transferencia_interna',
	'pago_tarjeta_credito',
	'pago_credito',
	'ingresos_sueldo',
	'ingresos_otros'
]);

const EN_PERIODO: Record<PeriodoTope, string> = { dia: 'hoy', semana: 'esta semana', mes: 'este mes', anio: 'este año' };

export function textoPeriodo(p: PeriodoTope): string {
	return EN_PERIODO[p];
}

export function nombrePeriodo(p: PeriodoTope): string {
	return PERIODOS.find((x) => x.id === p)?.nombre ?? p;
}

/** Igual que la vista: mes / 30, semana / 7, año / 365 */
export function equivalenteDiario(monto: number, periodo: PeriodoTope): number {
	return Math.round(monto / { dia: 1, semana: 7, mes: 30, anio: 365 }[periodo]);
}

/** Igual que plan_deuda_resumen: día × 365/12, semana × 52/12, mes, año / 12 */
export function montoMensual(monto: number, periodo: PeriodoTope): number {
	return monto * { dia: 365 / 12, semana: 52 / 12, mes: 1, anio: 1 / 12 }[periodo];
}

/** Inicio y fin del período en curso (lunes a domingo, mes y año calendario) */
export function periodoEnCurso(periodo: PeriodoTope, hoy: string): { inicio: string; fin: string } {
	if (periodo === 'dia') return { inicio: hoy, fin: hoy };
	if (periodo === 'semana') {
		const inicio = sumarDias(hoy, -((diaSemana(hoy) + 6) % 7));
		return { inicio, fin: sumarDias(inicio, 6) };
	}
	if (periodo === 'mes') {
		const inicio = mesDe(hoy);
		return { inicio, fin: sumarDias(inicio, diasEnMes(inicio) - 1) };
	}
	return { inicio: `${hoy.slice(0, 4)}-01-01`, fin: `${hoy.slice(0, 4)}-12-31` };
}

export type Semaforo = 'verde' | 'amarillo' | 'rojo' | 'sin_topes';

/** Verde con al menos un cuarto del día disponible, amarillo bajo eso, rojo si ya se pasó */
export function semaforoHoy(restante: number, referencia: number): Semaforo {
	if (referencia <= 0) return 'sin_topes';
	if (restante < 0) return 'rojo';
	return restante < referencia * 0.25 ? 'amarillo' : 'verde';
}

/** Excedido, sobre ritmo o con 80% o más usado */
export function topeRelevante(t: EstadoTopeGasto): boolean {
	if (t.tope_id == null) return false;
	return t.estado === 'excedido' || t.estado === 'sobre_ritmo' || (t.porcentaje ?? 0) >= 80;
}

export function textoRestante(t: Pick<EstadoTopeGasto, 'restante' | 'periodo'>): string {
	if (t.restante == null) return '';
	const cuando = textoPeriodo(t.periodo);
	if (t.restante < 0) return `te pasaste por ${clpSimple(-t.restante)} ${cuando}`;
	if (t.restante === 0) return `llegaste al tope ${cuando}`;
	return `te quedan ${clpSimple(t.restante)} ${cuando}`;
}

function clpSimple(n: number): string {
	return `$${Math.round(n)
		.toString()
		.replace(/\B(?=(\d{3})+(?!\d))/g, '.')}`;
}

/**
 * Diferencia del mes calendario contra el plan: gasto a la fecha en las categorías con tope
 * menos los topes llevados a mes y prorrateados por los días transcurridos. Positivo = sobre el plan.
 */
export function ritmoMes(topes: Pick<TopeGasto, 'monto' | 'periodo' | 'categorias' | 'activo'>[], gasto: GastoDiario[], hoy: string): number | null {
	const activos = topes.filter((t) => t.activo);
	if (!activos.length) return null;
	const mes = mesDe(hoy);
	const categorias = new Set(activos.flatMap((t) => t.categorias));
	const gastado = gasto.filter((g) => g.fecha >= mes && g.fecha <= hoy && categorias.has(g.categoria)).reduce((s, g) => s + g.monto_gasto, 0);
	const plan = activos.reduce((s, t) => s + montoMensual(t.monto, t.periodo), 0);
	return Math.round(gastado - (plan * Number(hoy.slice(8))) / diasEnMes(mes));
}

export interface AccionAviso {
	titulo: string;
	accion: string;
	href: string;
}

const ACCIONES: Record<TipoAviso, (a: Aviso) => AccionAviso> = {
	pago_con_linea: () => ({ titulo: 'Pagaste la tarjeta con la línea de crédito', accion: 'Ver el mes', href: '/mes' }),
	pago_minimo: (a) => ({ titulo: `${a.nombre ?? 'Una tarjeta'}: pagaste solo el mínimo`, accion: 'Ver pagos', href: '/mes' }),
	tope_excedido: (a) => ({ titulo: `Te pasaste del tope ${a.nombre ?? ''}`.trim(), accion: 'Revisar topes', href: '/ajustes#topes' }),
	cuotas_por_declarar: (a) => ({
		titulo: `${a.cantidad ?? 0} ${a.cantidad === 1 ? 'compra en cuotas' : 'compras en cuotas'} sin número de cuotas`,
		accion: 'Declarar cuotas',
		href: '/categorizar?ver=cuotas'
	}),
	sin_categoria: (a) => ({
		titulo: `${a.cantidad ?? 0} ${a.cantidad === 1 ? 'gasto' : 'gastos'} sin categoría este mes`,
		accion: 'Categorizar',
		href: '/categorizar'
	})
};

export function accionAviso(a: Aviso): AccionAviso {
	return ACCIONES[a.tipo]?.(a) ?? { titulo: a.nombre ?? a.tipo, accion: 'Ver', href: '/' };
}

/** Por prioridad y luego por fecha; sin los descartados */
export function ordenarAvisos(avisos: Aviso[], descartados: ReadonlySet<string> = new Set()): Aviso[] {
	return avisos
		.filter((a) => !descartados.has(a.clave))
		.sort((a, b) => a.prioridad - b.prioridad || (a.fecha ?? '9').localeCompare(b.fecha ?? '9'));
}
