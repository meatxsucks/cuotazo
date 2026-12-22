<script lang="ts">
	import type { ResumenMensual } from '$lib/datos/tipos';
	import { colorCategoria, nombreCategoria } from '$lib/categorias';
	import { mesActual, parametroMes } from '$lib/fechas';
	import { clp, mesLargo, porcentaje } from '$lib/formato';
	import Icono from './Icono.svelte';
	import SelectorMes from './SelectorMes.svelte';
	import Vacio from './Vacio.svelte';

	let {
		mes,
		actual,
		anterior,
		categorias
	}: { mes: string; actual: ResumenMensual | null; anterior: ResumenMensual | null; categorias: { categoria: string; monto: number }[] } = $props();

	const enCurso = $derived(mes === mesActual());
	const top = $derived(categorias.slice(0, 5));
	const maxCat = $derived(top[0]?.monto ?? 0);
	const variacion = $derived(
		actual && anterior && anterior.gastos > 0 ? ((actual.gastos - anterior.gastos) / anterior.gastos) * 100 : null
	);
</script>

<header class="seccion">
	<div>
		<h2 class="titulo-seccion">Consumo del mes</h2>
		<p class="tenue chica">Lo que compraste y cuándo se imputa, sin importar con qué lo pagaste</p>
	</div>
	<SelectorMes {mes} />
</header>

{#if !actual}
	<div class="tarjeta">
		<Vacio titulo="Sin datos para {mesLargo(mes)}">Aún no hay movimientos publicados para este mes.</Vacio>
	</div>
{:else}
	<section class="tarjeta flujo">
		<p class="etiqueta">
			Balance de consumo {enCurso ? 'a la fecha' : 'del mes'}
			{#if !actual.meses_completos}<span class="insignia aviso">Datos incompletos</span>{/if}
		</p>
		<p class="cifra-grande" class:negativo={actual.flujo_neto < 0}>{clp(actual.flujo_neto)}</p>
		<p class="tenue">Ingresos − gastos − intereses y comisiones</p>
		{#if !actual.meses_completos}
			<p class="incompleto">Faltan datos de alguna de tus cuentas en este mes, así que las cifras pueden quedar cortas.</p>
		{/if}
	</section>

	<section class="cifras" aria-label="Totales del mes">
		<div class="tarjeta mini">
			<p class="etiqueta">Ingresos</p>
			<p class="cifra positivo">{clp(actual.ingresos)}</p>
		</div>
		<div class="tarjeta mini">
			<p class="etiqueta">Gastos</p>
			<p class="cifra">{clp(actual.gastos)}</p>
			{#if variacion != null}
				<p class="tenue variacion">
					<Icono nombre={variacion > 0 ? 'subida' : 'bajada'} tam={14} grosor={2.5} />
					{porcentaje(Math.abs(variacion))} vs mes anterior
				</p>
			{/if}
		</div>
		<div class="tarjeta mini">
			<p class="etiqueta">Intereses y comisiones</p>
			<p class="cifra" class:negativo={actual.intereses_comisiones > 0}>{clp(actual.intereses_comisiones)}</p>
		</div>
		<div class="tarjeta mini">
			<p class="etiqueta">Pagos de deuda</p>
			<p class="cifra">{clp(actual.pagos_deuda)}</p>
		</div>
	</section>

	<section class="tarjeta">
		<div class="tarjeta-cabecera">
			<h2>Top categorías</h2>
			<a href="/categorias?mes={parametroMes(mes)}">Ver todas</a>
		</div>
		{#if top.length}
			<ul class="top">
				{#each top as c (c.categoria)}
					<li>
						<a href="/categorias?mes={parametroMes(mes)}&cat={c.categoria}">
							<span class="fila-top">
								<span class="punto" style:background={colorCategoria(c.categoria)}></span>
								<span class="nombre">{nombreCategoria(c.categoria)}</span>
								<span class="num valor">{clp(c.monto)}</span>
							</span>
							<span class="pista"><span style:width="{(c.monto / maxCat) * 100}%" style:background={colorCategoria(c.categoria)}></span></span>
						</a>
					</li>
				{/each}
			</ul>
		{:else}
			<Vacio titulo="Sin gastos este mes" compacto />
		{/if}
	</section>
{/if}

<style>
	.chica {
		font-size: 0.78rem;
	}

	.seccion {
		display: flex;
		flex-wrap: wrap;
		align-items: flex-end;
		justify-content: space-between;
		gap: 10px 16px;
		margin-top: 12px;
		padding-top: 18px;
		border-top: 1px solid var(--borde);
	}

	.titulo-seccion {
		font-size: 1.25rem;
		font-weight: 700;
		letter-spacing: -0.02em;
	}

	.flujo {
		display: flex;
		flex-direction: column;
		gap: 4px;
	}

	.flujo .etiqueta {
		display: flex;
		align-items: center;
		gap: 8px;
	}

	.incompleto {
		margin-top: 8px;
		font-size: 0.82rem;
		color: var(--aviso);
		background: var(--aviso-suave);
		padding: 10px 12px;
		border-radius: 10px;
	}

	.cifras {
		display: grid;
		grid-template-columns: repeat(2, minmax(0, 1fr));
		gap: 12px;
	}

	@media (min-width: 900px) {
		.cifras {
			grid-template-columns: repeat(4, minmax(0, 1fr));
			gap: 16px;
		}
	}

	.mini {
		padding: 14px 16px;
		display: flex;
		flex-direction: column;
		gap: 4px;
	}

	.mini .cifra {
		font-size: clamp(1.1rem, 4.6vw, 1.45rem);
	}

	.variacion {
		display: inline-flex;
		align-items: center;
		gap: 2px;
		font-size: 0.75rem;
	}

	.top {
		list-style: none;
		padding: 0;
		margin: 0;
		display: flex;
		flex-direction: column;
		gap: 14px;
	}

	.top a {
		display: flex;
		flex-direction: column;
		gap: 6px;
		color: inherit;
	}

	.fila-top {
		display: flex;
		align-items: center;
		gap: 8px;
		font-size: 0.9rem;
	}

	.fila-top .nombre {
		flex: 1;
		min-width: 0;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	.valor {
		font-weight: 650;
	}

	.pista {
		height: 6px;
		border-radius: 999px;
		background: var(--superficie-2);
		overflow: hidden;
	}

	.pista span {
		display: block;
		height: 100%;
		border-radius: 999px;
	}
</style>
