<script lang="ts">
	import GraficoBarras from './GraficoBarras.svelte';
	import { clp, mesCorto, mesLargo } from '$lib/formato';
	import type { PromedioGasto } from '$lib/promedio';

	let { promedio }: { promedio: PromedioGasto } = $props();

	const meses = $derived(promedio.meses);
	let elegido = $state<number | null>(null);
	const indice = $derived(elegido ?? meses.length - 1);
	const visto = $derived(meses[indice]);
	const a = $derived(promedio.actual);
	const diferencia = $derived(promedio.anterior ? a.promedio - promedio.anterior.promedio : null);

	const notas = $derived(
		meses.map((m) => (m.conDatos ? `${m.enCurso ? 'Llevas' : 'Total del mes'} ${clp(m.total)} en ${m.dias} días` : 'Sin datos del banco'))
	);
</script>

<section class="tarjeta" id="promedio">
	<div class="tarjeta-cabecera">
		<h2>Gasto promedio diario</h2>
		<span class="tenue chica" title="Las compras en cuotas aún sin facturar se cuentan completas por ahora.">mes calendario</span>
	</div>

	<div class="cifras">
		<div>
			<p class="etiqueta">Este mes</p>
			<p class="cifra num">{clp(a.promedio)}</p>
			<p class="tenue chica">{clp(a.total)} en {a.dias} {a.dias === 1 ? 'día' : 'días'}</p>
		</div>
		<div>
			<p class="etiqueta">Mes pasado</p>
			<p class="cifra num">{promedio.anterior ? clp(promedio.anterior.promedio) : '—'}</p>
			{#if diferencia != null}
				<p class="chica" class:negativo={diferencia > 0} class:positivo={diferencia <= 0}>
					{diferencia > 0 ? `${clp(diferencia)} más por día` : diferencia < 0 ? `${clp(-diferencia)} menos por día` : 'igual'}
				</p>
			{/if}
		</div>
		<div>
			<p class="etiqueta">12 meses</p>
			<p class="cifra num">{promedio.anual != null ? clp(promedio.anual) : '—'}</p>
			<p class="tenue chica">{clp(promedio.totalAnual)} en total</p>
		</div>
	</div>

	<GraficoBarras
		etiquetas={meses.map((m) => mesCorto(m.mes))}
		titulos={meses.map((m) => mesLargo(m.mes) + (m.enCurso ? ' (en curso)' : ''))}
		series={[{ id: 'promedio', nombre: 'Promedio diario', color: 'var(--acento)', valores: meses.map((m) => m.promedio) }]}
		etiquetaTotal="Promedio diario"
		{notas}
		referencia={promedio.anual}
		resaltado={meses.length - 1}
		seleccionado={elegido}
		onseleccion={(i) => (elegido = elegido === i ? null : i)}
		alto={180}
		descripcion="Gasto promedio diario de los últimos 12 meses y del mes en curso"
	/>

	{#if visto}
		<p class="detalle">
			<strong>{mesLargo(visto.mes)}</strong>
			{#if visto.conDatos}
				· {visto.enCurso ? 'llevas' : 'gastaste'} <span class="num">{clp(visto.total)}</span> · <span class="num">{clp(visto.promedio)}</span> por día
			{:else}
				· sin datos del banco
			{/if}
		</p>
	{/if}
	<p class="tenue chica nota">
		La línea punteada es el promedio de los últimos 12 meses completos. Cuenta el gasto de todas las categorías de gasto, sin pagos de tarjeta o crédito,
		traspasos ni ingresos. Las compras en cuotas aún sin facturar se cuentan completas por ahora.
	</p>
</section>

<style>
	.chica {
		font-size: 0.78rem;
	}
	.cifras {
		display: grid;
		grid-template-columns: repeat(3, minmax(0, 1fr));
		gap: 10px;
		margin-bottom: 14px;
	}
	.cifra {
		font-size: 1.15rem;
		font-weight: 700;
		white-space: nowrap;
	}
	.detalle {
		margin-top: 8px;
		font-size: 0.88rem;
	}
	.nota {
		margin-top: 8px;
	}
</style>
