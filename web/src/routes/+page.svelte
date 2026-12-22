<script lang="ts">
	import { SvelteSet } from 'svelte/reactivity';
	import BarraProgreso from '$lib/componentes/BarraProgreso.svelte';
	import Icono from '$lib/componentes/Icono.svelte';
	import MarcaDeber from '$lib/componentes/MarcaDeber.svelte';
	import Vacio from '$lib/componentes/Vacio.svelte';
	import type { Aviso, EstadoTopeGasto, PagoCiclo } from '$lib/datos/tipos';
	import { diasEntre } from '$lib/fechas';
	import { clp, fecha, mesCorto, porcentaje } from '$lib/formato';
	import { estadoDeber, montoDeber, textoVence } from '$lib/pagos';
	import { accionAviso, nombrePeriodo, ordenarAvisos, semaforoHoy, textoRestante, topeRelevante } from '$lib/topes';

	let { data } = $props();

	const CLAVE_DESCARTADOS = 'cuotazo:avisos-descartados';
	const descartados = new SvelteSet<string>();

	$effect(() => {
		try {
			for (const c of JSON.parse(localStorage.getItem(CLAVE_DESCARTADOS) ?? '[]')) descartados.add(String(c));
		} catch {
			localStorage.removeItem(CLAVE_DESCARTADOS);
		}
	});

	function descartar(clave: string) {
		descartados.add(clave);
		localStorage.setItem(CLAVE_DESCARTADOS, JSON.stringify([...descartados]));
	}

	const h = $derived(data.hoyTope);
	const semaforo = $derived(h ? semaforoHoy(h.restante_hoy, h.referencia_diaria) : 'sin_topes');
	const relevantes = $derived(data.topes.filter(topeRelevante));
	const resto = $derived(data.topes.filter((t) => !topeRelevante(t)));
	const avisos = $derived(ordenarAvisos(data.avisos, descartados));

	const dia = (iso: string | null) => (iso ? `${Number(iso.slice(8, 10))} ${mesCorto(iso)}` : 'sin fecha');

	const TEXTO_SEMAFORO = { verde: 'Vas bien hoy', amarillo: 'Te queda poco para hoy', rojo: 'Ya te pasaste hoy', sin_topes: '' };

	function estadoPago(p: PagoCiclo): string {
		if (p.estado === 'pagado') return 'Pagada';
		if (p.estado === 'minimo') return p.por_pagar > 0 ? `Solo mínimo · faltan ${clp(p.por_pagar)}` : 'Solo mínimo';
		if (!p.fecha) return 'Pendiente';
		const n = diasEntre(data.hoy, p.fecha);
		return n < 0 ? 'Vencida' : n === 0 ? 'Vence hoy' : n === 1 ? 'Vence mañana' : `Vence el ${fecha(p.fecha).slice(0, 5)}`;
	}

	function montoAviso(a: Aviso): string {
		if (a.monto == null) return '';
		if (a.tipo === 'tope_excedido') return `+${clp(a.monto)}`;
		if (a.tipo === 'pago_minimo') return `quedan ${clp(a.monto)}`;
		return clp(a.monto);
	}

	function detalleAviso(a: Aviso): string {
		if (a.tipo === 'pago_con_linea') return 'La deuda no baja: solo cambia de lugar y paga intereses dos veces.';
		if (a.tipo === 'pago_minimo') return 'El resto del estado de cuenta empieza a cobrar intereses.';
		if (a.tipo === 'cuotas_por_declarar') return 'Hoy se cuentan completas en el gasto del mes y en la próxima tarjeta.';
		if (a.tipo === 'tope_excedido' && a.fecha) return `El tope se reinicia después del ${fecha(a.fecha).slice(0, 5)}.`;
		return '';
	}
</script>

{#snippet filaTope(t: EstadoTopeGasto)}
	<li class={t.estado}>
		<span class="fila-top">
			<span class="nombre">{t.nombre}</span>
			<span class="insignia">{nombrePeriodo(t.periodo).replace('Por ', 'por ')}</span>
			<span class="num valor">{clp(t.gastado)} <span class="de">/ {clp(t.monto)}</span></span>
		</span>
		<BarraProgreso valor={t.gastado} limite={t.monto ?? 0} alto={6} />
		<span class="pie-tope">
			<span class:negativo={t.estado === 'excedido'}>{textoRestante(t)}</span>
			{#if t.periodo === 'anio' && t.proporcional != null}
				<span class="tenue">devengado a la fecha {clp(t.proporcional)}</span>
			{:else if t.estado === 'sobre_ritmo' && t.ritmo != null}
				<span class="aviso-texto">{clp(t.ritmo)} sobre el ritmo</span>
			{/if}
		</span>
	</li>
{/snippet}

<svelte:head><title>Resumen · Cuotazo</title></svelte:head>

<div class="pagina">
	<header class="pagina-cabecera">
		<h1>Resumen</h1>
	</header>

	{#if !data.disponible}
		<section class="tarjeta">
			<Vacio icono="reloj" titulo="El Resumen nuevo aún no está disponible">
				Necesita una actualización de la base de datos. Mientras, revisa <a href="/mes">el mes</a> y <a href="/deudas">tus deudas</a>.
			</Vacio>
		</section>
	{:else}
		<div class="rejilla rejilla-2">
			<section class="tarjeta hoy {semaforo}" aria-live="polite">
				{#if !h || h.topes === 0}
					<p class="etiqueta">Hoy puedes gastar</p>
					<p class="tenue">Crea topes para súper, bencina o salidas y te diremos cuánto puedes gastar cada día.</p>
					<a class="boton primario" href="/ajustes#topes">Crear mi primer tope</a>
				{:else}
					<p class="etiqueta"><span class="luz" aria-hidden="true"></span>Hoy puedes gastar · {TEXTO_SEMAFORO[semaforo]}</p>
					<p class="cifra-grande" class:negativo={h.restante_hoy < 0}>{clp(h.restante_hoy)}</p>
					<p class="tenue">Llevas {clp(h.gasto_hoy)} de {clp(h.referencia_diaria)} diarios según tus topes</p>
					{#if data.ritmoMes != null}
						<p class="ritmo" class:positivo={data.ritmoMes <= 0} class:negativo={data.ritmoMes > 0}>
							Este mes vas {clp(Math.abs(data.ritmoMes))} {data.ritmoMes > 0 ? 'sobre' : 'bajo'} el plan
						</p>
					{/if}
				{/if}
				<a class="promedio" href="/mes#promedio" title="Gasto del mes calendario dividido por los días transcurridos. Las compras en cuotas aún sin facturar se cuentan completas por ahora.">
					Promedio diario este mes <strong class="num">{data.promedio.actual != null ? clp(data.promedio.actual) : 'sin datos'}</strong>
					{#if data.promedio.anterior != null}<span>· mes pasado <strong class="num">{clp(data.promedio.anterior)}</strong></span>{/if}
				</a>
			</section>

			<section class="tarjeta">
				<div class="tarjeta-cabecera">
					<h2>Topes de gasto</h2>
					<a href="/ajustes#topes">Ajustar</a>
				</div>
				{#if !data.topes.length}
					<p class="tenue">Aún no tienes topes. <a href="/ajustes#topes">Crea el primero</a> para medir tu gasto en tiempo real.</p>
				{:else}
					<ul class="topes">
						{#each relevantes as t (t.tope_id)}
							{@render filaTope(t)}
						{:else}
							<li class="tenue">Ningún tope en riesgo: todos van dentro del ritmo.</li>
						{/each}
					</ul>
					{#if resto.length}
						<details class="todos">
							<summary>Ver todos ({data.topes.length})</summary>
							<ul class="topes">
								{#each resto as t (t.tope_id)}
									{@render filaTope(t)}
								{/each}
							</ul>
						</details>
					{/if}
				{/if}
				{#if data.sinCategoria}
					<a class="sin-categoria" href="/categorizar">
						<span>Sin categoría: <strong class="num">{clp(data.sinCategoria.gastado)}</strong></span>
						{#if data.porCategorizar > 0}<span class="insignia aviso">Categorizar {data.porCategorizar}</span>{/if}
					</a>
				{/if}
			</section>
		</div>

		{#if data.deberes && data.deberes.cantidad}
			{@const r = data.deberes}
			<section class="tarjeta deberes">
				<div class="tarjeta-cabecera">
					<h2>Mis pagos del mes</h2>
					<a href="/mes">Ver todos ({r.cantidad})</a>
				</div>
				<p class="avance">
					Pagado <strong class="num">{clp(r.pagado)}</strong> de <span class="num">{clp(r.total)}</span>
					<span class="tenue">{r.falta > 0 ? `· faltan ${clp(r.falta)}` : '· todo pagado'}</span>
				</p>
				<BarraProgreso valor={r.pagado} limite={Math.max(r.total, 1)} alto={8} avance />
				{#if r.vencidos.length || r.proximos.length}
					<ul class="lista-deberes">
						{#each [...r.vencidos, ...r.proximos] as p (p.clave)}
							{@const e = estadoDeber(p, data.hoy)}
							<li class={e}>
								<MarcaDeber estado={e} />
								<span class="cuando num">{dia(p.fecha)}</span>
								<span class="que">
									<span class="nombre">{p.nombre}</span>
									<span class="estado">{e === 'minimo' ? `Mínimo cubierto · ${textoVence(p.fecha, data.hoy).toLowerCase()}` : textoVence(p.fecha, data.hoy)}</span>
								</span>
								<span class="num valor">{clp(montoDeber(p))}</span>
							</li>
						{/each}
					</ul>
				{:else}
					<p class="tenue chica">No queda nada por pagar en este ciclo.</p>
				{/if}
			</section>
		{/if}

		<div class="rejilla rejilla-2">
			{#if data.plan}
				{@const p = data.plan}
				<section class="tarjeta">
					<div class="tarjeta-cabecera">
						<h2>Plan de deudas</h2>
						<a href="/deudas">Ver plan</a>
					</div>
					{#if !p.deudas}
						<p class="tenue">Ordena tus deudas y te diremos cuál pagar primero y cuánto abonar. <a href="/ajustes#plan">Armar mi plan</a></p>
					{:else if p.meta_nombre}
						<p class="meta"><span class="tenue">Meta:</span> <strong>{p.meta_nombre}</strong></p>
						<BarraProgreso valor={p.meta_pagado ?? 0} limite={Math.max(p.meta_saldo_inicial ?? 0, 1)} alto={8} />
						<p class="tenue chica">
							Quedan {clp(p.meta_saldo)} · avance {porcentaje(p.meta_avance_porcentaje)}{p.deudas > 1 ? ` · ${p.deudas_saldadas} de ${p.deudas} saldadas` : ''}
						</p>
						{#if (p.abono_sugerido ?? 0) > 0}
							<p class="abono">Abono sugerido este mes <strong class="num positivo">{clp(p.abono_sugerido)}</strong></p>
						{:else if p.sobrante != null}
							<p class="abono">Este mes no sobra para abonar <span class="tenue">(faltan {clp(Math.abs(p.sobrante))} con tus topes)</span></p>
						{/if}
					{:else}
						<p class="positivo">Todas las deudas del plan están saldadas.</p>
					{/if}


					<div class="colchon">
						{#if p.colchon_objetivo}
							<p class="fila-top">
								<span class="nombre">Colchón</span>
								<span class="num">{clp(p.colchon_actual)} <span class="de">/ {clp(p.colchon_objetivo)}</span></span>
							</p>
							<BarraProgreso valor={p.colchon_actual} limite={p.colchon_objetivo} alto={6} />
							<p class="tenue chica">
								{(p.colchon_falta ?? 0) > 0 ? `Faltan ${clp(p.colchon_falta)} · ${porcentaje(p.colchon_porcentaje)}` : 'Colchón completo'}
							</p>
						{:else}
							<p class="tenue chica">Sin meta de colchón. <a href="/ajustes#colchon">Define cuánto quieres tener guardado</a></p>
						{/if}
					</div>
				</section>
			{/if}

			{#if data.proximo}
				{@const c = data.proximo}
				<section class="tarjeta">
					<div class="tarjeta-cabecera">
						<h2>Próximo ciclo</h2>
						<a href="/mes?ciclo=proximo">Ver</a>
					</div>
					<p class="comprometido">Ya tienes comprometidos <strong class="num">{clp(c.total)}</strong> del próximo sueldo</p>
					{#if c.margen != null}
						<p class="tenue" class:negativo={c.margen < 0}>
							{c.margen >= 0 ? `Te quedan ${clp(c.margen)} libres` : `Te faltan ${clp(-c.margen)} para cubrirlo`} de {clp(c.ingreso_referencia)}
						</p>
					{/if}
					{#if data.detalleProximo.length}
						<details class="todos">
							<summary>Ver desglose ({data.detalleProximo.length})</summary>
							<ul class="pagos">
								{#each data.detalleProximo as x (x.clave)}
									<li>
										<span class="nombre">
											{x.nombre}
											{#if x.estimado && x.contado_sin_facturar != null}
												<small class="tenue">
													estimada: contado {clp(x.contado_sin_facturar)} + cuotas {clp((x.cuotas_tarjeta ?? 0) + (x.cuotas_nuevas ?? 0))}{x.saldo_vencido ? ` + vencido ${clp(x.saldo_vencido)}` : ''}
												</small>
											{/if}
										</span>
										<span class="num valor">{clp(x.monto)}</span>
									</li>
								{/each}
							</ul>
						</details>
					{/if}
				</section>
			{/if}
		</div>

		{#if avisos.length}
			<section class="tarjeta">
				<div class="tarjeta-cabecera"><h2>Avisos</h2></div>
				<ul class="avisos">
					{#each avisos as a (a.clave)}
						{@const acc = accionAviso(a)}
						<li class="prioridad-{a.prioridad}">
							<span class="icono-aviso"><Icono nombre="alerta" tam={18} /></span>
							<span class="cuerpo">
								<strong>{acc.titulo}</strong>
								{#if detalleAviso(a)}<span class="tenue">{detalleAviso(a)}</span>{/if}
								<span class="acciones">
									<a href={acc.href}>{acc.accion}</a>
									{#if montoAviso(a)}<span class="num tenue">{montoAviso(a)}</span>{/if}
								</span>
							</span>
							<button class="boton fantasma cerrar" type="button" aria-label="Descartar aviso" onclick={() => descartar(a.clave)}>
								<Icono nombre="cerrar" tam={16} />
							</button>
						</li>
					{/each}
				</ul>
			</section>
		{/if}
	{/if}
</div>

<style>
	.chica {
		font-size: 0.78rem;
	}

	.hoy {
		display: flex;
		flex-direction: column;
		gap: 6px;
		align-items: flex-start;
		background:
			radial-gradient(120% 140% at 100% 0%, var(--acento-suave), transparent 60%),
			var(--superficie);
	}

	.hoy.amarillo {
		background:
			radial-gradient(120% 140% at 100% 0%, var(--aviso-suave), transparent 60%),
			var(--superficie);
	}

	.hoy.rojo {
		background:
			radial-gradient(120% 140% at 100% 0%, var(--negativo-suave), transparent 60%),
			var(--superficie);
	}

	.hoy .etiqueta {
		display: flex;
		align-items: center;
		gap: 6px;
	}

	.luz {
		width: 10px;
		height: 10px;
		border-radius: 999px;
		background: var(--progreso-ok);
	}

	.amarillo .luz {
		background: var(--progreso-alerta);
	}

	.rojo .luz {
		background: var(--progreso-exceso);
	}

	.promedio {
		margin-top: 4px;
		font-size: 0.82rem;
		color: var(--texto-2);
		text-decoration: none;
	}

	.promedio strong {
		color: var(--texto);
	}

	.avance {
		margin-bottom: 8px;
		font-size: 0.95rem;
	}

	.avance strong {
		font-size: 1.15rem;
	}

	.lista-deberes {
		list-style: none;
		padding: 0;
		margin: 12px 0 0;
	}

	.lista-deberes li {
		display: flex;
		align-items: center;
		gap: 10px;
		padding: 8px 0;
		font-size: 0.86rem;
	}

	.lista-deberes li + li {
		border-top: 1px solid var(--borde);
	}

	.lista-deberes .cuando {
		flex: none;
		width: 46px;
		color: var(--texto-2);
		font-size: 0.8rem;
	}

	.lista-deberes .que {
		flex: 1;
		min-width: 0;
		display: flex;
		flex-direction: column;
	}

	.lista-deberes .nombre {
		font-weight: 600;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	.lista-deberes .estado {
		font-size: 0.75rem;
		color: var(--texto-3);
	}

	.lista-deberes li.vencido .estado,
	.lista-deberes li.vencido .valor {
		color: var(--negativo);
		font-weight: 650;
	}

	.lista-deberes li.vencido {
		background: var(--negativo-suave);
		border-radius: 10px;
		padding: 8px;
		margin: 2px -8px;
	}

	.ritmo {
		font-size: 0.88rem;
		font-weight: 600;
	}

	.topes {
		list-style: none;
		padding: 0;
		margin: 0;
		display: flex;
		flex-direction: column;
		gap: 12px;
	}

	.topes li {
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
		font-weight: 600;
	}

	.valor {
		font-weight: 650;
		white-space: nowrap;
	}

	.de {
		font-weight: 500;
		color: var(--texto-3);
		font-size: 0.8rem;
	}

	.pie-tope {
		display: flex;
		flex-wrap: wrap;
		justify-content: space-between;
		gap: 2px 10px;
		font-size: 0.78rem;
		color: var(--texto-2);
	}

	.aviso-texto {
		color: var(--aviso);
		font-weight: 600;
	}

	.todos {
		margin-top: 10px;
	}

	.todos summary {
		cursor: pointer;
		font-size: 0.85rem;
		font-weight: 600;
		color: var(--texto-2);
		padding: 4px 0 8px;
	}

	.sin-categoria {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 8px;
		margin-top: 12px;
		padding: 10px 12px;
		border-radius: 12px;
		background: var(--superficie-2);
		color: var(--texto);
		font-size: 0.88rem;
	}

	.meta {
		font-size: 0.95rem;
		margin-bottom: 8px;
	}

	.abono {
		margin-top: 8px;
		font-size: 0.9rem;
	}

	.sub {
		margin: 14px 0 6px;
		font-size: 0.85rem;
		font-weight: 650;
		color: var(--texto-2);
	}

	.pagos {
		list-style: none;
		padding: 0;
		margin: 0;
	}

	.pagos li {
		display: flex;
		align-items: center;
		gap: 8px;
		padding: 7px 0;
		border-bottom: 1px solid var(--borde);
		font-size: 0.86rem;
	}

	.pagos li:last-child {
		border-bottom: 0;
	}

	.pagos .nombre {
		flex: 1;
		min-width: 0;
		display: flex;
		flex-direction: column;
	}

	.pagos small {
		font-size: 0.72rem;
	}

	.colchon {
		display: flex;
		flex-direction: column;
		gap: 5px;
		margin-top: 14px;
		padding-top: 12px;
		border-top: 1px solid var(--borde);
	}

	.comprometido {
		font-size: 1.05rem;
		margin-bottom: 4px;
	}

	.comprometido strong {
		font-size: 1.3rem;
	}

	.avisos {
		list-style: none;
		padding: 0;
		margin: 0;
		display: flex;
		flex-direction: column;
		gap: 10px;
	}

	.avisos li {
		display: flex;
		align-items: flex-start;
		gap: 10px;
		padding: 12px;
		border-radius: 12px;
		background: var(--superficie-2);
	}

	.avisos li.prioridad-1 {
		background: var(--negativo-suave);
	}

	.avisos li.prioridad-1 .icono-aviso {
		color: var(--negativo);
	}

	.avisos li.prioridad-2 .icono-aviso {
		color: var(--aviso);
	}

	.icono-aviso {
		flex: none;
		margin-top: 1px;
		color: var(--texto-3);
	}

	.cuerpo {
		flex: 1;
		min-width: 0;
		display: flex;
		flex-direction: column;
		gap: 2px;
		font-size: 0.88rem;
	}

	.cuerpo .tenue {
		font-size: 0.8rem;
	}

	.acciones {
		display: flex;
		gap: 10px;
		align-items: baseline;
		margin-top: 2px;
		font-weight: 600;
	}

	.cerrar {
		min-height: 32px;
		padding: 0 8px;
	}
</style>
