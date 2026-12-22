<script lang="ts" module>
	export interface ResultadoAccion {
		ok?: string;
		error?: string;
		/** operaciones para deshacer, en JSON */
		deshacer?: string | null;
	}
</script>

<script lang="ts">
	import { enhance } from '$app/forms';
	import Icono from './Icono.svelte';

	let { resultado, oncambio }: { resultado: ResultadoAccion; oncambio: (r: ResultadoAccion | null) => void } = $props();

	let enviando = $state(false);
</script>

{#if resultado.error}
	<p class="aviso-caja error resultado" role="alert">
		<Icono nombre="alerta" tam={18} />
		<span class="texto">{resultado.error}</span>
		<button class="cerrar" type="button" aria-label="Cerrar aviso" onclick={() => oncambio(null)}><Icono nombre="cerrar" tam={16} /></button>
	</p>
{:else if resultado.ok}
	<div class="aviso-caja ok resultado" role="status">
		<Icono nombre="ok" tam={18} />
		<span class="texto">{resultado.ok}</span>
		{#if resultado.deshacer}
			<form
				method="POST"
				action="/categorizar?/deshacer"
				use:enhance={() => {
					enviando = true;
					return async ({ result, update }) => {
						enviando = false;
						if (result.type === 'success' || result.type === 'failure') oncambio((result.data ?? null) as ResultadoAccion | null);
						await update({ reset: false });
					};
				}}
			>
				<input type="hidden" name="ops" value={resultado.deshacer} />
				<button class="boton deshacer" type="submit" disabled={enviando}><Icono nombre="deshacer" tam={16} /> Deshacer</button>
			</form>
		{/if}
		<button class="cerrar" type="button" aria-label="Cerrar aviso" onclick={() => oncambio(null)}><Icono nombre="cerrar" tam={16} /></button>
	</div>
{/if}

<style>
	.resultado {
		display: grid;
		grid-template-columns: auto minmax(0, 1fr) auto;
		align-items: center;
		gap: 6px 8px;
	}

	.resultado form {
		grid-column: 2;
		grid-row: 2;
		justify-self: start;
	}

	.resultado .cerrar {
		grid-column: 3;
		grid-row: 1;
	}

	.deshacer {
		min-height: 34px;
		padding: 0 12px;
		font-size: 0.85rem;
	}

	.cerrar {
		display: grid;
		place-items: center;
		flex: none;
		width: 30px;
		height: 30px;
		border: 0;
		border-radius: 8px;
		background: transparent;
		color: inherit;
		cursor: pointer;
	}
</style>
