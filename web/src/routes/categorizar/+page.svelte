<script lang="ts">
	import { enhance } from '$app/forms';
	import EditorCategoria from '$lib/componentes/EditorCategoria.svelte';
	import Icono from '$lib/componentes/Icono.svelte';
	import ResultadoCambio, { type ResultadoAccion } from '$lib/componentes/ResultadoCambio.svelte';
	import SelectorMes from '$lib/componentes/SelectorMes.svelte';
	import Vacio from '$lib/componentes/Vacio.svelte';
	import { CATEGORIAS_GASTO, colorCategoria, nombreCategoria } from '$lib/categorias';
	import { CUOTAS_RAPIDAS, cuotaMensual, MAX_CUOTAS } from '$lib/categorizar';
	import { parametroMes } from '$lib/fechas';
	import { clp, fecha, mesCorto, mesLargo, nombreBanco } from '$lib/formato';

	let { data, form } = $props();

	const puedeEditar = $derived(data.rol !== 'miembro');
	// Aviso del último cambio; se puede cerrar sin esperar otra acción
	let aviso = $derived<ResultadoAccion | null>(form ?? null);
	const montoPendiente = $derived(data.pendientes.reduce((s, p) => s - p.m.monto, 0));
	const OTRAS_CUOTAS = Array.from({ length: MAX_CUOTAS - 1 }, (_, i) => i + 2).filter((n) => !CUOTAS_RAPIDAS.includes(n));
	const PESTANAS = [
		{ id: 'pendientes', texto: 'Sin categoría', href: '/categorizar' },
		{ id: 'cuotas', texto: 'Cuotas', href: '/categorizar?ver=cuotas' },
		{ id: 'reglas', texto: 'Reglas', href: '/categorizar?ver=reglas' }
	] as const;
	const contador = $derived({ pendientes: data.resumen.mes, cuotas: data.resumen.cuotas, reglas: data.reglas.length });

	function envio() {
		return async ({ update }: { update: (o?: { reset?: boolean }) => Promise<void> }) => update({ reset: false });
	}

	const enviarAlCambiar = (e: Event & { currentTarget: HTMLSelectElement }) => e.currentTarget.form?.requestSubmit();
</script>

<svelte:head><title>Categorizar · Cuotazo</title></svelte:head>

<div class="pagina">
	<header class="pagina-cabecera">
		<div>
			<h1>Categorizar</h1>
			<p class="subtitulo">Ordena lo que llegó sin categoría y las compras en cuotas sin número de cuotas</p>
		</div>
		{#if data.ver === 'pendientes'}<SelectorMes mes={data.mes} />{/if}
	</header>

	<nav class="pestanas" aria-label="Secciones">
		{#each PESTANAS as p (p.id)}
			<a href={p.href} class:activa={data.ver === p.id} aria-current={data.ver === p.id ? 'page' : undefined} data-sveltekit-noscroll>
				{p.texto}
				{#if contador[p.id] > 0}<span class="cuenta num" class:aviso={p.id !== 'reglas'}>{contador[p.id]}</span>{/if}
			</a>
		{/each}
	</nav>

	{#if aviso}
		<ResultadoCambio resultado={aviso} oncambio={(r) => (aviso = r)} />
	{/if}

	{#if !data.disponible}
		<section class="tarjeta">
			<Vacio icono="reloj" titulo="Aún no disponible">La categorización necesita una actualización de la base de datos.</Vacio>
		</section>
	{:else if data.ver === 'pendientes'}
		{#if data.resumen.otrosMeses.length}
			<p class="otros-meses">
				<span class="tenue">También quedan en:</span>
				{#each data.resumen.otrosMeses as o (o.mes)}
					<a class="insignia aviso" href="/categorizar?mes={parametroMes(o.mes)}" data-sveltekit-noscroll>{mesCorto(o.mes)} · {o.cantidad}</a>
				{/each}
			</p>
		{/if}

		{#if data.pendientes.length}
			<p class="tenue resumen">
				{data.pendientes.length}
				{data.pendientes.length === 1 ? 'gasto' : 'gastos'} sin categoría en {mesLargo(data.mes)} · <span class="num">{clp(montoPendiente)}</span>
			</p>
			<ul class="lista">
				{#each data.pendientes as p (p.m.movimiento_id)}
					<li class="tarjeta item">
						<div class="cabeza">
							<div class="cuerpo">
								<p class="titulo">{p.m.comercio ?? p.m.glosa}</p>
								<p class="meta"><span class="num">{fecha(p.m.fecha)}</span> · {p.m.producto_nombre} · {nombreBanco(p.m.banco)}</p>
							</div>
							<p class="monto num">{clp(p.m.monto, true)}</p>
						</div>
						{#if p.sugerida}
							<p class="por-que tenue">
								Sugerida: {p.sugerida.fuente === 'movimiento' ? 'ya la usaste en este comercio' : 'la más usada en este comercio'}
							</p>
						{/if}
						{#if puedeEditar}
							<EditorCategoria m={p.m} sugerida={p.sugerida?.categoria ?? null} delComercio={p.delComercio} onresultado={() => {}} />
						{/if}
					</li>
				{/each}
			</ul>
		{:else}
			<section class="tarjeta">
				<Vacio icono="ok" titulo="Todo categorizado">No quedan gastos sin categoría en {mesLargo(data.mes)}.</Vacio>
			</section>
		{/if}
	{:else if data.ver === 'cuotas'}
		<p class="tenue explicacion">
			Estas compras llegaron "en cuotas" pero el banco aún no dice en cuántas. Mientras no lo declares cuentan completas en el gasto del mes
			y en la próxima tarjeta. Elige el número de cuotas y se cuenta solo la cuota.
		</p>
		{#if data.porDeclarar.length}
			<ul class="lista">
				{#each data.porDeclarar as m (m.movimiento_id)}
					{@const total = Math.abs(m.monto_banco)}
					<li class="tarjeta item">
						<div class="cabeza">
							<div class="cuerpo">
								<p class="titulo">{m.comercio ?? m.glosa}</p>
								<p class="meta"><span class="num">{fecha(m.fecha)}</span> · {m.producto_nombre} · {nombreBanco(m.banco)}</p>
							</div>
							<p class="monto num">{clp(total)}</p>
						</div>
						{#if puedeEditar}
							<form method="POST" action="?/cuotas" use:enhance={envio} class="cuotas">
								<input type="hidden" name="movimiento_id" value={m.movimiento_id} />
								<input type="hidden" name="total" value={total} />
								<input type="hidden" name="cuotas_antes" value="" />
								<div class="rapidas">
									{#each CUOTAS_RAPIDAS as n (n)}
										<button class="boton opcion" type="submit" name="cuotas" value={n}>
											{#if n === 1}
												Al contado
											{:else}
												<strong>{n}</strong> <span class="num">× {clp(cuotaMensual(total, n))}</span>
											{/if}
										</button>
									{/each}
								</div>
								<label>
									<span class="sr-only">Otro número de cuotas para {m.comercio ?? m.glosa}</span>
									<select class="control" name="cuotas" onchange={enviarAlCambiar}>
										<option value="" selected>Otro número de cuotas…</option>
										{#each OTRAS_CUOTAS as n (n)}
											<option value={n}>{n} cuotas · {clp(cuotaMensual(total, n))} al mes</option>
										{/each}
									</select>
								</label>
								<noscript><button class="boton" type="submit">Guardar</button></noscript>
							</form>
						{/if}
					</li>
				{/each}
			</ul>
		{:else}
			<section class="tarjeta">
				<Vacio icono="ok" titulo="Nada por declarar">Todas las compras en cuotas tienen su número de cuotas.</Vacio>
			</section>
		{/if}

		{#if data.declaradas.length}
			<section class="tarjeta">
				<div class="tarjeta-cabecera"><h2>Declaradas</h2></div>
				<ul class="filas">
					{#each data.declaradas as c (c.movimiento_id)}
						<li>
							<div class="cuerpo">
								<p class="titulo">{c.comercio ?? c.comercio_clave}</p>
								<p class="meta num">{c.cuotas_total} cuotas de {clp(c.cuota)} · total {clp(c.monto_compra)}</p>
							</div>
							{#if puedeEditar}
								<form method="POST" action="?/cuotas" use:enhance={envio}>
									<input type="hidden" name="movimiento_id" value={c.movimiento_id} />
									<input type="hidden" name="cuotas_antes" value={c.cuotas_total} />
									<input type="hidden" name="quitar" value="si" />
									<button class="boton fantasma" type="submit" aria-label="Quitar la declaración de {c.comercio ?? c.comercio_clave}">Quitar</button>
								</form>
							{/if}
						</li>
					{/each}
				</ul>
			</section>
		{/if}
	{:else}
		<p class="tenue explicacion">
			Una regla pone en una categoría todos los gastos de un comercio, los de ahora y los que vengan. Una corrección hecha a un movimiento
			puntual manda sobre la regla.
		</p>
		{#if data.reglas.length}
			<section class="tarjeta">
				<ul class="filas">
					{#each data.reglas as r (r.comercio_clave)}
						<li>
							<div class="cuerpo">
								<p class="titulo">{r.comercio_clave}</p>
								{#if !puedeEditar}
									<p class="meta"><span class="punto" style:background={colorCategoria(r.categoria)}></span> {nombreCategoria(r.categoria)}</p>
								{/if}
							</div>
							{#if puedeEditar}
								<form method="POST" action="?/regla" use:enhance={envio} class="cambiar-regla">
									<input type="hidden" name="comercio_clave" value={r.comercio_clave} />
									<input type="hidden" name="regla_antes" value={r.categoria} />
									<label>
										<span class="sr-only">Categoría de {r.comercio_clave}</span>
										<select class="control" name="categoria" onchange={enviarAlCambiar}>
											{#each CATEGORIAS_GASTO.filter((c) => c.id !== 'sin_categoria') as c (c.id)}
												<option value={c.id} selected={c.id === r.categoria}>{c.nombre}</option>
											{/each}
										</select>
									</label>
								</form>
								<form method="POST" action="?/regla" use:enhance={envio}>
									<input type="hidden" name="comercio_clave" value={r.comercio_clave} />
									<input type="hidden" name="regla_antes" value={r.categoria} />
									<input type="hidden" name="quitar" value="si" />
									<button class="boton fantasma borrar" type="submit" aria-label="Borrar la regla de {r.comercio_clave}"><Icono nombre="borrar" tam={17} /></button>
								</form>
							{/if}
						</li>
					{/each}
				</ul>
			</section>
		{:else}
			<section class="tarjeta">
				<Vacio icono="categorias" titulo="Sin reglas">Marca "Aplicar a todos los de este comercio" al categorizar y la regla aparecerá aquí.</Vacio>
			</section>
		{/if}
	{/if}
</div>

<style>
	.pestanas {
		display: flex;
		gap: 4px;
		padding: 4px;
		border-radius: 14px;
		background: var(--superficie-2);
		overflow-x: auto;
	}

	.pestanas a {
		flex: 1;
		display: inline-flex;
		align-items: center;
		justify-content: center;
		gap: 6px;
		min-height: 40px;
		padding: 0 12px;
		border-radius: 11px;
		color: var(--texto-2);
		font-weight: 600;
		font-size: 0.88rem;
		text-decoration: none;
		white-space: nowrap;
	}

	.pestanas a.activa {
		background: var(--superficie);
		color: var(--texto);
		box-shadow: var(--sombra);
	}

	.cuenta {
		min-width: 20px;
		padding: 0 6px;
		border-radius: 999px;
		background: var(--superficie-3, var(--borde));
		font-size: 0.72rem;
		line-height: 20px;
		text-align: center;
	}

	.cuenta.aviso {
		background: var(--aviso-suave);
		color: var(--aviso);
	}

	.otros-meses {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 6px;
	}

	.otros-meses a {
		text-decoration: none;
	}

	.resumen,
	.explicacion {
		margin: 0;
	}

	.lista {
		list-style: none;
		margin: 0;
		padding: 0;
		display: flex;
		flex-direction: column;
		gap: 10px;
	}

	.item {
		display: flex;
		flex-direction: column;
		gap: 10px;
		padding: 14px;
	}

	.cabeza {
		display: flex;
		align-items: flex-start;
		gap: 12px;
	}

	.cuerpo {
		flex: 1;
		min-width: 0;
	}

	.titulo {
		font-weight: 600;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	.meta {
		font-size: 0.78rem;
		color: var(--texto-3);
	}

	.monto {
		flex: none;
		font-weight: 650;
	}

	.por-que {
		font-size: 0.78rem;
		margin: -4px 0 0;
	}

	.cuotas {
		display: flex;
		flex-direction: column;
		gap: 8px;
	}

	.rapidas {
		display: grid;
		grid-template-columns: repeat(2, minmax(0, 1fr));
		gap: 8px;
	}

	@media (min-width: 720px) {
		.rapidas {
			grid-template-columns: repeat(4, minmax(0, 1fr));
		}
	}

	.opcion {
		min-height: 44px;
		gap: 4px;
		padding: 0 10px;
	}

	.opcion span {
		font-weight: 500;
		color: var(--texto-2);
	}

	.cuotas .control {
		min-height: 44px;
	}

	.filas {
		list-style: none;
		margin: 0;
		padding: 0;
	}

	.filas li {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 10px;
		padding: 10px 0;
		border-bottom: 1px solid var(--borde);
	}

	.filas li:last-child {
		border-bottom: 0;
	}

	.filas .cuerpo {
		flex: 1 1 160px;
	}

	.cambiar-regla {
		flex: 1 1 180px;
		min-width: 0;
	}

	.borrar {
		min-width: 40px;
		padding: 0 10px;
	}
</style>
