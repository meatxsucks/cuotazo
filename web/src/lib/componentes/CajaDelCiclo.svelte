<script lang="ts">
	import { page } from '$app/state';
	import { GRUPOS_CAJA } from '$lib/caja';
	import type { CajaCiclo, CajaResumen } from '$lib/datos/tipos';
	import { sumarMeses } from '$lib/fechas';
	import { clp, mesLargo } from '$lib/formato';
	import Icono from './Icono.svelte';
	import Vacio from './Vacio.svelte';

	let {
		resumen,
		filas,
		cicloHoy,
		cicloVer
	}: { resumen: CajaResumen[] | null; filas: CajaCiclo[] | null; cicloHoy: string; cicloVer: string } = $props();

	const cicloR = $derived(resumen?.find((c) => c.ciclo === cicloVer) ?? null);
	const cicloPrevio = $derived(resumen?.find((c) => c.ciclo === sumarMeses(cicloHoy, -1)) ?? null);
	const grupos = $derived(
		GRUPOS_CAJA.map((g) => {
			const f = (filas ?? []).find((x) => x.ciclo === cicloVer && x.grupo === g.id);
			return { ...g, entradas: f?.entradas ?? 0, salidas: f?.salidas ?? 0 };
		}).filter((g) => g.entradas > 0 || g.salidas > 0)
	);
	const maxGrupo = $derived(Math.max(1, ...grupos.map((g) => Math.max(g.entradas, g.salidas))));
	const ciclos = $derived((resumen ?? []).slice(0, 6));

	const rango = (inicio: string, fin: string) =>
		`${Number(inicio.slice(8))} ${mesLargo(inicio).slice(0, 3).toLowerCase()} – ${Number(fin.slice(8))} ${mesLargo(fin).slice(0, 3).toLowerCase()}`;
	const nombreCiclo = (ciclo: string) => mesLargo(ciclo).split(' ')[0].toLowerCase();

	function enlace(ciclo: string): string {
		const u = new URL(page.url);
		u.searchParams.set('caja', ciclo.slice(0, 7));
		return u.pathname + u.search;
	}
</script>

<section class="tarjeta">
	<div class="tarjeta-cabecera">
		<div>
			<h2>Caja del ciclo</h2>
			<p class="tenue chica">Del sueldo al día anterior del siguiente, solo movimientos de tus cuentas</p>
		</div>
	</div>
	{#if !resumen}
		<Vacio icono="reloj" titulo="La caja por ciclo aún no está disponible" compacto>Aparecerá cuando se actualice la base de datos.</Vacio>
	{:else if !cicloR}
		<Vacio icono="reloj" titulo="Sin movimientos en este ciclo" compacto />
	{:else}
		<p class="rango">
			<strong>{rango(cicloR.ciclo_inicio, cicloR.ciclo_fin)}</strong>
			<span class="tenue">· sueldo que financia {nombreCiclo(cicloR.ciclo)}{cicloR.ciclo === cicloHoy ? ' · en curso' : ''}</span>
		</p>
		<div class="totales">
			<div><p class="etiqueta">Entró</p><p class="cifra positivo">{clp(cicloR.entradas)}</p></div>
			<div><p class="etiqueta">Salió</p><p class="cifra">{clp(cicloR.salidas)}</p></div>
			<div><p class="etiqueta">Neto</p><p class="cifra" class:negativo={cicloR.neto < 0} class:positivo={cicloR.neto >= 0}>{clp(cicloR.neto, true)}</p></div>
		</div>
		{#if !cicloR.datos_completos}
			<p class="incompleto">Faltan datos de alguna cuenta en este ciclo (por ejemplo, un sueldo que llegó a una cuenta no conectada); las cifras pueden quedar cortas.</p>
		{/if}
		{#each [cicloR, cicloR.ciclo === cicloHoy ? cicloPrevio : null] as c, i (i)}
			{#if c?.alerta_tarjeta_con_linea}
				<div class="banner" role="alert">
					<Icono nombre="alerta" tam={20} />
					<div>
						<strong>{i === 0 ? 'Pagaste la tarjeta con la línea de crédito' : 'El ciclo anterior pagaste la tarjeta con la línea de crédito'}</strong>
						<span>
							{c.monto_tarjeta_con_linea ? `${clp(c.monto_tarjeta_con_linea)} salieron de la línea para pagar tarjeta. ` : ''}Así la deuda no baja: solo
							cambia de lugar y paga intereses dos veces.
						</span>
					</div>
				</div>
			{/if}
		{/each}
		<ul class="grupos">
			{#each grupos as g (g.id)}
				<li>
					<span class="fila-top">
						<span class="nombre">{g.nombre}</span>
						<span class="num valor" class:positivo={g.entradas > 0 && !g.salidas}>{g.entradas > 0 ? clp(g.entradas, true) : clp(-g.salidas)}</span>
					</span>
					<span class="pista">
						<span class:entrada={g.entradas > 0} style:width="{(Math.max(g.entradas, g.salidas) / maxGrupo) * 100}%"></span>
					</span>
				</li>
			{/each}
		</ul>
		{#if ciclos.length > 1}
			<nav class="ciclos" aria-label="Ciclos anteriores">
				{#each ciclos as c (c.ciclo)}
					<a href={enlace(c.ciclo)} class:activo={c.ciclo === cicloVer} data-sveltekit-noscroll>
						<span class="tenue">{nombreCiclo(c.ciclo)}{c.datos_completos ? '' : ' *'}</span>
						<strong class="num" class:negativo={c.neto < 0}>{clp(c.neto, true)}</strong>
					</a>
				{/each}
			</nav>
			<p class="nota">Neto por ciclo, nombrado por el mes que financia el sueldo. * datos incompletos.</p>
		{/if}
	{/if}
</section>

<style>
	.chica {
		font-size: 0.78rem;
	}

	.rango {
		font-size: 0.9rem;
		margin-bottom: 10px;
	}

	.totales {
		display: grid;
		grid-template-columns: repeat(3, minmax(0, 1fr));
		gap: 10px;
		margin-bottom: 12px;
	}

	.totales .cifra {
		font-size: clamp(1.02rem, 4.4vw, 1.45rem);
	}

	.incompleto {
		font-size: 0.82rem;
		color: var(--aviso);
		background: var(--aviso-suave);
		padding: 10px 12px;
		border-radius: 10px;
	}

	.banner {
		display: flex;
		gap: 12px;
		align-items: flex-start;
		padding: 14px;
		margin-top: 10px;
		border-radius: 12px;
		background: var(--negativo-suave);
		color: var(--negativo);
		font-size: 0.88rem;
	}

	.banner :global(svg) {
		flex: none;
		margin-top: 1px;
	}

	.banner div {
		display: flex;
		flex-direction: column;
		gap: 2px;
	}

	.banner span {
		color: var(--texto-2);
	}

	.grupos {
		list-style: none;
		padding: 0;
		margin: 14px 0 0;
		display: flex;
		flex-direction: column;
		gap: 10px;
	}

	.grupos li {
		display: flex;
		flex-direction: column;
		gap: 5px;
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
		background: var(--texto-3);
		opacity: 0.55;
	}

	.pista span.entrada {
		background: var(--positivo);
		opacity: 1;
	}

	.ciclos {
		display: flex;
		gap: 8px;
		overflow-x: auto;
		margin-top: 16px;
		padding-bottom: 4px;
	}

	.ciclos a {
		display: flex;
		flex-direction: column;
		flex: none;
		min-width: 92px;
		padding: 8px 10px;
		border-radius: 12px;
		border: 1px solid var(--borde);
		color: var(--texto);
		font-size: 0.85rem;
	}

	.ciclos a.activo {
		border-color: var(--acento);
		background: var(--acento-suave);
	}

	.nota {
		margin-top: 6px;
		font-size: 0.75rem;
	}
</style>
