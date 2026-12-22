create table finanzas.tope_gasto (
  tope_id uuid primary key default gen_random_uuid(),
  usuario_id uuid not null default finanzas.mi_usuario_id() references finanzas.usuario (usuario_id) on delete cascade,
  nombre text not null check (char_length(nombre) between 1 and 40),
  periodo text not null check (periodo in ('dia', 'semana', 'mes', 'anio')),
  monto bigint not null check (monto > 0),
  categorias finanzas.categoria[] not null check (
    cardinality(categorias) between 1 and 16
    and array_position(categorias, null) is null
    and not (categorias && array[
      'sin_categoria', 'transferencia_interna', 'pago_tarjeta_credito', 'pago_credito', 'ingresos_sueldo', 'ingresos_otros'
    ]::finanzas.categoria[])
  ),
  orden int not null default 0,
  activo boolean not null default true,
  creado timestamptz not null default now(),
  actualizado timestamptz not null default now()
);

create index tope_gasto_usuario_idx on finanzas.tope_gasto (usuario_id);

create trigger tope_gasto_actualizado before update on finanzas.tope_gasto
  for each row execute function finanzas.tocar_actualizado();

alter table finanzas.tope_gasto enable row level security;

create policy tope_gasto_lectura_hogar on finanzas.tope_gasto
  for select to authenticated using (usuario_id = any ((select finanzas.usuarios_hogar())::uuid[]));
create policy tope_gasto_alta_dueno on finanzas.tope_gasto
  for insert to authenticated with check (usuario_id = (select finanzas.mi_usuario_id()));
create policy tope_gasto_cambio_dueno on finanzas.tope_gasto
  for update to authenticated
  using (usuario_id = (select finanzas.mi_usuario_id()))
  with check (usuario_id = (select finanzas.mi_usuario_id()));
create policy tope_gasto_baja_dueno on finanzas.tope_gasto
  for delete to authenticated using (usuario_id = (select finanzas.mi_usuario_id()));

create view finanzas.gasto_dia with (security_invoker = true) as
with mov as (
  select
    m.usuario_id,
    m.fecha_imputacion as fecha,
    -m.monto as monto,
    case
      when m.tipo_flujo = 'interes_comision' then 'interes'
      when m.cuota_actual > 1 then 'cuota_anterior'
      when (m.categoria = 'vivienda_servicios' and m.glosa ~* 'HIPOTEC|DIVIDENDO')
        or exists (
          select 1 from finanzas.pago_fijo f
          where f.usuario_id = m.usuario_id and f.activo and f.categoria = m.categoria and f.monto = abs(m.monto)
        ) then 'fijo'
      else 'variable'
    end as tipo
  from finanzas.movimiento_categorizado m
  where m.tipo_flujo in ('gasto', 'interes_comision')
)
select
  mv.usuario_id,
  mv.fecha,
  sum(mv.monto)::bigint as gasto_total,
  coalesce(sum(mv.monto) filter (where mv.tipo = 'cuota_anterior'), 0)::bigint as cuotas_anteriores,
  coalesce(sum(mv.monto) filter (where mv.tipo = 'fijo'), 0)::bigint as fijos,
  coalesce(sum(mv.monto) filter (where mv.tipo = 'interes'), 0)::bigint as intereses,
  coalesce(sum(mv.monto) filter (where mv.tipo = 'variable'), 0)::bigint as gasto,
  (count(*) filter (where mv.tipo = 'variable'))::int as cantidad
from mov mv
group by mv.usuario_id, mv.fecha;

create view finanzas.estado_tope_gasto with (security_invoker = true) as
with ref as (
  select finanzas.titular_de_mi_hogar() as usuario_id, finanzas.hoy_chile() as hoy
),
periodos as (
  select
    t.*,
    r.hoy,
    x.inicio,
    case t.periodo
      when 'dia' then x.inicio
      when 'semana' then x.inicio + 6
      when 'mes' then (x.inicio + interval '1 month - 1 day')::date
      else (x.inicio + interval '1 year - 1 day')::date
    end as fin
  from finanzas.tope_gasto t
  join ref r on r.usuario_id = t.usuario_id
  cross join lateral (
    select case t.periodo
      when 'dia' then r.hoy
      when 'semana' then date_trunc('week', r.hoy)::date
      when 'mes' then date_trunc('month', r.hoy)::date
      else date_trunc('year', r.hoy)::date
    end as inicio
  ) x
  where t.activo
),
topes as (
  select
    p.usuario_id, p.tope_id, p.nombre, p.periodo, p.categorias, p.monto, p.orden, p.inicio, p.fin,
    (p.fin - p.inicio + 1) as dias_periodo,
    (p.hoy - p.inicio + 1) as dias_transcurridos,
    g.gastado,
    g.cantidad,
    round(p.monto::numeric * (p.hoy - p.inicio + 1) / (p.fin - p.inicio + 1)) as proporcional
  from periodos p
  cross join lateral (
    select coalesce(sum(d.monto_gasto), 0) as gastado, coalesce(sum(d.cantidad), 0) as cantidad
    from finanzas.gasto_diario_categorizado d
    where d.usuario_id = p.usuario_id and d.fecha between p.inicio and p.hoy and d.categoria = any (p.categorias)
  ) g
)
select
  t.usuario_id,
  t.tope_id,
  t.nombre,
  t.periodo,
  t.categorias,
  t.monto,
  t.inicio,
  t.fin,
  t.dias_periodo::int as dias_periodo,
  t.dias_transcurridos::int as dias_transcurridos,
  t.gastado::bigint as gastado,
  t.cantidad::int as cantidad,
  (t.monto - t.gastado)::bigint as restante,
  round(100.0 * t.gastado / t.monto, 1) as porcentaje,
  t.proporcional::bigint as proporcional,
  (t.gastado - t.proporcional)::bigint as ritmo,
  round(t.monto::numeric / case t.periodo when 'dia' then 1 when 'semana' then 7 when 'mes' then 30 else 365 end)::bigint
    as equivalente_diario,
  case
    when t.gastado > t.monto then 'excedido'
    when t.periodo <> 'dia' and t.gastado > t.proporcional then 'sobre_ritmo'
    else 'ok'
  end as estado,
  t.orden
from topes t
union all
select
  u.usuario_id,
  null::uuid,
  'Sin categoría',
  'mes',
  array['sin_categoria']::finanzas.categoria[],
  null::bigint,
  date_trunc('month', r.hoy)::date,
  (date_trunc('month', r.hoy) + interval '1 month - 1 day')::date,
  extract(day from date_trunc('month', r.hoy) + interval '1 month - 1 day')::int,
  extract(day from r.hoy)::int,
  s.gastado::bigint,
  s.cantidad::int,
  null::bigint,
  null::numeric,
  null::bigint,
  null::bigint,
  null::bigint,
  'sin_categoria',
  2147483647
from ref r
join finanzas.usuario u on u.usuario_id = r.usuario_id
cross join lateral (
  select coalesce(sum(d.monto_gasto), 0) as gastado, coalesce(sum(d.cantidad), 0) as cantidad
  from finanzas.gasto_diario_categorizado d
  where d.usuario_id = u.usuario_id and d.fecha between date_trunc('month', r.hoy)::date and r.hoy and d.categoria = 'sin_categoria'
) s;

create view finanzas.tope_gasto_hoy with (security_invoker = true) as
with ref as (
  select finanzas.titular_de_mi_hogar() as usuario_id, finanzas.hoy_chile() as hoy
)
select
  u.usuario_id,
  r.hoy,
  coalesce(t.referencia, 0)::bigint as referencia_diaria,
  coalesce(g.gasto, 0)::bigint as gasto_hoy,
  (coalesce(t.referencia, 0) - coalesce(g.gasto, 0))::bigint as restante_hoy,
  coalesce(g.gasto_total, 0)::bigint as gasto_total_hoy,
  coalesce(s.monto, 0)::bigint as sin_categoria_hoy,
  coalesce(t.topes, 0)::int as topes
from ref r
join finanzas.usuario u on u.usuario_id = r.usuario_id
left join lateral (
  select
    round(sum(tg.monto::numeric / case tg.periodo when 'dia' then 1 when 'semana' then 7 when 'mes' then 30 else 365 end)) as referencia,
    count(*) as topes
  from finanzas.tope_gasto tg
  where tg.usuario_id = u.usuario_id and tg.activo
) t on true
left join lateral (
  select gd.gasto, gd.gasto_total
  from finanzas.gasto_dia gd
  where gd.usuario_id = u.usuario_id and gd.fecha = r.hoy
) g on true
left join lateral (
  select sum(d.monto_gasto) as monto
  from finanzas.gasto_diario_categorizado d
  where d.usuario_id = u.usuario_id and d.fecha = r.hoy and d.categoria = 'sin_categoria'
) s on true;

revoke all on finanzas.tope_gasto, finanzas.gasto_dia, finanzas.estado_tope_gasto, finanzas.tope_gasto_hoy from public, anon;
grant select, insert, update, delete on finanzas.tope_gasto to authenticated;
grant select on finanzas.gasto_dia, finanzas.estado_tope_gasto, finanzas.tope_gasto_hoy to authenticated;
grant all on finanzas.tope_gasto, finanzas.gasto_dia, finanzas.estado_tope_gasto, finanzas.tope_gasto_hoy to service_role;
