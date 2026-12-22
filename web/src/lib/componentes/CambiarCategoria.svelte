<script lang="ts">
	import { colorCategoria, nombreCategoria } from '$lib/categorias';
	import { NOMBRES_ORIGEN } from '$lib/categorizar';
	import type { MovimientoCategorizado } from '$lib/datos/tipos';
	import EditorCategoria from './EditorCategoria.svelte';
	import Icono from './Icono.svelte';
	import ResultadoCambio, { type ResultadoAccion } from './ResultadoCambio.svelte';

	let { m, editable = true }: { m: MovimientoCategorizado; editable?: boolean } = $props();

	let abierto = $state(false);
	let resultado = $state<ResultadoAccion | null>(null);

	function alTerminar(r: ResultadoAccion | null) {
		resultado = r;
		if (r?.ok) abierto = false;
	}
</script>

<div class="cambiar">
	{#if editable}
		<button
			class="disparador"
			type="button"
			aria-expanded={abierto}
			aria-label="Cambiar categoría: {nombreCategoria(m.categoria)}, {NOMBRES_ORIGEN[m.origen_categoria].toLowerCase()}"
			onclick={() => (abierto = !abierto)}
		>
			<span class="punto" style:background={colorCategoria(m.categoria)}></span>
			<span class="nombre">{nombreCategoria(m.categoria)}</span>
			<span class="origen" class:propio={m.origen_categoria !== 'banco'}>{NOMBRES_ORIGEN[m.origen_categoria]}</span>
			<Icono nombre="editar" tam={13} />
		</button>
	{:else}
		<span class="disparador fijo">
			<span class="punto" style:background={colorCategoria(m.categoria)}></span>
			<span class="nombre">{nombreCategoria(m.categoria)}</span>
			<span class="origen" class:propio={m.origen_categoria !== 'banco'}>{NOMBRES_ORIGEN[m.origen_categoria]}</span>
		</span>
	{/if}

	{#if abierto}
		<div class="panel">
			{#if m.origen_categoria !== 'banco'}
				<p class="tenue banco">Del banco: {nombreCategoria(m.categoria_banco)}</p>
			{/if}
			<EditorCategoria {m} onresultado={alTerminar} />
		</div>
	{/if}

	{#if resultado}
		<div class="aviso"><ResultadoCambio {resultado} oncambio={(r) => (resultado = r)} /></div>
	{/if}
</div>

<style>
	.cambiar {
		display: flex;
		flex-direction: column;
		gap: 6px;
		min-width: 0;
	}

	.disparador {
		display: inline-flex;
		align-items: center;
		gap: 6px;
		max-width: 100%;
		min-height: 30px;
		padding: 2px 8px;
		border: 1px dashed var(--borde-fuerte);
		border-radius: 9px;
		background: transparent;
		color: var(--texto-2);
		font-size: 0.8rem;
		text-align: left;
		cursor: pointer;
		align-self: flex-start;
	}

	.disparador:hover {
		background: var(--superficie-2);
	}

	.disparador.fijo {
		border-color: transparent;
		padding-left: 0;
		cursor: default;
	}

	.nombre {
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
		font-weight: 550;
		color: var(--texto);
	}

	.origen {
		flex: 0 3 auto;
		min-width: 0;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
		font-size: 0.7rem;
		color: var(--texto-3);
	}

	.origen.propio {
		color: var(--acento-tinta);
		font-weight: 600;
	}

	.panel {
		display: flex;
		flex-direction: column;
		gap: 6px;
		min-width: min(100%, 300px);
		padding: 10px;
		border: 1px solid var(--borde);
		border-radius: 12px;
		background: var(--superficie-2);
	}

	.banco {
		font-size: 0.78rem;
	}

	.aviso :global(.aviso-caja) {
		padding: 8px 10px;
		font-size: 0.82rem;
	}
</style>
