<script lang="ts">
	import { enhance } from '$app/forms';
	import { nombreCategoria } from '$lib/categorias';
	import { admiteRegla, categoriasPara } from '$lib/categorizar';
	import type { MovimientoCategorizado } from '$lib/datos/tipos';
	import Icono from './Icono.svelte';
	import type { ResultadoAccion } from './ResultadoCambio.svelte';

	let {
		m,
		sugerida = null,
		delComercio = 1,
		onresultado
	}: {
		m: MovimientoCategorizado;
		/** categoría propuesta: se acepta en un toque */
		sugerida?: string | null;
		/** movimientos pendientes del mismo comercio; con 2 o más la regla viene marcada */
		delComercio?: number;
		onresultado: (r: ResultadoAccion | null) => void;
	} = $props();

	const opciones = $derived(categoriasPara(m.monto_banco).filter((c) => c.id !== sugerida));
	const conRegla = $derived(admiteRegla(m));
	const nombre = $derived(m.comercio ?? m.glosa);

	let enviando = $state(false);

	function envio() {
		enviando = true;
		return async ({ result, update }: { result: { type: string; data?: unknown }; update: (o?: { reset?: boolean }) => Promise<void> }) => {
			enviando = false;
			if (result.type === 'success' || result.type === 'failure') onresultado((result.data ?? null) as ResultadoAccion | null);
			await update({ reset: false });
		};
	}
</script>

<form method="POST" action="/categorizar?/categoria" use:enhance={envio} class="editor" aria-busy={enviando}>
	<input type="hidden" name="movimiento_id" value={m.movimiento_id} />
	<input type="hidden" name="comercio_clave" value={m.comercio_clave ?? ''} />
	<input type="hidden" name="nombre" value={nombre} />
	<input type="hidden" name="corregida_antes" value={m.origen_categoria === 'movimiento' ? m.categoria : ''} />

	<div class="elegir">
		{#if sugerida}
			<button class="boton primario sugerida" type="submit" name="categoria" value={sugerida} disabled={enviando}>
				<Icono nombre="ok" tam={16} grosor={2.4} />
				{nombreCategoria(sugerida)}
			</button>
		{/if}
		<label class="otra">
			<span class="sr-only">{sugerida ? 'Otra categoría' : 'Categoría'} para {nombre}</span>
			<select class="control" name="categoria" disabled={enviando} onchange={(e) => e.currentTarget.form?.requestSubmit()}>
				<option value="" selected>{sugerida ? 'Otra…' : 'Elegir categoría…'}</option>
				{#each opciones as c (c.id)}
					<option value={c.id} disabled={c.id === m.categoria}>{c.nombre}</option>
				{/each}
			</select>
		</label>
		<noscript><button class="boton" type="submit">Guardar</button></noscript>
	</div>

	{#if conRegla || m.origen_categoria === 'movimiento'}
		<div class="opciones">
			{#if conRegla}
				<label class="todos">
					<input type="checkbox" name="todos" value="si" checked={delComercio > 1} />
					<span>
						Aplicar a todos los de este comercio
						{#if delComercio > 1}<span class="tenue num">({delComercio} pendientes)</span>{/if}
					</span>
				</label>
			{/if}
			{#if m.origen_categoria === 'movimiento'}
				<button class="boton fantasma quitar" type="submit" formaction="/categorizar?/quitar" disabled={enviando}>Quitar corrección</button>
			{/if}
		</div>
	{/if}
</form>

<style>
	.editor {
		display: flex;
		flex-direction: column;
		gap: 8px;
	}

	.elegir {
		display: flex;
		flex-wrap: wrap;
		gap: 8px;
	}

	.sugerida {
		flex: 1 1 auto;
		min-height: 44px;
		justify-content: flex-start;
		overflow: hidden;
		text-overflow: ellipsis;
	}

	.otra {
		flex: 1 1 140px;
		min-width: 0;
	}

	.otra .control {
		min-height: 44px;
	}

	.opciones {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		justify-content: space-between;
		gap: 6px 12px;
	}

	.todos {
		display: flex;
		align-items: center;
		gap: 8px;
		min-height: 36px;
		font-size: 0.85rem;
		color: var(--texto-2);
		cursor: pointer;
	}

	.todos input {
		width: 18px;
		height: 18px;
		accent-color: var(--acento);
	}

	.todos .tenue {
		font-size: 0.78rem;
	}

	.quitar {
		min-height: 36px;
		padding: 0 10px;
		font-size: 0.82rem;
	}
</style>
