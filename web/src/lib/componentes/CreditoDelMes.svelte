<script lang="ts">
	import type { CreditoMes } from '$lib/datos/tipos';
	import { clp, porcentaje } from '$lib/formato';
	import BarraAlerta from './BarraAlerta.svelte';

	let { credito, tope, ingresoDeclarado }: { credito: CreditoMes; tope: number; ingresoDeclarado: boolean } = $props();

	const carga = $derived(credito.carga_porcentaje);
</script>

<div class="rejilla rejilla-2">
	<section class="tarjeta">
		<div class="tarjeta-cabecera">
			<h2>Compras a crédito este mes</h2>
		</div>
		<p class="cifra num">{clp(credito.compras_cuotas_monto)}</p>
		<p class="tenue">
			{#if credito.compras_cuotas_cantidad}
				{credito.compras_cuotas_cantidad} {credito.compras_cuotas_cantidad === 1 ? 'compra nueva' : 'compras nuevas'} en cuotas; se pagan en los
				próximos meses
			{:else}
				Sin compras nuevas en cuotas
			{/if}
		</p>
	</section>
	<section class="tarjeta">
		<div class="tarjeta-cabecera">
			<h2>Carga de cuotas</h2>
		</div>
		{#if carga != null}
			<p class="cifra num" class:negativo={carga > tope}>{porcentaje(carga, 1)} <span class="de">de tu ingreso</span></p>
			<div class="espacio">
				<BarraAlerta
					porcentaje={(100 * carga) / tope}
					umbrales={[100]}
					estado={carga > tope ? 'excedido' : carga > tope * 0.8 ? 'aviso' : 'ok'}
					etiqueta="Carga de cuotas respecto de tu tope"
					compacta
				/>
			</div>
			<p class="tenue">{clp(credito.cuotas_mes)} en cuotas y dividendos · tope {tope}%</p>
			<p class="nota">Ingreso {ingresoDeclarado ? 'declarado' : 'estimado'}: {clp(credito.ingreso_referencia)}</p>
		{:else}
			<p class="tenue">Sin ingreso de referencia. <a href="/mes?ciclo=proximo">Declara tu sueldo</a> para calcularla.</p>
		{/if}
	</section>
</div>

<style>
	.de {
		font-size: 0.95rem;
		font-weight: 550;
		color: var(--texto-3);
		letter-spacing: 0;
	}

	.espacio {
		margin: 12px 0 10px;
	}

	.nota {
		margin-top: 6px;
		font-size: 0.75rem;
	}
</style>
