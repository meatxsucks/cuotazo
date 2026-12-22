<script lang="ts" module>
	import type { EstadoDeber } from '$lib/pagos';

	export const TEXTO_ESTADO: Record<EstadoDeber, string> = {
		pagado: 'Pagado',
		minimo: 'Solo mínimo',
		vencido: 'Vencido',
		pendiente: 'Pendiente'
	};
</script>

<script lang="ts">
	import Icono from './Icono.svelte';

	let { estado, tam = 22 }: { estado: EstadoDeber; tam?: number } = $props();

	const ICONO: Record<EstadoDeber, string> = { pagado: 'ok', minimo: 'reloj', vencido: 'alerta', pendiente: 'reloj' };
</script>

<span class="marca {estado}" style:--tam="{tam}px" title={TEXTO_ESTADO[estado]}>
	<Icono nombre={ICONO[estado]} tam={Math.round(tam * 0.6)} grosor={2.4} />
	<span class="sr-only">{TEXTO_ESTADO[estado]}</span>
</span>

<style>
	.marca {
		display: inline-grid;
		place-items: center;
		width: var(--tam);
		height: var(--tam);
		border-radius: 999px;
		flex: none;
		background: var(--superficie-2);
		color: var(--texto-3);
	}
	.pagado {
		background: var(--acento-suave);
		color: var(--acento-tinta);
	}
	.minimo {
		background: var(--aviso-suave);
		color: var(--aviso);
	}
	.vencido {
		background: var(--negativo-suave);
		color: var(--negativo);
	}
</style>
