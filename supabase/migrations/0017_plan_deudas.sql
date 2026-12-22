alter table finanzas.perfil
  add column colchon_objetivo bigint check (colchon_objetivo >= 0),
  add column colchon_actual bigint not null default 0 check (colchon_actual >= 0);

alter table finanzas.deuda_manual
  add constraint deuda_manual_id_usuario_key unique (deuda_manual_id, usuario_id);

create view finanzas.compra_en_cuotas with (security_invoker = true) as
with filas as (
  select
    m.usuario_id,
    m.banco,
    m.producto_nombre,
    m.comercio_clave,
    coalesce(abs(m.monto_total_compra), abs(m.monto) * m.cuotas_total)::bigint as monto_compra,
    m.fecha,
    m.fecha_imputacion,
    m.movimiento_id,
    m.comercio,
    m.categoria,
    m.estado,
    abs(m.monto)::bigint as cuota,
    m.cuota_actual,
    m.cuotas_total,
    m.cuotas_declaradas
  from finanzas.movimiento_categorizado m
  where m.producto_tipo = 'tarjeta' and m.monto < 0 and m.cuotas_total > 1 and m.comercio_clave is not null
),
instancias as (
  select
    f.*,
    row_number() over (
      partition by f.usuario_id, f.banco, f.producto_nombre, f.comercio_clave, f.monto_compra, f.cuotas_total,
        f.fecha, f.cuota_actual, f.fecha_imputacion
      order by f.movimiento_id
    ) as instancia
  from filas f
),
saltos as (
  select
    i.*,
    case when i.fecha - lag(i.fecha) over w > 3 then 1 else 0 end as salto
  from instancias i
  window w as (
    partition by i.usuario_id, i.banco, i.producto_nombre, i.comercio_clave, i.monto_compra, i.cuotas_total, i.instancia
    order by i.fecha, i.cuota_actual, i.movimiento_id
  )
),
grupos as (
  select
    s.*,
    sum(s.salto) over (
      partition by s.usuario_id, s.banco, s.producto_nombre, s.comercio_clave, s.monto_compra, s.cuotas_total, s.instancia
      order by s.fecha, s.cuota_actual, s.movimiento_id rows unbounded preceding
    ) as grupo
  from saltos s
),
rangos as (
  select
    g.*,
    min(g.fecha) over p as fecha_desde,
    max(g.fecha) over p as fecha_hasta,
    array_agg(g.movimiento_id) over p as movimientos
  from grupos g
  window p as (
    partition by g.usuario_id, g.banco, g.producto_nombre, g.comercio_clave, g.monto_compra, g.cuotas_total, g.instancia, g.grupo
    order by g.fecha_imputacion, g.movimiento_id
    rows between unbounded preceding and unbounded following
  )
),
ultima as (
  select distinct on (r.usuario_id, r.banco, r.producto_nombre, r.comercio_clave, r.monto_compra, r.cuotas_total, r.instancia, r.grupo)
    r.*,
    r.cuotas_total - r.cuota_actual + case when r.estado in ('no_facturado', 'pendiente') then 1 else 0 end as restantes
  from rangos r
  order by r.usuario_id, r.banco, r.producto_nombre, r.comercio_clave, r.monto_compra, r.cuotas_total, r.instancia, r.grupo,
    r.cuota_actual desc, (r.estado = 'facturado') desc, r.fecha_imputacion desc, r.movimiento_id
)
select
  u.usuario_id,
  u.banco,
  u.producto_nombre,
  u.comercio_clave,
  u.comercio,
  u.categoria,
  u.monto_compra,
  u.fecha_desde,
  u.fecha_hasta,
  u.movimiento_id,
  u.estado,
  u.fecha_imputacion as ultima_imputacion,
  u.cuota,
  u.cuota_actual,
  u.cuotas_total,
  u.cuotas_declaradas is not null as declarada,
  greatest(u.restantes, 0)::int as cuotas_restantes,
  case
    when u.cuotas_declaradas is not null then round(u.monto_compra::numeric * greatest(u.restantes, 0) / u.cuotas_total)
    else u.cuota * greatest(u.restantes, 0)
  end::bigint as saldo,
  u.instancia::int as instancia,
  u.movimientos
from ultima u;

create table finanzas.plan_deuda (
  plan_deuda_id uuid primary key default gen_random_uuid(),
  usuario_id uuid not null default finanzas.mi_usuario_id() references finanzas.usuario (usuario_id) on delete cascade,
  orden int not null default 0,
  origen text not null check (origen in ('producto', 'compra', 'manual')),
  nombre text check (char_length(nombre) between 1 and 80),
  banco text check (char_length(banco) between 1 and 40),
  producto_tipo text check (producto_tipo in ('tarjeta', 'linea', 'consumo', 'hipotecario')),
  producto_nombre text check (char_length(producto_nombre) between 1 and 120),
  comercio_clave text check (char_length(comercio_clave) between 1 and 120),
  monto_compra bigint check (monto_compra > 0),
  cuotas_total int check (cuotas_total > 1),
  instancia int check (instancia >= 1),
  fecha date,
  deuda_manual_id uuid,
  saldo_inicial bigint not null check (saldo_inicial >= 0),
  agregado timestamptz not null default now(),
  actualizado timestamptz not null default now(),
  foreign key (deuda_manual_id, usuario_id) references finanzas.deuda_manual (deuda_manual_id, usuario_id) on delete cascade,
  check (case origen
    when 'producto' then banco is not null and producto_tipo is not null and producto_nombre is not null
      and comercio_clave is null and monto_compra is null and cuotas_total is null and instancia is null
      and fecha is null and deuda_manual_id is null
    when 'compra' then banco is not null and producto_nombre is not null and comercio_clave is not null
      and monto_compra is not null and cuotas_total is not null and instancia is not null and fecha is not null
      and producto_tipo is null and deuda_manual_id is null
    else deuda_manual_id is not null and banco is null and producto_tipo is null and producto_nombre is null
      and comercio_clave is null and monto_compra is null and cuotas_total is null and instancia is null and fecha is null
  end)
);

create index plan_deuda_usuario_idx on finanzas.plan_deuda (usuario_id, orden);
create unique index plan_deuda_producto_unico on finanzas.plan_deuda (usuario_id, banco, producto_tipo, producto_nombre)
  where origen = 'producto';
create unique index plan_deuda_compra_unico
  on finanzas.plan_deuda (usuario_id, banco, producto_nombre, comercio_clave, monto_compra, cuotas_total, instancia, fecha)
  where origen = 'compra';
create unique index plan_deuda_manual_unico on finanzas.plan_deuda (usuario_id, deuda_manual_id)
  where origen = 'manual';

create trigger plan_deuda_actualizado before update on finanzas.plan_deuda
  for each row execute function finanzas.tocar_actualizado();

alter table finanzas.plan_deuda enable row level security;

create policy plan_deuda_lectura_hogar on finanzas.plan_deuda
  for select to authenticated using (
    usuario_id = (select finanzas.mi_usuario_id())
    or case
      when origen = 'manual' then usuario_id = any ((select finanzas.usuarios_hogar())::uuid[])
      else finanzas.producto_visible(usuario_id, banco, producto_nombre)
    end
  );
create policy plan_deuda_alta_dueno on finanzas.plan_deuda
  for insert to authenticated with check (usuario_id = (select finanzas.mi_usuario_id()));
create policy plan_deuda_cambio_dueno on finanzas.plan_deuda
  for update to authenticated
  using (usuario_id = (select finanzas.mi_usuario_id()))
  with check (usuario_id = (select finanzas.mi_usuario_id()));
create policy plan_deuda_baja_dueno on finanzas.plan_deuda
  for delete to authenticated using (usuario_id = (select finanzas.mi_usuario_id()));

create view finanzas.plan_deuda_estado with (security_invoker = true) as
with items as (
  select
    p.*,
    x.nombre_fuente,
    x.saldo,
    x.cuota_mensual,
    x.cuotas_restantes,
    x.tasa_mensual
  from finanzas.plan_deuda p
  left join lateral (
    select
      d.nombre as nombre_fuente,
      d.saldo_deuda_clp as saldo,
      case when d.tipo = 'tarjeta' then round(d.pago_minimo) when d.moneda = 'CLP' then round(d.valor_cuota) end::bigint as cuota_mensual,
      case when d.cuotas_total is not null then greatest(d.cuotas_total - coalesce(d.cuotas_pagadas, 0), 0) end as cuotas_restantes,
      d.tasa_mensual::numeric as tasa_mensual
    from finanzas.deuda_producto d
    where p.origen = 'producto'
      and d.usuario_id = p.usuario_id and d.banco = p.banco and d.tipo = p.producto_tipo and d.nombre = p.producto_nombre
    union all
    select * from (
      select coalesce(c.comercio, c.comercio_clave), c.saldo, c.cuota, c.cuotas_restantes, null::numeric
      from finanzas.compra_en_cuotas c
      where p.origen = 'compra'
        and c.usuario_id = p.usuario_id and c.banco = p.banco and c.producto_nombre = p.producto_nombre
        and c.comercio_clave = p.comercio_clave and c.monto_compra = p.monto_compra
        and p.fecha between c.fecha_desde - 3 and c.fecha_hasta + 3
      order by (c.cuotas_total = p.cuotas_total) desc, (c.instancia = p.instancia) desc,
        abs(c.fecha_hasta - p.fecha), c.movimiento_id
      limit 1
    ) c
    union all
    select m.nombre, m.saldo, coalesce(m.cuota_fija, m.cuota_minima), m.cuotas_restantes, m.tasa_mensual::numeric
    from finanzas.deuda_manual m
    where p.origen = 'manual' and m.deuda_manual_id = p.deuda_manual_id and m.usuario_id = p.usuario_id
  ) x on true
),
meta as (
  select distinct on (i.usuario_id) i.usuario_id, i.plan_deuda_id
  from items i
  where i.saldo > 0
  order by i.usuario_id, i.orden, i.agregado, i.plan_deuda_id
)
select
  i.usuario_id,
  i.plan_deuda_id,
  row_number() over (partition by i.usuario_id order by i.orden, i.agregado, i.plan_deuda_id)::int as posicion,
  i.orden,
  i.origen,
  coalesce(i.nombre, i.nombre_fuente, i.producto_nombre) as nombre,
  i.banco,
  i.producto_tipo,
  i.producto_nombre,
  i.comercio_clave,
  i.monto_compra,
  i.fecha,
  i.deuda_manual_id,
  i.saldo_inicial,
  i.saldo,
  case when i.saldo is not null then greatest(i.saldo_inicial - i.saldo, 0) end::bigint as pagado,
  case
    when i.saldo is null then null
    when i.saldo_inicial = 0 then case when i.saldo = 0 then 100.0 else 0.0 end
    else least(greatest(round(100.0 * (i.saldo_inicial - i.saldo) / i.saldo_inicial, 1), 0), 100)
  end as avance_porcentaje,
  i.cuota_mensual,
  i.cuotas_restantes,
  i.tasa_mensual,
  case
    when i.saldo is null then 'no_encontrada'
    when m.plan_deuda_id is not null then 'meta'
    when i.saldo <= 0 then 'saldada'
    else 'en_cola'
  end as estado,
  i.agregado,
  i.cuotas_total,
  i.instancia
from items i
left join meta m on m.plan_deuda_id = i.plan_deuda_id;

create view finanzas.plan_deuda_resumen with (security_invoker = true) as
with ref as (
  select finanzas.titular_de_mi_hogar() as usuario_id
),
plan as (
  select pe.* from finanzas.plan_deuda_estado pe join ref r on r.usuario_id = pe.usuario_id
),
pagos as (
  select p.usuario_id, sum(p.comprometido) as monto
  from finanzas.pagos_ciclo p
  where p.en_curso
  group by p.usuario_id
),
topes as (
  select
    t.usuario_id,
    round(sum(t.monto * case t.periodo when 'dia' then 365.0 / 12 when 'semana' then 52.0 / 12 when 'mes' then 1 else 1.0 / 12 end)) as monto
  from finanzas.tope_gasto t
  where t.activo
  group by t.usuario_id
),
base as (
  select
    u.usuario_id,
    r.ingreso_referencia,
    coalesce(pg.monto, 0)::bigint as pagos_ciclo,
    coalesce(tp.monto, 0)::bigint as topes_mes,
    pf.colchon_objetivo,
    coalesce(pf.colchon_actual, 0) as colchon_actual
  from ref rf
  join finanzas.usuario u on u.usuario_id = rf.usuario_id
  left join finanzas.ingreso_referencia r on r.usuario_id = u.usuario_id
  left join finanzas.perfil pf on pf.usuario_id = u.usuario_id
  left join pagos pg on pg.usuario_id = u.usuario_id
  left join topes tp on tp.usuario_id = u.usuario_id
)
select
  b.usuario_id,
  m.plan_deuda_id as meta_id,
  m.nombre as meta_nombre,
  m.origen as meta_origen,
  m.saldo as meta_saldo,
  m.saldo_inicial as meta_saldo_inicial,
  m.pagado as meta_pagado,
  m.avance_porcentaje as meta_avance_porcentaje,
  m.cuota_mensual as meta_cuota_mensual,
  coalesce(t.deudas, 0)::int as deudas,
  coalesce(t.saldadas, 0)::int as deudas_saldadas,
  coalesce(t.saldo, 0)::bigint as saldo_plan,
  coalesce(t.saldo_inicial, 0)::bigint as saldo_inicial_plan,
  case when t.saldo_inicial > 0 then least(greatest(round(100.0 * (t.saldo_inicial - t.saldo) / t.saldo_inicial, 1), 0), 100) end
    as avance_plan_porcentaje,
  b.ingreso_referencia,
  b.pagos_ciclo,
  b.topes_mes,
  (b.ingreso_referencia - b.pagos_ciclo - b.topes_mes)::bigint as sobrante,
  greatest(b.ingreso_referencia - b.pagos_ciclo - b.topes_mes, 0)::bigint as sobrante_sugerido,
  case when m.saldo is not null then least(greatest(b.ingreso_referencia - b.pagos_ciclo - b.topes_mes, 0), m.saldo) end::bigint
    as abono_sugerido,
  b.colchon_objetivo,
  b.colchon_actual,
  case when b.colchon_objetivo is not null then greatest(b.colchon_objetivo - b.colchon_actual, 0) end::bigint as colchon_falta,
  case when b.colchon_objetivo > 0 then least(round(100.0 * b.colchon_actual / b.colchon_objetivo, 1), 100) end as colchon_porcentaje
from base b
left join plan m on m.usuario_id = b.usuario_id and m.estado = 'meta'
left join lateral (
  select
    count(*) as deudas,
    count(*) filter (where pl.estado = 'saldada') as saldadas,
    sum(pl.saldo) filter (where pl.saldo is not null) as saldo,
    sum(pl.saldo_inicial) filter (where pl.saldo is not null) as saldo_inicial
  from plan pl
  where pl.usuario_id = b.usuario_id
) t on true;

create function finanzas.agregar_deuda_plan(p_origen text, p_referencia text, p_nombre text default null)
returns uuid
language plpgsql
volatile
security invoker
set search_path = ''
as $$
declare
  v_yo uuid := finanzas.mi_usuario_id();
  v_id uuid;
  v_orden int;
  v_banco text;
  v_tipo text;
  v_nombre text;
  v_saldo bigint;
  v_manual uuid;
  v_compra record;
begin
  if v_yo is null then
    raise exception 'usuario sin datos vinculados';
  end if;
  if p_referencia is null or btrim(p_referencia) = '' then
    raise exception 'falta la deuda a agregar';
  end if;
  select coalesce(max(p.orden), 0) + 1 into v_orden from finanzas.plan_deuda p where p.usuario_id = v_yo;

  if p_origen = 'producto' then
    v_banco := split_part(p_referencia, ':', 1);
    v_tipo := split_part(p_referencia, ':', 2);
    v_nombre := substr(p_referencia, char_length(v_banco) + char_length(v_tipo) + 3);
    select d.saldo_deuda_clp into v_saldo
    from finanzas.deuda_producto d
    where d.usuario_id = v_yo and d.banco = v_banco and d.tipo = v_tipo and d.nombre = v_nombre;
    if not found then
      raise exception 'deuda no encontrada';
    end if;
    if exists (
      select 1 from finanzas.plan_deuda p
      where p.usuario_id = v_yo and p.origen = 'producto' and p.banco = v_banco and p.producto_tipo = v_tipo and p.producto_nombre = v_nombre
    ) then
      raise exception 'esa deuda ya está en el plan';
    end if;
    insert into finanzas.plan_deuda (usuario_id, orden, origen, nombre, banco, producto_tipo, producto_nombre, saldo_inicial)
    values (v_yo, v_orden, 'producto', nullif(btrim(p_nombre), ''), v_banco, v_tipo, v_nombre, greatest(coalesce(v_saldo, 0), 0))
    returning plan_deuda_id into v_id;

  elsif p_origen = 'compra' then
    select c.banco, c.producto_nombre, c.comercio_clave, c.monto_compra, c.cuotas_total, c.instancia,
      c.fecha_desde, c.fecha_hasta, c.saldo
    into v_compra
    from finanzas.compra_en_cuotas c
    where c.usuario_id = v_yo and p_referencia = any (c.movimientos);
    if not found then
      raise exception 'compra en cuotas no encontrada';
    end if;
    if exists (
      select 1 from finanzas.plan_deuda p
      where p.usuario_id = v_yo and p.origen = 'compra' and p.banco = v_compra.banco
        and p.producto_nombre = v_compra.producto_nombre and p.comercio_clave = v_compra.comercio_clave
        and p.monto_compra = v_compra.monto_compra and p.cuotas_total = v_compra.cuotas_total
        and p.instancia = v_compra.instancia
        and p.fecha between v_compra.fecha_desde - 3 and v_compra.fecha_hasta + 3
    ) then
      raise exception 'esa compra ya está en el plan';
    end if;
    insert into finanzas.plan_deuda (
      usuario_id, orden, origen, nombre, banco, producto_nombre, comercio_clave, monto_compra, cuotas_total, instancia, fecha, saldo_inicial
    )
    values (
      v_yo, v_orden, 'compra', nullif(btrim(p_nombre), ''), v_compra.banco, v_compra.producto_nombre, v_compra.comercio_clave,
      v_compra.monto_compra, v_compra.cuotas_total, v_compra.instancia, v_compra.fecha_hasta, greatest(coalesce(v_compra.saldo, 0), 0)
    )
    returning plan_deuda_id into v_id;

  elsif p_origen = 'manual' then
    if p_referencia !~ '^[0-9a-fA-F-]{36}$' then
      raise exception 'deuda no encontrada';
    end if;
    v_manual := p_referencia::uuid;
    select d.saldo into v_saldo
    from finanzas.deuda_manual d
    where d.usuario_id = v_yo and d.deuda_manual_id = v_manual;
    if not found then
      raise exception 'deuda no encontrada';
    end if;
    if exists (select 1 from finanzas.plan_deuda p where p.usuario_id = v_yo and p.origen = 'manual' and p.deuda_manual_id = v_manual) then
      raise exception 'esa deuda ya está en el plan';
    end if;
    insert into finanzas.plan_deuda (usuario_id, orden, origen, nombre, deuda_manual_id, saldo_inicial)
    values (v_yo, v_orden, 'manual', nullif(btrim(p_nombre), ''), v_manual, v_saldo)
    returning plan_deuda_id into v_id;

  else
    raise exception 'origen inválido: usa producto, compra o manual';
  end if;
  return v_id;
end;
$$;

create function finanzas.ordenar_plan_deuda(p_ids uuid[])
returns void
language plpgsql
volatile
security invoker
set search_path = ''
as $$
declare
  v_yo uuid := finanzas.mi_usuario_id();
begin
  if v_yo is null then
    raise exception 'usuario sin datos vinculados';
  end if;
  if exists (
    select 1 from unnest(p_ids) i(id)
    where not exists (select 1 from finanzas.plan_deuda p where p.plan_deuda_id = i.id and p.usuario_id = v_yo)
  ) then
    raise exception 'deuda del plan no encontrada';
  end if;
  with nuevo as (
    select p.plan_deuda_id, row_number() over (order by x.pos nulls last, p.orden, p.agregado, p.plan_deuda_id) as pos
    from finanzas.plan_deuda p
    left join lateral (
      select min(o.pos) as pos from unnest(p_ids) with ordinality o(id, pos) where o.id = p.plan_deuda_id
    ) x on true
    where p.usuario_id = v_yo
  )
  update finanzas.plan_deuda p
  set orden = n.pos
  from nuevo n
  where p.plan_deuda_id = n.plan_deuda_id and p.orden is distinct from n.pos::int;
end;
$$;

create view finanzas.aviso with (security_invoker = true) as
select
  r.usuario_id,
  'pago_con_linea'::text as tipo,
  1 as prioridad,
  'pago_con_linea:' || r.ciclo as clave,
  null::text as nombre,
  r.monto_financiado_linea::bigint as monto,
  null::int as cantidad,
  r.ciclo_fin as fecha
from finanzas.caja_resumen r
join finanzas.ciclo_actual() k on k.ciclo = r.ciclo
where r.financiado_con_linea
union all
select
  p.usuario_id,
  'pago_minimo',
  1,
  'pago_minimo:' || p.clave || ':' || p.ciclo,
  p.nombre,
  greatest(p.monto - greatest(p.pagado_banco, coalesce(p.pagado_manual, 0)), 0)::bigint,
  null::int,
  p.fecha
from finanzas.pagos_ciclo p
where p.origen = 'tarjeta' and not p.estimado and p.estado = 'minimo'
union all
select
  t.usuario_id,
  'tope_excedido',
  2,
  'tope_excedido:' || t.tope_id || ':' || t.inicio,
  t.nombre,
  (t.gastado - t.monto)::bigint,
  t.cantidad,
  t.fin
from finanzas.estado_tope_gasto t
where t.estado = 'excedido'
union all
select
  m.usuario_id,
  'cuotas_por_declarar',
  2,
  'cuotas_por_declarar:' || (array_agg(m.movimiento_id order by m.fecha desc, m.movimiento_id desc))[1],
  null::text,
  sum(-m.monto)::bigint,
  count(*)::int,
  max(m.fecha)
from finanzas.movimiento_categorizado m
where m.cuotas_por_declarar
group by m.usuario_id
union all
select
  c.usuario_id,
  'sin_categoria',
  3,
  'sin_categoria:' || c.mes,
  null::text,
  c.monto::bigint,
  c.cantidad::int,
  c.mes
from finanzas.categorizacion_pendiente c
where c.mes = date_trunc('month', finanzas.hoy_chile())::date and c.cantidad > 0;

revoke all on finanzas.plan_deuda, finanzas.compra_en_cuotas, finanzas.plan_deuda_estado, finanzas.plan_deuda_resumen, finanzas.aviso
  from public, anon;
revoke all on function finanzas.agregar_deuda_plan(text, text, text), finanzas.ordenar_plan_deuda(uuid[]) from public, anon;
grant select, insert, update, delete on finanzas.plan_deuda to authenticated;
grant select on finanzas.compra_en_cuotas, finanzas.plan_deuda_estado, finanzas.plan_deuda_resumen, finanzas.aviso to authenticated;
grant execute on function finanzas.agregar_deuda_plan(text, text, text), finanzas.ordenar_plan_deuda(uuid[]) to authenticated;
grant all on finanzas.plan_deuda, finanzas.compra_en_cuotas, finanzas.plan_deuda_estado, finanzas.plan_deuda_resumen, finanzas.aviso
  to service_role;
grant execute on function finanzas.agregar_deuda_plan(text, text, text), finanzas.ordenar_plan_deuda(uuid[]) to service_role;
