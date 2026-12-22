// Plan de deudas: identidad de una compra en cuotas, igual que finanzas.agregar_deuda_plan
import type { CompraEnCuotas, PlanDeudaItem } from '$lib/datos/tipos';
import { diasEntre } from '$lib/fechas';

export type ItemCompraPlan = Pick<
	PlanDeudaItem,
	'origen' | 'banco' | 'producto_nombre' | 'comercio_clave' | 'monto_compra' | 'cuotas_total' | 'instancia' | 'fecha'
>;

/** El ítem del plan es esta compra: misma tarjeta, comercio, monto, cuotas e instancia, y fecha a ±3 días de sus filas */
export function esLaCompra(item: ItemCompraPlan, c: CompraEnCuotas): boolean {
	return (
		item.origen === 'compra' &&
		item.fecha != null &&
		item.banco === c.banco &&
		item.producto_nombre === c.producto_nombre &&
		item.comercio_clave === c.comercio_clave &&
		item.monto_compra === c.monto_compra &&
		item.cuotas_total === c.cuotas_total &&
		item.instancia === c.instancia &&
		diasEntre(c.fecha_desde, item.fecha) >= -3 &&
		diasEntre(item.fecha, c.fecha_hasta) >= -3
	);
}
