<script lang="ts">
	import { enhance } from '$app/forms';
	import CampoMonto from '$lib/componentes/CampoMonto.svelte';
	import Icono from '$lib/componentes/Icono.svelte';
	import Vacio from '$lib/componentes/Vacio.svelte';
	import { CATEGORIAS_GASTO, nombreCategoria } from '$lib/categorias';
	import type { TopeGasto } from '$lib/datos/tipos';
	import { clp } from '$lib/formato';
	import { equivalenteDiario, FUERA_DE_TOPES, nombrePeriodo, PERIODOS } from '$lib/topes';

	let { data, form } = $props();
	const puedeEditar = $derived(data.rol !== 'miembro');
	const categorias = CATEGORIAS_GASTO.filter((c) => !FUERA_DE_TOPES.has(c.id));
	const ORIGEN = { producto: 'Banco', manual: 'Anotada', compra: 'Compra en cuotas' };

	let editando = $state<string | null>(null);

	function envio() {
		return async ({ result, update }: { result: { type: string }; update: (o?: { reset?: boolean }) => Promise<void> }) => {
			await update({ reset: result.type === 'success' });
			if (result.type === 'success') editando = null;
		};
	}
</script>

{#snippet formularioTope(t: TopeGasto | null)}
	<form method="POST" action="?/tope" use:enhance={envio} class="formulario">
		<input type="hidden" name="tope_id" value={t?.tope_id ?? ''} />
		<input type="hidden" name="activo" value={t && !t.activo ? 'no' : 'si'} />
		<div class="rejilla-form">
			<label class="campo">
				<span>Nombre</span>
				<input class="control" name="nombre" maxlength="40" required value={t?.nombre ?? ''} placeholder="Ej: Salidas" />
			</label>
			<label class="campo">
				<span>Período</span>
				<select class="control" name="periodo">
					{#each PERIODOS as p (p.id)}
						<option value={p.id} selected={(t?.periodo ?? 'semana') === p.id}>{p.nombre}</option>
					{/each}
				</select>
			</label>
			<CampoMonto nombre="monto" etiqueta="Monto" valor={t?.monto ?? null} requerido />
		</div>
		<fieldset class="categorias">
			<legend>Categorías que cuentan</legend>
			{#each categorias as c (c.id)}
				<label class="chip">
					<input type="checkbox" name="categorias" value={c.id} checked={t?.categorias.includes(c.id) ?? false} />
					{c.nombre}
				</label>
			{/each}
		</fieldset>
		<div class="acciones-form">
			<button class="boton primario" type="submit">{t ? 'Guardar' : 'Crear tope'}</button>
			{#if t}<button class="boton fantasma" type="button" onclick={() => (editando = null)}>Cancelar</button>{/if}
		</div>
	</form>
{/snippet}

<svelte:head><title>Topes y plan · Cuotazo</title></svelte:head>

<div class="pagina">
	<header class="pagina-cabecera">
		<div>
			<h1>Topes y plan</h1>
			<p class="subtitulo">Cuánto gastar por período, qué deuda pagar primero y tu colchón</p>
		</div>
	</header>

	{#if form?.error}
		<p class="aviso-caja error" role="alert"><Icono nombre="alerta" tam={18} /> {form.error}</p>
	{:else if form?.ok}
		<p class="aviso-caja ok" role="status"><Icono nombre="ok" tam={18} /> {form.ok}</p>
	{/if}

	{#if !data.disponible}
		<section class="tarjeta">
			<Vacio icono="reloj" titulo="Aún no disponible">Los topes y el plan necesitan una actualización de la base de datos.</Vacio>
		</section>
	{:else}
		<section class="tarjeta" id="topes">
			<div class="tarjeta-cabecera">
				<div>
					<h2>Topes de gasto</h2>
					<p class="tenue">Días, semanas (lunes a domingo), meses y años calendario. Una categoría puede estar en más de un tope.</p>
				</div>
			</div>
			{#if data.topes.length}
				<ul class="lista">
					{#each data.topes as t, i (t.tope_id)}
						<li class:pausado={!t.activo}>
							{#if editando === t.tope_id}
								{@render formularioTope(t)}
							{:else}
								<div class="fila">
									<div class="cuerpo">
										<strong>{t.nombre}{t.activo ? '' : ' · pausado'}</strong>
										<span class="tenue">
											{clp(t.monto)} {nombrePeriodo(t.periodo).toLowerCase()} · ≈ {clp(equivalenteDiario(t.monto, t.periodo))} al día ·
											{t.categorias.map(nombreCategoria).join(', ')}
										</span>
									</div>
									{#if puedeEditar}
										<div class="botones">
											<form method="POST" action="?/moverTope" use:enhance>
												<input type="hidden" name="tope_id" value={t.tope_id} />
												<button class="boton fantasma chico" name="direccion" value="arriba" disabled={i === 0} aria-label="Subir {t.nombre}">↑</button>
												<button class="boton fantasma chico" name="direccion" value="abajo" disabled={i === data.topes.length - 1} aria-label="Bajar {t.nombre}">↓</button>
											</form>
											<button class="boton fantasma chico" type="button" onclick={() => (editando = t.tope_id)} aria-label="Editar {t.nombre}"><Icono nombre="editar" tam={15} /></button>
											<form method="POST" action="?/activarTope" use:enhance>
												<input type="hidden" name="tope_id" value={t.tope_id} />
												<button class="boton fantasma chico" type="submit">{t.activo ? 'Pausar' : 'Activar'}</button>
											</form>
											<form method="POST" action="?/borrarTope" use:enhance>
												<input type="hidden" name="tope_id" value={t.tope_id} />
												<button class="boton fantasma chico" type="submit" aria-label="Borrar {t.nombre}"><Icono nombre="borrar" tam={15} /></button>
											</form>
										</div>
									{/if}
								</div>
							{/if}
						</li>
					{/each}
				</ul>
			{:else}
				<p class="tenue">Aún no tienes topes. Parte por los gastos que más se te escapan: súper por semana, bencina por mes, ropa por año.</p>
			{/if}
			{#if puedeEditar}
				<details class="nuevo" open={!data.topes.length}>
					<summary>Nuevo tope</summary>
					{@render formularioTope(null)}
				</details>
			{/if}
		</section>

		<section class="tarjeta" id="plan">
			<div class="tarjeta-cabecera">
				<div>
					<h2>Plan de deudas</h2>
					<p class="tenue">La primera con saldo es tu meta: ahí va el abono sugerido de cada mes.</p>
				</div>
				<a href="/deudas/anotadas">Anotar una deuda</a>
			</div>
			{#if data.plan.length}
				<ol class="lista">
					{#each data.plan as p, i (p.plan_deuda_id)}
						<li>
							<div class="fila">
								<span class="pos num">{p.posicion}</span>
								<div class="cuerpo">
									<strong>{p.nombre}</strong>
									<span class="tenue">{ORIGEN[p.origen]} · saldo {clp(p.saldo)}{p.estado === 'saldada' ? ' · saldada' : p.estado === 'no_encontrada' ? ' · ya no aparece' : ''}</span>
								</div>
								{#if puedeEditar}
									<div class="botones">
										<form method="POST" action="?/moverPlan" use:enhance>
											<input type="hidden" name="plan_deuda_id" value={p.plan_deuda_id} />
											<button class="boton fantasma chico" name="direccion" value="arriba" disabled={i === 0} aria-label="Subir {p.nombre}">↑</button>
											<button class="boton fantasma chico" name="direccion" value="abajo" disabled={i === data.plan.length - 1} aria-label="Bajar {p.nombre}">↓</button>
										</form>
										<form method="POST" action="?/quitarPlan" use:enhance>
											<input type="hidden" name="plan_deuda_id" value={p.plan_deuda_id} />
											<button class="boton fantasma chico" type="submit" aria-label="Quitar {p.nombre} del plan"><Icono nombre="borrar" tam={15} /></button>
										</form>
									</div>
								{/if}
							</div>
						</li>
					{/each}
				</ol>
			{:else}
				<p class="tenue">Suma tus deudas en el orden en que quieres pagarlas. Lo usual: primero la de tasa más alta o la más chica.</p>
			{/if}
			{#if puedeEditar && data.candidatas.length}
				<form method="POST" action="?/agregarPlan" use:enhance class="fila-form">
					<label class="campo ancho">
						<span>Agregar al final del plan</span>
						<select class="control" name="deuda" required>
							{#each data.candidatas as c (c.origen + c.referencia)}
								<option value="{c.origen}|{c.referencia}">{c.nombre} · {clp(c.saldo)}</option>
							{/each}
						</select>
					</label>
					<button class="boton" type="submit">Agregar</button>
				</form>
			{/if}
			<p class="tenue nota">¿Un crédito automotriz u otra deuda que el banco no informa? <a href="/deudas/anotadas">Anótala</a> con su saldo, cuota y cuotas restantes y luego súmala aquí.</p>
		</section>

		<section class="tarjeta" id="colchon">
			<div class="tarjeta-cabecera">
				<div>
					<h2>Colchón</h2>
					<p class="tenue">Plata guardada para imprevistos, aparte del plan de deudas. Actualiza lo que llevas cuando ahorres.</p>
				</div>
			</div>
			<form method="POST" action="?/colchon" use:enhance class="fila-form">
				<CampoMonto nombre="objetivo" etiqueta="Meta" valor={data.colchon.objetivo} />
				<CampoMonto nombre="actual" etiqueta="Llevas" valor={data.colchon.actual} />
				{#if puedeEditar}<button class="boton" type="submit">Guardar</button>{/if}
			</form>
		</section>
	{/if}
</div>

<style>
	.lista {
		list-style: none;
		padding: 0;
		margin: 0 0 12px;
	}

	.lista li {
		padding: 10px 0;
		border-bottom: 1px solid var(--borde);
	}

	.lista li:last-child {
		border-bottom: 0;
	}

	.lista li.pausado .cuerpo {
		opacity: 0.6;
	}

	.fila {
		display: flex;
		align-items: center;
		gap: 10px;
		flex-wrap: wrap;
	}

	.cuerpo {
		flex: 1;
		min-width: 200px;
		display: flex;
		flex-direction: column;
		gap: 2px;
	}

	.cuerpo .tenue {
		font-size: 0.78rem;
	}

	.botones {
		display: flex;
		gap: 2px;
		align-items: center;
	}

	.botones form {
		display: flex;
	}

	.chico {
		min-height: 34px;
		padding: 0 10px;
	}

	.pos {
		display: grid;
		place-items: center;
		flex: none;
		width: 26px;
		height: 26px;
		border-radius: 999px;
		background: var(--superficie-2);
		font-weight: 700;
		font-size: 0.8rem;
	}

	.formulario {
		display: flex;
		flex-direction: column;
		gap: 12px;
		padding: 4px 0;
	}

	.categorias {
		border: 0;
		padding: 0;
		margin: 0;
		display: flex;
		flex-wrap: wrap;
		gap: 6px;
	}

	.categorias legend {
		font-size: 0.75rem;
		font-weight: 600;
		color: var(--texto-3);
		margin-bottom: 6px;
	}

	.chip {
		display: inline-flex;
		align-items: center;
		gap: 6px;
		padding: 6px 10px;
		border-radius: 999px;
		border: 1px solid var(--borde-fuerte);
		font-size: 0.8rem;
		cursor: pointer;
	}

	.chip:has(input:checked) {
		background: var(--acento-suave);
		border-color: var(--acento);
		color: var(--acento-tinta);
	}

	.acciones-form {
		display: flex;
		gap: 8px;
	}

	.nuevo summary {
		cursor: pointer;
		font-weight: 600;
		padding: 6px 0;
	}

	.fila-form {
		display: flex;
		flex-wrap: wrap;
		align-items: flex-end;
		gap: 10px;
	}

	.fila-form .campo {
		flex: 1;
		min-width: 160px;
	}

	.nota {
		margin-top: 10px;
		font-size: 0.8rem;
	}
</style>
