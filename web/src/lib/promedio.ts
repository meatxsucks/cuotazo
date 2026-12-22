// Gasto promedio diario por mes calendario, con la misma definición de gasto que topes y consumo
import type { GastoDiario } from './datos/tipos';
import { diasEnMes, listaMeses, mesDe, sumarMeses } from './fechas';

const NO_GASTO = new Set(['ingresos_sueldo', 'ingresos_otros', 'pago_tarjeta_credito', 'pago_credito', 'transferencia_interna']);

export function esGasto(categoria: string): boolean {
	return !NO_GASTO.has(categoria);
}

export interface MesGasto {
	mes: string;
	total: number;
	/** días del mes completo o, en el mes en curso, días transcurridos con hoy incluido */
	dias: number;
	promedio: number;
	enCurso: boolean;
	/** false si no llegó ningún gasto ese mes (antes de conectar el banco) */
	conDatos: boolean;
}

export interface PromedioGasto {
	actual: MesGasto;
	anterior: MesGasto | null;
	/** promedio diario de los meses completos con datos de la ventana; null si no hay ninguno */
	anual: number | null;
	totalAnual: number;
	/** meses completos de la ventana, del más antiguo al más reciente, y al final el mes en curso */
	meses: MesGasto[];
}

/** Gasto acumulado / días de cada mes; `meses` es cuántos meses completos antes del actual se miran */
export function promedioGasto(filas: GastoDiario[], hoy: string, meses = 12): PromedioGasto {
	const mesHoy = mesDe(hoy);
	const desde = sumarMeses(mesHoy, -meses);
	const totales = new Map<string, number>();
	const primerDia = new Map<string, string>();
	for (const g of filas) {
		if (g.fecha < desde || g.fecha > hoy || !esGasto(g.categoria)) continue;
		const m = mesDe(g.fecha);
		totales.set(m, (totales.get(m) ?? 0) + g.monto_gasto);
		if (!primerDia.has(m) || g.fecha < primerDia.get(m)!) primerDia.set(m, g.fecha);
	}
	const ventana = listaMeses(mesHoy, meses + 1);
	const inicioHistoria = ventana.find((m, i) => i > 0 && totales.has(m) && !totales.has(ventana[i - 1]));
	const lista = ventana.map((mes): MesGasto => {
		const enCurso = mes === mesHoy;
		const desdeDia = mes === inicioHistoria ? Number(primerDia.get(mes)!.slice(8)) : 1;
		const dias = (enCurso ? Number(hoy.slice(8)) : diasEnMes(mes)) - desdeDia + 1;
		const total = totales.get(mes) ?? 0;
		return { mes, total, dias, promedio: Math.round(total / dias), enCurso, conDatos: totales.has(mes) };
	});
	const completos = lista.filter((m) => !m.enCurso && m.conDatos);
	const totalAnual = completos.reduce((s, m) => s + m.total, 0);
	const diasAnual = completos.reduce((s, m) => s + m.dias, 0);
	const anterior = lista.find((m) => m.mes === sumarMeses(mesHoy, -1));
	return {
		actual: lista[lista.length - 1],
		anterior: anterior?.conDatos ? anterior : null,
		anual: diasAnual ? Math.round(totalAnual / diasAnual) : null,
		totalAnual,
		meses: lista
	};
}
