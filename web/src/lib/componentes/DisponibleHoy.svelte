<script lang="ts">
	import type { LoQueViene, SaldoCuenta } from '$lib/datos/tipos';
	import { diasEntre, hoyChile } from '$lib/fechas';
	import { clp, fecha, fechaHora, mesLargo, nombreBanco } from '$lib/formato';
	import Icono from './Icono.svelte';

	let {
		saldos,
		saldosAl,
		compromisos,
		sueldo,
		hoy,
		faltanTablas
	}: { saldos: SaldoCuenta[]; saldosAl: string | null; compromisos: LoQueViene[]; sueldo: string; hoy: string; faltanTablas: boolean } = $props();

	const totalSaldos = $derived(saldos.reduce((s, x) => s + x.saldo_disponible, 0));
	const sumaCompromisos = $derived(compromisos.reduce((s, c) => s + c.monto, 0));
	const paraVivir = $derived(compromisos[0]?.disponible_para_vivir_ajustado ?? totalSaldos - sumaCompromisos);
	const ahorroMinimos = $derived(compromisos.reduce((s, c) => s + (c.monto_minimo != null ? c.monto - c.monto_minimo : 0), 0));
	const diasSueldo = $derived(Math.max(1, diasEntre(hoy, sueldo)));

	function textoHora(iso: string): string {
		const [f, h] = fechaHora(iso).split(' ');
		return f === fecha(hoyChile()) ? `hoy a las ${h}` : `el ${f} a las ${h}`;
	}
</script>

<div class="rejilla rejilla-caja">
	<section class="tarjeta hoy">
		<div class="tarjeta-cabecera">
			<h2>Plata disponible hoy</h2>
			{#if saldosAl}<span class="tenue chica">Saldos {textoHora(saldosAl)}</span>{/if}
		</div>
		<p class="cifra-grande" class:negativo={totalSaldos < 0}>{clp(totalSaldos)}</p>
		{#if saldos.length}
			<ul class="lista">
				{#each saldos as s (s.banco + s.producto_nombre)}
					<li>
						<span class="icono-caja"><Icono nombre="banco" tam={18} /></span>
						<span class="cuerpo">
							<span class="titulo">{s.producto_nombre}</span>
							<span class="tenue">{nombreBanco(s.banco)}{s.actualizado ? ` · ${fechaHora(s.actualizado).split(' ')[1]}` : ''}</span>
						</span>
						<span class="num valor">{clp(s.saldo_disponible)}</span>
					</li>
				{/each}
			</ul>
		{:else}
			<p class="tenue">Aún no hay saldos de cuentas publicados.</p>
		{/if}
	</section>

	<section class="tarjeta viene" class:rojo={paraVivir < 0}>
		<div class="tarjeta-cabecera">
			<h2>Lo que viene</h2>
			<span class="tenue chica">hasta el {fecha(sueldo)}</span>
		</div>
		<p class="cifra-media num" class:positivo={paraVivir >= 0} class:negativo={paraVivir < 0}>
			{paraVivir >= 0 ? '' : '−'}{clp(Math.abs(paraVivir))}
		</p>
		<p class="tenue chica">
			{paraVivir >= 0 ? `para vivir · ${clp(paraVivir / diasSueldo)} por día` : 'te faltan para cubrir lo que vence antes del sueldo'}
		</p>
		{#if compromisos.length}
			<details class="detalle-viene">
				<summary>
					{compromisos.length} {compromisos.length === 1 ? 'pago' : 'pagos'} por <strong class="num">{clp(sumaCompromisos)}</strong>
				</summary>
				{#if ahorroMinimos > 0}
					<p class="tenue chica">
						Pagando solo mínimos {paraVivir + ahorroMinimos >= 0 ? 'te quedarían' : 'igual te faltarían'}
						<strong class="num">{clp(Math.abs(paraVivir + ahorroMinimos))}</strong>, pero el resto cobra intereses.
					</p>
				{/if}
				<ul class="lista compacta">
					{#each compromisos as c, i (i)}
						<li>
							<span class="fecha-caja num" aria-hidden="true">
								<strong>{c.fecha ? c.fecha.slice(8) : '—'}</strong>
								<small>{c.fecha ? mesLargo(c.fecha).slice(0, 3).toLowerCase() : ''}</small>
							</span>
							<span class="cuerpo">
								<span class="titulo">{c.nombre}</span>
								<span class="tenue">{c.detalle ?? ''}{c.monto_minimo != null ? ` · mínimo ${clp(c.monto_minimo)}` : ''}</span>
							</span>
							<span class="num valor">{clp(c.monto)}</span>
						</li>
					{/each}
				</ul>
				<p class="tenue chica">
					{#if faltanTablas}
						Aún no se suman pagos fijos ni deudas manuales.
					{:else}
						Incluye tarjetas, créditos, <a href="/pagos-fijos">pagos fijos</a> y <a href="/deudas/anotadas">deudas anotadas</a>.
					{/if}
				</p>
			</details>
		{:else}
			<p class="tenue chica">No hay pagos conocidos antes del sueldo.</p>
		{/if}
	</section>
</div>

<style>
	.chica {
		font-size: 0.78rem;
	}

	@media (min-width: 900px) {
		.rejilla-caja {
			grid-template-columns: minmax(0, 1fr) minmax(0, 1.25fr);
			align-items: start;
		}
	}

	.hoy,
	.viene {
		display: flex;
		flex-direction: column;
		gap: 8px;
	}

	.hoy .tarjeta-cabecera,
	.viene .tarjeta-cabecera {
		margin-bottom: 4px;
	}

	.viene.rojo {
		background:
			radial-gradient(120% 140% at 100% 0%, var(--negativo-suave), transparent 60%),
			var(--superficie);
	}

	.cifra-media {
		font-size: 1.6rem;
		font-weight: 750;
		letter-spacing: -0.03em;
		line-height: 1.1;
	}

	.detalle-viene summary {
		cursor: pointer;
		font-size: 0.88rem;
		color: var(--texto-2);
		padding: 6px 0;
	}

	.lista {
		list-style: none;
		padding: 0;
		margin: 0;
	}

	.lista li {
		display: flex;
		align-items: center;
		gap: 12px;
		padding: 10px 0;
		border-bottom: 1px solid var(--borde);
	}

	.lista li:last-child {
		border-bottom: 0;
	}

	.lista.compacta li {
		padding: 7px 0;
	}

	.fecha-caja,
	.icono-caja {
		display: flex;
		flex-direction: column;
		align-items: center;
		justify-content: center;
		flex: none;
		width: 40px;
		height: 40px;
		border-radius: 12px;
		background: var(--superficie-2);
		line-height: 1.05;
		color: var(--texto-2);
	}

	.fecha-caja strong {
		font-size: 1rem;
		color: var(--texto);
	}

	.fecha-caja small {
		font-size: 0.68rem;
		text-transform: uppercase;
		font-weight: 600;
	}

	.cuerpo {
		flex: 1;
		min-width: 0;
		display: flex;
		flex-direction: column;
	}

	.cuerpo .titulo {
		font-weight: 600;
		font-size: 0.92rem;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	.cuerpo .tenue {
		font-size: 0.76rem;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	.valor {
		font-weight: 650;
	}
</style>
