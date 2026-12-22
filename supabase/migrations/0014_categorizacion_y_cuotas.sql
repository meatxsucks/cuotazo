create function finanzas.comercio_clave(p_comercio text, p_glosa text)
returns text
language sql
immutable
set search_path = ''
as $$
  select nullif(
    regexp_replace(
      regexp_replace(
        btrim(regexp_replace(regexp_replace(
          regexp_replace(
            translate(
              upper(coalesce(nullif(btrim(p_comercio), ''), p_glosa) collate "C"),
              'áàâäéèêëíìîïóòôöúùûüñçÁÀÂÄÉÈÊËÍÌÎÏÓÒÔÖÚÙÛÜÑÇ',
              'AAAAEEEEIIIIOOOOUUUUNCAAAAEEEEIIIIOOOOUUUUNC'
            ),
            '[^A-Z0-9]+', ' ', 'g'),
          '(^| )[0-9]+(?= |$)', ' ', 'g'), '\s+', ' ', 'g')),
        ' (CUOTA COMERCIO|N CUOTAS PRECIO CONTADO|COMPRAS? (NORMAL|NACIONAL POR INTERNET|INT EN MONEDA NACIONAL|INTERNACIONAL|DE BENCINA|P A T))$', ''),
      '^(COMPRA (EN )?CUOTAS( SIN INTERES)?|CUOTAS( SIN INTERES)?|COMPRA|MP|MERPAGO|DLOCAL) ', ''),
    '')
$$;

create function finanzas.flujo_de_categoria(p_categoria text, p_flujo text, p_monto bigint, p_producto_tipo text)
returns text
language sql
immutable
set search_path = ''
as $$
  select case
    when p_categoria = 'transferencia_interna' then 'transferencia_interna'
    when p_categoria in ('pago_tarjeta_credito', 'pago_credito') then
      case when p_monto < 0 and p_producto_tipo <> 'tarjeta' then 'pago_deuda' else 'transferencia_interna' end
    when p_categoria in ('ingresos_sueldo', 'ingresos_otros') then 'ingreso'
    when p_categoria = 'intereses_comisiones_impuestos' and p_flujo = 'interes_comision' then 'interes_comision'
    else 'gasto'
  end
$$;

alter table finanzas.movimiento
  add column comercio_clave text generated always as (finanzas.comercio_clave(comercio, glosa)) stored;

create index if not exists movimiento_usuario_imputacion_idx on finanzas.movimiento (usuario_id, fecha_imputacion);

alter function finanzas.ciclo_actual() rows 1;

create table finanzas.categoria_movimiento (
  usuario_id uuid not null default finanzas.mi_usuario_id() references finanzas.usuario (usuario_id) on delete cascade,
  movimiento_id text not null check (char_length(movimiento_id) between 1 and 200),
  categoria finanzas.categoria not null,
  banco text not null,
  producto_nombre text not null,
  fecha date not null,
  comercio_clave text check (char_length(comercio_clave) <= 120),
  monto bigint not null,
  actualizado timestamptz not null default now(),
  primary key (usuario_id, movimiento_id)
);

create index categoria_movimiento_comercio_idx on finanzas.categoria_movimiento (usuario_id, comercio_clave, fecha);

create table finanzas.categoria_comercio (
  usuario_id uuid not null default finanzas.mi_usuario_id() references finanzas.usuario (usuario_id) on delete cascade,
  comercio_clave text not null check (char_length(comercio_clave) between 1 and 120),
  categoria finanzas.categoria not null,
  actualizado timestamptz not null default now(),
  primary key (usuario_id, comercio_clave)
);

create table finanzas.cuota_declarada (
  usuario_id uuid not null default finanzas.mi_usuario_id() references finanzas.usuario (usuario_id) on delete cascade,
  movimiento_id text not null check (char_length(movimiento_id) between 1 and 200),
  cuotas int not null check (cuotas between 1 and 60),
  banco text not null,
  producto_nombre text not null,
  fecha date not null,
  comercio_clave text check (char_length(comercio_clave) <= 120),
  monto bigint not null check (monto < 0),
  actualizado timestamptz not null default now(),
  primary key (usuario_id, movimiento_id)
);

create index cuota_declarada_comercio_idx on finanzas.cuota_declarada (usuario_id, comercio_clave, fecha);

create trigger categoria_movimiento_actualizado before update on finanzas.categoria_movimiento
  for each row execute function finanzas.tocar_actualizado();
create trigger categoria_comercio_actualizado before update on finanzas.categoria_comercio
  for each row execute function finanzas.tocar_actualizado();
create trigger cuota_declarada_actualizado before update on finanzas.cuota_declarada
  for each row execute function finanzas.tocar_actualizado();

alter table finanzas.categoria_movimiento enable row level security;
alter table finanzas.categoria_comercio enable row level security;
alter table finanzas.cuota_declarada enable row level security;

create policy categoria_movimiento_lectura_hogar on finanzas.categoria_movimiento
  for select to authenticated
  using (usuario_id = (select finanzas.mi_usuario_id()) or finanzas.producto_visible(usuario_id, banco, producto_nombre));
create policy categoria_movimiento_alta_dueno on finanzas.categoria_movimiento
  for insert to authenticated with check (usuario_id = (select finanzas.mi_usuario_id()));
create policy categoria_movimiento_cambio_dueno on finanzas.categoria_movimiento
  for update to authenticated
  using (usuario_id = (select finanzas.mi_usuario_id()))
  with check (usuario_id = (select finanzas.mi_usuario_id()));
create policy categoria_movimiento_baja_dueno on finanzas.categoria_movimiento
  for delete to authenticated using (usuario_id = (select finanzas.mi_usuario_id()));

create policy categoria_comercio_lectura_hogar on finanzas.categoria_comercio
  for select to authenticated
  using (usuario_id = (select finanzas.mi_usuario_id()) or finanzas.agregado_visible(usuario_id));
create policy categoria_comercio_alta_dueno on finanzas.categoria_comercio
  for insert to authenticated with check (usuario_id = (select finanzas.mi_usuario_id()));
create policy categoria_comercio_cambio_dueno on finanzas.categoria_comercio
  for update to authenticated
  using (usuario_id = (select finanzas.mi_usuario_id()))
  with check (usuario_id = (select finanzas.mi_usuario_id()));
create policy categoria_comercio_baja_dueno on finanzas.categoria_comercio
  for delete to authenticated using (usuario_id = (select finanzas.mi_usuario_id()));

create policy cuota_declarada_lectura_hogar on finanzas.cuota_declarada
  for select to authenticated
  using (usuario_id = (select finanzas.mi_usuario_id()) or finanzas.producto_visible(usuario_id, banco, producto_nombre));
create policy cuota_declarada_alta_dueno on finanzas.cuota_declarada
  for insert to authenticated with check (usuario_id = (select finanzas.mi_usuario_id()));
create policy cuota_declarada_cambio_dueno on finanzas.cuota_declarada
  for update to authenticated
  using (usuario_id = (select finanzas.mi_usuario_id()))
  with check (usuario_id = (select finanzas.mi_usuario_id()));
create policy cuota_declarada_baja_dueno on finanzas.cuota_declarada
  for delete to authenticated using (usuario_id = (select finanzas.mi_usuario_id()));

create view finanzas.movimiento_categorizado with (security_invoker = true) as
select
  b.usuario_id,
  b.movimiento_id,
  b.fecha,
  b.fecha_imputacion,
  b.banco,
  b.producto_tipo,
  b.producto_nombre,
  b.glosa,
  b.comercio,
  coalesce(ce.categoria, cr.categoria, rc.categoria, b.categoria)::finanzas.categoria as categoria,
  case
    when coalesce(ce.categoria, cr.categoria, rc.categoria) is null or coalesce(ce.categoria, cr.categoria, rc.categoria) = b.categoria
      then b.tipo_flujo
    else finanzas.flujo_de_categoria(coalesce(ce.categoria, cr.categoria, rc.categoria), b.tipo_flujo, b.monto, b.producto_tipo)
  end as tipo_flujo,
  case when q.cuotas > 1 then round(b.monto::numeric / q.cuotas)::bigint else b.monto end as monto,
  case when q.cuotas > 1 then -b.monto else b.monto_total_compra end as monto_total_compra,
  case when q.cuotas > 1 then 1 else b.cuota_actual end as cuota_actual,
  case when q.cuotas > 1 then q.cuotas else b.cuotas_total end as cuotas_total,
  b.estado,
  b.comercio_clave,
  b.categoria as categoria_banco,
  b.tipo_flujo as tipo_flujo_banco,
  case
    when ce.categoria is not null or cr.categoria is not null then 'movimiento'
    when rc.categoria is not null then 'comercio'
    else 'banco'
  end as origen_categoria,
  b.monto as monto_banco,
  q.cuotas as cuotas_declaradas,
  (q.cuotas is null and k.elegible and b.glosa ~* '\mCUOTAS?\M') as cuotas_por_declarar
from finanzas.movimiento b
cross join lateral (
  select (
    b.producto_tipo = 'tarjeta'
    and b.tipo_flujo = 'gasto'
    and b.monto < 0
    and coalesce(b.cuotas_total, 1) <= 1
    and b.estado in ('no_facturado', 'pendiente')
  ) as elegible
) k
left join finanzas.categoria_movimiento ce
  on ce.usuario_id = b.usuario_id and ce.movimiento_id = b.movimiento_id
left join (
  select distinct on (a.usuario_id, a.destino) a.usuario_id, a.destino, a.categoria
  from (
    select distinct on (h.usuario_id, h.movimiento_id)
      h.usuario_id, h.movimiento_id as origen, c.movimiento_id as destino, h.categoria, h.actualizado,
      abs(c.fecha - h.fecha) as distancia
    from finanzas.categoria_movimiento h
    join finanzas.movimiento c
      on c.usuario_id = h.usuario_id
     and c.banco = h.banco
     and c.producto_nombre = h.producto_nombre
     and c.fecha between h.fecha - 3 and h.fecha + 3
     and (c.monto = h.monto or abs(c.monto_total_compra) = abs(h.monto))
    where c.comercio_clave = h.comercio_clave
      and not exists (
        select 1 from finanzas.movimiento x where x.usuario_id = h.usuario_id and x.movimiento_id = h.movimiento_id
      )
      and not exists (
        select 1 from finanzas.categoria_movimiento e where e.usuario_id = c.usuario_id and e.movimiento_id = c.movimiento_id
      )
    order by h.usuario_id, h.movimiento_id, abs(c.fecha - h.fecha), c.movimiento_id
  ) a
  order by a.usuario_id, a.destino, a.distancia, a.actualizado desc, a.origen
) cr on ce.movimiento_id is null and cr.usuario_id = b.usuario_id and cr.destino = b.movimiento_id
left join finanzas.categoria_comercio rc
  on rc.usuario_id = b.usuario_id
 and rc.comercio_clave = b.comercio_clave
 and case
   when rc.categoria in ('ingresos_sueldo', 'ingresos_otros') then b.tipo_flujo = 'ingreso' and b.monto > 0
   else b.tipo_flujo = 'gasto'
 end
left join finanzas.cuota_declarada qe
  on qe.usuario_id = b.usuario_id and qe.movimiento_id = b.movimiento_id
left join (
  select distinct on (a.usuario_id, a.destino) a.usuario_id, a.destino, a.cuotas
  from (
    select distinct on (d.usuario_id, d.movimiento_id)
      d.usuario_id, d.movimiento_id as origen, c.movimiento_id as destino, d.cuotas, d.actualizado,
      abs(c.fecha - d.fecha) as distancia
    from finanzas.cuota_declarada d
    join finanzas.movimiento c
      on c.usuario_id = d.usuario_id
     and c.banco = d.banco
     and c.producto_nombre = d.producto_nombre
     and c.fecha between d.fecha - 3 and d.fecha + 3
     and c.monto = d.monto
    where c.producto_tipo = 'tarjeta'
      and c.tipo_flujo = 'gasto'
      and coalesce(c.cuotas_total, 1) <= 1
      and c.estado in ('no_facturado', 'pendiente')
      and c.comercio_clave = d.comercio_clave
      and not exists (
        select 1 from finanzas.movimiento x where x.usuario_id = d.usuario_id and x.movimiento_id = d.movimiento_id
      )
      and not exists (
        select 1 from finanzas.cuota_declarada e where e.usuario_id = c.usuario_id and e.movimiento_id = c.movimiento_id
      )
    order by d.usuario_id, d.movimiento_id, abs(c.fecha - d.fecha), c.movimiento_id
  ) a
  order by a.usuario_id, a.destino, a.distancia, a.actualizado desc, a.origen
) qr on qe.movimiento_id is null and qr.usuario_id = b.usuario_id and qr.destino = b.movimiento_id
cross join lateral (
  select case when k.elegible then coalesce(qe.cuotas, qr.cuotas) end as cuotas
) q;

create view finanzas.gasto_diario_categorizado with (security_invoker = true) as
select
  m.usuario_id,
  m.fecha_imputacion as fecha,
  m.categoria,
  (-sum(m.monto))::bigint as monto_gasto,
  count(*)::int as cantidad
from finanzas.movimiento_categorizado m
where m.tipo_flujo in ('gasto', 'interes_comision')
group by m.usuario_id, m.fecha_imputacion, m.categoria;

create view finanzas.categoria_sugerida with (security_invoker = true) as
with movimientos as materialized (
  select m.usuario_id, m.movimiento_id, m.comercio_clave, m.categoria, m.tipo_flujo
  from finanzas.movimiento_categorizado m
  where m.comercio_clave is not null and m.tipo_flujo = 'gasto'
),
manuales as (
  select o.usuario_id, o.comercio_clave, o.categoria, count(*)::int as veces, max(o.actualizado) as ultima
  from finanzas.categoria_movimiento o
  where o.comercio_clave is not null and o.categoria <> 'sin_categoria'
  group by o.usuario_id, o.comercio_clave, o.categoria
),
frecuentes as (
  select m.usuario_id, m.comercio_clave, m.categoria, count(*)::int as veces
  from movimientos m
  where m.categoria <> 'sin_categoria'
  group by m.usuario_id, m.comercio_clave, m.categoria
),
candidatas as (
  select p.usuario_id, p.movimiento_id, p.comercio_clave, mn.categoria, 'movimiento'::text as fuente, mn.veces, 1 as orden, mn.ultima
  from movimientos p
  join manuales mn on mn.usuario_id = p.usuario_id and mn.comercio_clave = p.comercio_clave
  where p.categoria = 'sin_categoria'
  union all
  select p.usuario_id, p.movimiento_id, p.comercio_clave, f.categoria, 'frecuente', f.veces, 2, null
  from movimientos p
  join frecuentes f on f.usuario_id = p.usuario_id and f.comercio_clave = p.comercio_clave
  where p.categoria = 'sin_categoria'
)
select distinct on (c.usuario_id, c.movimiento_id)
  c.usuario_id,
  c.movimiento_id,
  c.comercio_clave,
  c.categoria,
  c.fuente,
  c.veces
from candidatas c
order by c.usuario_id, c.movimiento_id, c.orden, c.ultima desc nulls last, c.veces desc, c.categoria;

create view finanzas.categorizacion_pendiente with (security_invoker = true) as
with pendientes as materialized (
  select m.usuario_id, m.movimiento_id, date_trunc('month', m.fecha_imputacion)::date as mes, -m.monto as monto,
    m.categoria = 'sin_categoria' as sin_categoria, m.cuotas_por_declarar
  from finanzas.movimiento_categorizado m
  where m.tipo_flujo = 'gasto' and (m.categoria = 'sin_categoria' or m.cuotas_por_declarar)
)
select
  p.usuario_id,
  p.mes,
  count(*) filter (where p.sin_categoria)::int as cantidad,
  coalesce(sum(p.monto) filter (where p.sin_categoria), 0)::bigint as monto,
  count(s.movimiento_id) filter (where p.sin_categoria)::int as con_sugerencia,
  count(*) filter (where p.cuotas_por_declarar)::int as cuotas_por_declarar,
  coalesce(sum(p.monto) filter (where p.cuotas_por_declarar), 0)::bigint as monto_cuotas_por_declarar
from pendientes p
left join finanzas.categoria_sugerida s on s.usuario_id = p.usuario_id and s.movimiento_id = p.movimiento_id
group by p.usuario_id, p.mes;

create function finanzas.categorizar_movimiento(p_movimiento_id text, p_categoria finanzas.categoria default null)
returns void
language plpgsql
volatile
security invoker
set search_path = ''
as $$
declare
  v_yo uuid := finanzas.mi_usuario_id();
  v_mov record;
begin
  if v_yo is null then
    raise exception 'usuario sin datos vinculados';
  end if;
  select m.movimiento_id, m.fecha, m.monto, m.monto_total_compra, m.banco, m.producto_nombre, m.tipo_flujo,
    m.comercio_clave as clave
  into v_mov
  from finanzas.movimiento m
  where m.usuario_id = v_yo and m.movimiento_id = p_movimiento_id;
  if not found then
    raise exception 'movimiento no encontrado';
  end if;
  if p_categoria in ('ingresos_sueldo', 'ingresos_otros') and v_mov.monto < 0 then
    raise exception 'una categoría de ingreso solo aplica a abonos';
  end if;
  if v_mov.monto > 0 and v_mov.tipo_flujo <> 'gasto' and p_categoria not in (
    'ingresos_sueldo', 'ingresos_otros', 'transferencia_interna', 'pago_tarjeta_credito', 'pago_credito', 'sin_categoria'
  ) then
    raise exception 'un abono no puede quedar como gasto';
  end if;
  delete from finanzas.categoria_movimiento o
  where o.usuario_id = v_yo
    and o.movimiento_id <> p_movimiento_id
    and o.comercio_clave = v_mov.clave
    and o.banco = v_mov.banco
    and o.producto_nombre = v_mov.producto_nombre
    and o.fecha between v_mov.fecha - 3 and v_mov.fecha + 3
    and (o.monto = v_mov.monto or abs(o.monto) = abs(v_mov.monto_total_compra))
    and not exists (select 1 from finanzas.movimiento x where x.usuario_id = o.usuario_id and x.movimiento_id = o.movimiento_id)
    and not exists (
      select 1
      from finanzas.movimiento b2
      where b2.usuario_id = o.usuario_id
        and b2.movimiento_id <> p_movimiento_id
        and b2.banco = o.banco
        and b2.producto_nombre = o.producto_nombre
        and b2.fecha between o.fecha - 3 and o.fecha + 3
        and (b2.monto = o.monto or abs(b2.monto_total_compra) = abs(o.monto))
        and b2.comercio_clave = o.comercio_clave
        and not exists (
          select 1 from finanzas.categoria_movimiento e2 where e2.usuario_id = b2.usuario_id and e2.movimiento_id = b2.movimiento_id
        )
        and (abs(b2.fecha - o.fecha), b2.movimiento_id) < (abs(v_mov.fecha - o.fecha), p_movimiento_id)
    );
  if p_categoria is null then
    delete from finanzas.categoria_movimiento where usuario_id = v_yo and movimiento_id = p_movimiento_id;
    return;
  end if;
  insert into finanzas.categoria_movimiento (usuario_id, movimiento_id, categoria, banco, producto_nombre, fecha, comercio_clave, monto)
  values (v_yo, p_movimiento_id, p_categoria, v_mov.banco, v_mov.producto_nombre, v_mov.fecha, v_mov.clave, v_mov.monto)
  on conflict (usuario_id, movimiento_id) do update
    set categoria = excluded.categoria, banco = excluded.banco, producto_nombre = excluded.producto_nombre,
      fecha = excluded.fecha, comercio_clave = excluded.comercio_clave, monto = excluded.monto;
end;
$$;

create function finanzas.categorizar_comercio(p_comercio_clave text, p_categoria finanzas.categoria default null)
returns integer
language plpgsql
volatile
security invoker
set search_path = ''
as $$
declare
  v_yo uuid := finanzas.mi_usuario_id();
  v_clave text := nullif(btrim(p_comercio_clave), '');
  v_n int;
begin
  if v_yo is null then
    raise exception 'usuario sin datos vinculados';
  end if;
  if v_clave is null or char_length(v_clave) > 120 then
    raise exception 'comercio inválido';
  end if;
  if p_categoria is null then
    delete from finanzas.categoria_comercio where usuario_id = v_yo and comercio_clave = v_clave;
  else
    insert into finanzas.categoria_comercio (usuario_id, comercio_clave, categoria)
    values (v_yo, v_clave, p_categoria)
    on conflict (usuario_id, comercio_clave) do update set categoria = excluded.categoria;
  end if;
  select count(*)::int into v_n
  from finanzas.movimiento_categorizado m
  where m.usuario_id = v_yo and m.comercio_clave = v_clave and m.origen_categoria = 'comercio';
  return v_n;
end;
$$;

create function finanzas.declarar_cuotas(p_movimiento_id text, p_cuotas int default null)
returns void
language plpgsql
volatile
security invoker
set search_path = ''
as $$
declare
  v_yo uuid := finanzas.mi_usuario_id();
  v_mov record;
begin
  if v_yo is null then
    raise exception 'usuario sin datos vinculados';
  end if;
  if p_cuotas is not null and p_cuotas not between 1 and 60 then
    raise exception 'las cuotas van de 1 a 60';
  end if;
  select m.fecha, m.monto, m.banco, m.producto_nombre, m.producto_tipo, m.tipo_flujo, m.cuotas_total, m.estado,
    m.comercio_clave as clave
  into v_mov
  from finanzas.movimiento m
  where m.usuario_id = v_yo and m.movimiento_id = p_movimiento_id;
  if not found then
    raise exception 'movimiento no encontrado';
  end if;
  delete from finanzas.cuota_declarada d
  where d.usuario_id = v_yo
    and d.movimiento_id <> p_movimiento_id
    and d.comercio_clave = v_mov.clave
    and d.banco = v_mov.banco
    and d.producto_nombre = v_mov.producto_nombre
    and d.fecha between v_mov.fecha - 3 and v_mov.fecha + 3
    and d.monto = v_mov.monto
    and not exists (select 1 from finanzas.movimiento x where x.usuario_id = d.usuario_id and x.movimiento_id = d.movimiento_id)
    and not exists (
      select 1
      from finanzas.movimiento b2
      where b2.usuario_id = d.usuario_id
        and b2.movimiento_id <> p_movimiento_id
        and b2.banco = d.banco
        and b2.producto_nombre = d.producto_nombre
        and b2.fecha between d.fecha - 3 and d.fecha + 3
        and b2.monto = d.monto
        and b2.producto_tipo = 'tarjeta'
        and b2.tipo_flujo = 'gasto'
        and coalesce(b2.cuotas_total, 1) <= 1
        and b2.estado in ('no_facturado', 'pendiente')
        and b2.comercio_clave = d.comercio_clave
        and not exists (
          select 1 from finanzas.cuota_declarada e2 where e2.usuario_id = b2.usuario_id and e2.movimiento_id = b2.movimiento_id
        )
        and (abs(b2.fecha - d.fecha), b2.movimiento_id) < (abs(v_mov.fecha - d.fecha), p_movimiento_id)
    );
  if p_cuotas is null then
    delete from finanzas.cuota_declarada where usuario_id = v_yo and movimiento_id = p_movimiento_id;
    return;
  end if;
  if not (
    v_mov.producto_tipo = 'tarjeta'
    and v_mov.tipo_flujo = 'gasto'
    and v_mov.monto < 0
    and coalesce(v_mov.cuotas_total, 1) <= 1
    and v_mov.estado in ('no_facturado', 'pendiente')
  ) then
    raise exception 'solo se declaran cuotas de compras con tarjeta aún no facturadas y sin cuotas informadas por el banco';
  end if;
  insert into finanzas.cuota_declarada (usuario_id, movimiento_id, cuotas, banco, producto_nombre, fecha, comercio_clave, monto)
  values (v_yo, p_movimiento_id, p_cuotas, v_mov.banco, v_mov.producto_nombre, v_mov.fecha, v_mov.clave, v_mov.monto)
  on conflict (usuario_id, movimiento_id) do update
    set cuotas = excluded.cuotas, banco = excluded.banco, producto_nombre = excluded.producto_nombre,
      fecha = excluded.fecha, comercio_clave = excluded.comercio_clave, monto = excluded.monto;
end;
$$;

create or replace view finanzas.gasto_referencia with (security_invoker = true) as
with base as (
  select date_trunc('month', finanzas.hoy_chile())::date as actual
),
mov as (
  select
    m.usuario_id,
    m.categoria::text as categoria,
    coalesce(m.comercio, m.glosa, '') as origen,
    date_trunc('month', m.fecha_imputacion)::date as mes,
    -m.monto as monto,
    date_trunc('month', m.fecha_imputacion)::date = b.actual as en_curso
  from finanzas.movimiento_categorizado m, base b
  where m.tipo_flujo in ('gasto', 'interes_comision')
    and coalesce(m.cuotas_total, 1) <= 1
    and m.fecha_imputacion >= b.actual - interval '3 months'
    and m.fecha_imputacion < b.actual + interval '1 month'
),
meses as (
  select usuario_id, count(distinct mes) as meses from mov where not en_curso group by usuario_id
),
recurrentes as (
  select usuario_id, origen
  from mov
  where categoria = 'entretenimiento_suscripciones' and not en_curso
  group by usuario_id, origen
  having count(distinct mes) >= 2
),
clasificados as (
  select
    mv.usuario_id, mv.monto, mv.en_curso,
    case
      when mv.categoria = 'entretenimiento_suscripciones' and r.origen is not null then 'suscripciones_recurrentes'
      else mv.categoria
    end as grupo
  from mov mv
  left join recurrentes r on r.usuario_id = mv.usuario_id and r.origen = mv.origen
)
select
  c.usuario_id,
  c.grupo,
  coalesce(round(sum(c.monto) filter (where not c.en_curso) / nullif(m.meses, 0)), 0)::bigint as promedio,
  coalesce(sum(c.monto) filter (where c.en_curso), 0)::bigint as gastado_mes,
  coalesce(m.meses, 0)::int as meses_base
from clasificados c
left join meses m on m.usuario_id = c.usuario_id
group by c.usuario_id, c.grupo, m.meses;

create or replace view finanzas.plan_ajuste_categoria with (security_invoker = true) as
with categorias as (
  select
    g.usuario_id,
    g.grupo as categoria,
    g.grupo in ('supermercado', 'transporte', 'combustible_auto') as esencial,
    g.promedio,
    g.gastado_mes,
    floor(0.9 * g.promedio / 1000) * 1000 as tope
  from finanzas.gasto_referencia g
  where g.grupo in (
    'supermercado', 'restaurantes_delivery', 'transporte', 'combustible_auto', 'hogar', 'vestuario', 'tecnologia',
    'viajes', 'mascotas', 'transferencias_personas', 'sin_categoria', 'entretenimiento_suscripciones'
  )
    and g.promedio > 0
),
cuotas_categoria as (
  select m.usuario_id, m.categoria::text as categoria, sum(-m.monto) as cuotas
  from finanzas.movimiento_categorizado m
  where m.tipo_flujo = 'gasto'
    and m.cuotas_total > 1
    and m.fecha_imputacion >= date_trunc('month', finanzas.hoy_chile())
    and m.fecha_imputacion < date_trunc('month', finanzas.hoy_chile()) + interval '1 month'
  group by m.usuario_id, m.categoria
),
suscripciones as (
  select g.usuario_id, g.promedio
  from finanzas.gasto_referencia g
  where g.grupo = 'suscripciones_recurrentes'
),
totales as (
  select
    usuario_id,
    coalesce(sum(tope) filter (where esencial), 0) as esenciales,
    coalesce(sum(tope) filter (where not esencial), 0) as discrecionales
  from categorias
  group by usuario_id
),
limites as (
  select
    p.usuario_id,
    p.mes,
    c.categoria,
    c.esencial,
    c.promedio,
    case when p.en_curso then c.gastado_mes else 0 end as gastado_mes,
    case
      when c.esencial then c.tope
      else floor(
        c.tope * least(1, greatest(coalesce(p.disponible_variable, t.esenciales + t.discrecionales) - t.esenciales, 0) / nullif(t.discrecionales, 0))
        / 1000
      ) * 1000
    end as limite_sugerido,
    coalesce(cc.cuotas, 0) + case when c.categoria = 'entretenimiento_suscripciones' then coalesce(s.promedio, 0) else 0 end as comprometido
  from finanzas.plan_ajuste p
  join categorias c on c.usuario_id = p.usuario_id
  join totales t on t.usuario_id = p.usuario_id
  left join cuotas_categoria cc on cc.usuario_id = c.usuario_id and cc.categoria = c.categoria
  left join suscripciones s on s.usuario_id = c.usuario_id
)
select
  l.usuario_id,
  l.mes,
  l.categoria,
  l.esencial,
  l.promedio,
  l.gastado_mes::bigint as gastado_mes,
  l.limite_sugerido::bigint as limite_sugerido,
  (l.promedio - l.limite_sugerido)::bigint as recorte,
  round(100.0 * (l.promedio - l.limite_sugerido) / l.promedio, 1) as recorte_pct,
  l.comprometido::bigint as comprometido,
  (l.limite_sugerido + l.comprometido)::bigint as limite_alerta
from limites l;

create or replace view finanzas.estado_presupuesto with (security_invoker = true) as
with meses as (
  select (date_trunc('month', finanzas.hoy_chile()) - make_interval(months => n))::date as mes, finanzas.hoy_chile() as hoy
  from generate_series(0, 5) n
),
gasto_mes as (
  select g.usuario_id, date_trunc('month', g.fecha)::date as mes, g.categoria, sum(g.monto_gasto) as monto
  from finanzas.gasto_diario_categorizado g
  where g.fecha >= date_trunc('month', finanzas.hoy_chile()) - interval '5 months'
  group by g.usuario_id, date_trunc('month', g.fecha), g.categoria
),
aplicables as (
  select
    p.presupuesto_id, p.usuario_id, p.tipo, p.categoria, p.mes is null as recurrente,
    p.monto_limite, p.porcentaje_limite, p.umbrales, p.alerta_pronostico,
    m.mes, m.hoy
  from finanzas.presupuesto p
  join meses m
    on m.mes = p.mes
    or (
      p.mes is null
      and not exists (
        select 1
        from finanzas.presupuesto e
        where e.usuario_id = p.usuario_id
          and e.tipo = p.tipo
          and e.categoria is not distinct from p.categoria
          and e.mes = m.mes
      )
    )
),
medidos as (
  select
    a.*,
    coalesce(a.monto_limite::numeric, a.porcentaje_limite) as limite,
    case a.tipo
      when 'categoria' then (
        select coalesce(sum(g.monto), 0) from gasto_mes g
        where g.usuario_id = a.usuario_id and g.mes = a.mes and g.categoria = a.categoria
      )
      when 'total' then (
        select coalesce(sum(g.monto), 0) from gasto_mes g
        where g.usuario_id = a.usuario_id and g.mes = a.mes
      )
      when 'compras_credito' then c.compras_cuotas_monto
      when 'carga_cuotas' then c.carga_porcentaje
    end::numeric as consumido,
    case a.tipo when 'compras_credito' then c.compras_cuotas_cantidad end as cantidad,
    case a.tipo when 'carga_cuotas' then c.cuotas_mes end as cuotas_mes,
    case a.tipo when 'carga_cuotas' then c.ingreso_referencia end as ingreso_referencia,
    a.mes = date_trunc('month', a.hoy)::date as en_curso,
    extract(day from a.hoy)::numeric as dia,
    extract(day from a.mes + interval '1 month' - interval '1 day')::numeric as dias_mes
  from aplicables a
  left join finanzas.credito_mes c on c.usuario_id = a.usuario_id and c.mes = a.mes
),
proyectados as (
  select
    md.*,
    case when md.limite > 0 then round(100 * md.consumido / md.limite, 1) end as porcentaje,
    case
      when not md.en_curso then null
      when md.tipo = 'carga_cuotas' then md.consumido
      else round(md.consumido * md.dias_mes / md.dia)
    end as proyectado_cierre
  from medidos md
),
evaluados as (
  select
    pr.*,
    (select max(u) from unnest(pr.umbrales) u where pr.porcentaje >= u) as umbral_cruzado,
    coalesce(pr.alerta_pronostico and pr.en_curso and pr.proyectado_cierre > pr.limite, false) as excede_pronostico
  from proyectados pr
)
select
  e.presupuesto_id,
  e.usuario_id,
  e.tipo,
  e.categoria,
  e.mes,
  e.recurrente,
  e.limite,
  e.consumido,
  e.porcentaje,
  e.proyectado_cierre,
  e.umbral_cruzado,
  e.excede_pronostico,
  case
    when e.consumido > 0 and e.consumido >= e.limite then 'excedido'
    when e.umbral_cruzado is not null then 'aviso'
    when e.excede_pronostico then 'pronostico_excede'
    else 'ok'
  end as estado,
  e.umbrales,
  e.alerta_pronostico,
  e.monto_limite,
  e.porcentaje_limite,
  e.cantidad,
  e.cuotas_mes,
  e.ingreso_referencia
from evaluados e;

create or replace view finanzas.presupuesto_sugerido with (security_invoker = true) as
with base as (
  select date_trunc('month', finanzas.hoy_chile())::date as actual
),
gasto as (
  select g.usuario_id, g.categoria::text as categoria, date_trunc('month', g.fecha)::date as mes, sum(g.monto_gasto) as monto
  from finanzas.gasto_diario_categorizado g, base b
  where g.fecha >= b.actual - interval '3 months' and g.fecha < b.actual
  group by g.usuario_id, g.categoria, date_trunc('month', g.fecha)
),
meses as (
  select usuario_id, count(distinct mes) as meses from gasto group by usuario_id
),
sugerencias as (
  select g.usuario_id, 'categoria'::text as tipo, g.categoria,
    (round(sum(g.monto) / m.meses / 1000) * 1000)::bigint as monto_sugerido,
    null::numeric as porcentaje_sugerido, m.meses::int as meses_base
  from gasto g join meses m using (usuario_id)
  group by g.usuario_id, g.categoria, m.meses
  union all
  select g.usuario_id, 'total', null,
    (round(sum(g.monto) / m.meses / 1000) * 1000)::bigint, null, m.meses::int
  from gasto g join meses m using (usuario_id)
  group by g.usuario_id, m.meses
  union all
  select c.usuario_id, 'compras_credito', null,
    (round(sum(c.compras_cuotas_monto)::numeric / m.meses / 1000) * 1000)::bigint, null, m.meses::int
  from finanzas.credito_mes c
  join meses m using (usuario_id)
  cross join base b
  where c.mes >= b.actual - interval '3 months' and c.mes < b.actual
  group by c.usuario_id, m.meses
  union all
  select c.usuario_id, 'carga_cuotas', null, null, round(c.carga_porcentaje), null
  from finanzas.credito_mes c, base b
  where c.mes = b.actual and c.carga_porcentaje is not null
)
select usuario_id, tipo, categoria, monto_sugerido, porcentaje_sugerido, meses_base
from sugerencias
where coalesce(monto_sugerido, porcentaje_sugerido) > 0;

create or replace view finanzas.estado_sobre with (security_invoker = true) as
with ciclo as (
  select c.inicio as ciclo_inicio, c.fin as ciclo_fin from finanzas.ciclo_actual() c
),
periodo as (
  select
    s.*,
    finanzas.hoy_chile() as hoy,
    case s.periodo
      when 'semana' then date_trunc('week', finanzas.hoy_chile())::date
      else coalesce(c.ciclo_inicio, date_trunc('month', finanzas.hoy_chile())::date)
    end as inicio,
    case s.periodo
      when 'semana' then date_trunc('week', finanzas.hoy_chile())::date + 6
      else coalesce(c.ciclo_fin, (date_trunc('month', finanzas.hoy_chile()) + interval '1 month - 1 day')::date)
    end as fin
  from finanzas.sobre s
  cross join ciclo c
  where s.activo
),
medido as (
  select
    p.*,
    coalesce((
      select sum(a.monto)
      from finanzas.anotacion a
      where a.sobre_id = p.sobre_id
        and a.usuario_id = p.usuario_id
        and (a.fecha at time zone 'America/Santiago')::date between p.inicio and p.fin
    ), 0) as anotado,
    coalesce((
      select sum(a.monto)
      from finanzas.anotacion a
      where a.sobre_id = p.sobre_id
        and a.usuario_id = p.usuario_id
        and a.medio in ('debito', 'credito')
        and (a.fecha at time zone 'America/Santiago')::date between p.inicio and p.fin
    ), 0) as anotado_banco,
    case when p.categoria is not null then coalesce((
      select sum(abs(coalesce(m.monto_total_compra, m.monto)))
      from finanzas.movimiento_categorizado m
      where m.usuario_id = p.usuario_id
        and m.categoria = p.categoria
        and m.tipo_flujo = 'gasto'
        and m.monto < 0
        and coalesce(m.cuota_actual, 1) <= 1
        and m.fecha between p.inicio and p.fin
        and not exists (
          select 1 from finanzas.anotacion a
          where a.usuario_id = m.usuario_id and a.movimiento_id = m.movimiento_id
        )
        and not exists (
          select 1 from finanzas.pago_fijo f
          where f.usuario_id = m.usuario_id and f.activo and f.categoria = m.categoria and f.monto = abs(m.monto)
        )
    ), 0) end as banco
  from periodo p
)
select
  md.sobre_id,
  md.usuario_id,
  md.nombre,
  md.categoria,
  md.periodo,
  md.esencial,
  md.orden,
  md.monto,
  md.inicio,
  md.fin,
  md.anotado::bigint as anotado,
  (md.monto - md.anotado)::bigint as disponible,
  round(100.0 * md.anotado / md.monto, 1) as porcentaje,
  (md.fin - md.hoy + 1)::int as dias_restantes,
  greatest(coalesce(md.banco, 0) - md.anotado_banco, 0)::bigint as sin_anotar
from medido md;

create or replace view finanzas.resultado_mensual with (security_invoker = true) as
select
  m.usuario_id,
  date_trunc('month', m.fecha_imputacion)::date as mes,
  m.tipo_flujo,
  m.categoria,
  (case when m.tipo_flujo = 'ingreso' then sum(m.monto) else -sum(m.monto) end)::bigint as monto,
  count(*)::int as cantidad
from finanzas.movimiento_categorizado m
where m.tipo_flujo in ('ingreso', 'gasto', 'interes_comision')
  and m.fecha_imputacion <= finanzas.hoy_chile()
group by m.usuario_id, date_trunc('month', m.fecha_imputacion), m.tipo_flujo, m.categoria;

create or replace view finanzas.libro with (security_invoker = true) as
select
  m.usuario_id, m.banco, m.producto_tipo, m.producto_nombre, m.movimiento_id, m.fecha, m.glosa, m.comercio,
  m.categoria, m.tipo_flujo, m.estado, m.monto_banco as monto,
  greatest(m.monto_banco, 0)::bigint as abono,
  greatest(-m.monto_banco, 0)::bigint as cargo,
  case when m.producto_tipo = 'cuenta' and s.saldo_disponible is not null then
    (s.saldo_disponible - coalesce(sum(m.monto_banco) over (
      partition by m.usuario_id, m.banco, m.producto_nombre
      order by m.fecha desc, m.movimiento_id desc
      rows between unbounded preceding and 1 preceding
    ), 0))::bigint
  end as saldo
from finanzas.movimiento_categorizado m
left join finanzas.saldo_cuenta s
  on s.usuario_id = m.usuario_id and s.banco = m.banco and s.producto_nombre = m.producto_nombre;

revoke all on
  finanzas.categoria_movimiento, finanzas.categoria_comercio, finanzas.cuota_declarada, finanzas.movimiento_categorizado,
  finanzas.gasto_diario_categorizado, finanzas.categoria_sugerida, finanzas.categorizacion_pendiente
  from public, anon;
grant select, insert, update, delete on finanzas.categoria_movimiento, finanzas.categoria_comercio, finanzas.cuota_declarada to authenticated;
grant select on
  finanzas.movimiento_categorizado, finanzas.gasto_diario_categorizado, finanzas.categoria_sugerida, finanzas.categorizacion_pendiente
  to authenticated;
grant all on
  finanzas.categoria_movimiento, finanzas.categoria_comercio, finanzas.cuota_declarada, finanzas.movimiento_categorizado,
  finanzas.gasto_diario_categorizado, finanzas.categoria_sugerida, finanzas.categorizacion_pendiente
  to service_role;

revoke all on function
  finanzas.flujo_de_categoria(text, text, bigint, text),
  finanzas.categorizar_movimiento(text, finanzas.categoria), finanzas.categorizar_comercio(text, finanzas.categoria),
  finanzas.declarar_cuotas(text, int)
  from public, anon;
grant execute on function
  finanzas.comercio_clave(text, text), finanzas.flujo_de_categoria(text, text, bigint, text),
  finanzas.categorizar_movimiento(text, finanzas.categoria), finanzas.categorizar_comercio(text, finanzas.categoria),
  finanzas.declarar_cuotas(text, int)
  to authenticated, service_role;
